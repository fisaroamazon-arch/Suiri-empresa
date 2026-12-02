-- Mantém o saldo anterior à vigência. A nova pontuação é tempo de jornada, sem conversão em dinheiro.
begin;

create table if not exists suiri_private.vigencia_pontos_jornada (
    unica boolean primary key check (unica),
    desde timestamptz not null
);
insert into suiri_private.vigencia_pontos_jornada values (true, clock_timestamp())
on conflict (unica) do nothing;

do $$
declare tipo text;
begin
    select format_type(atttypid, atttypmod) into tipo
    from pg_attribute where attrelid = 'public.empresas'::regclass and attname = 'id';
    execute format('create table if not exists suiri_private.atividade_pontos (
        empresa_id %s not null references public.empresas(id) on delete cascade,
        perfil_id uuid not null references public.perfis(id) on delete cascade,
        execucao uuid not null,
        inicio timestamptz not null,
        fim timestamptz check (fim >= inicio),
        primary key (execucao, perfil_id, inicio)
    )', tipo);
end $$;

create unique index if not exists suiri_atividade_pontos_aberta
    on suiri_private.atividade_pontos (execucao, perfil_id) where fim is null;
create index if not exists suiri_atividade_pontos_periodo
    on suiri_private.atividade_pontos (empresa_id, perfil_id, inicio);

alter table suiri_private.vigencia_pontos_jornada enable row level security;
alter table suiri_private.atividade_pontos enable row level security;
revoke all on suiri_private.vigencia_pontos_jornada, suiri_private.atividade_pontos from public, anon, authenticated;

create or replace function suiri_private.registrar_atividade_pontos()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
    momento timestamptz := clock_timestamp();
    vigencia timestamptz;
    anterior uuid;
    ativa uuid;
    equipe uuid[] := '{}';
begin
    select desde into vigencia from suiri_private.vigencia_pontos_jornada where unica;
    if tg_op <> 'INSERT' then anterior := old.suiri_execucao_pontos; end if;

    if tg_op <> 'DELETE' and new.status = 'em_andamento' and new.suiri_pausa_inicio is null
        and new.suiri_execucao_pontos is not null then
        ativa := new.suiri_execucao_pontos;
        select coalesce(array_agg(p.id), '{}') into equipe
        from public.perfis p where p.empresa_id = new.empresa_id
            and (p.id = new.assumido_por or coalesce(to_jsonb(new.ajudantes), '[]') ? p.id::text);
    end if;

    update suiri_private.atividade_pontos i set fim = greatest(i.inicio, momento)
    where i.execucao = anterior and i.fim is null
        and (anterior is distinct from ativa or not i.perfil_id = any(equipe));

    if ativa is not null then
        insert into suiri_private.atividade_pontos (empresa_id, perfil_id, execucao, inicio)
        select new.empresa_id, participante, ativa, greatest(vigencia, momento) from unnest(equipe) participante
        on conflict do nothing;
    end if;
    return null;
end $$;

create or replace trigger suiri_registrar_atividade_pontos
    after insert or update of status, assumido_por, ajudantes, suiri_pausa_inicio or delete on public.tarefas
    for each row execute function suiri_private.registrar_atividade_pontos();

-- Abre as execuções em andamento na própria vigência, uma única vez por participante.
insert into suiri_private.atividade_pontos (empresa_id, perfil_id, execucao, inicio)
select t.empresa_id, p.id, t.suiri_execucao_pontos, vigencia.desde
from public.tarefas t
join public.perfis p on p.empresa_id = t.empresa_id
    and (p.id = t.assumido_por or coalesce(to_jsonb(t.ajudantes), '[]') ? p.id::text)
cross join suiri_private.vigencia_pontos_jornada vigencia
where t.status = 'em_andamento' and t.suiri_pausa_inicio is null and t.suiri_execucao_pontos is not null
    and not exists (select 1 from suiri_private.atividade_pontos i
        where i.execucao = t.suiri_execucao_pontos and i.perfil_id = p.id)
on conflict do nothing;

create or replace function suiri_private.total_pontos_jornada(p_inicio timestamptz, p_fim timestamptz, p_perfil uuid default null)
returns table (perfil_id uuid, total bigint)
language sql stable set search_path = ''
as $$
    with limites as (
        select e.id as empresa, v.desde as vigencia, greatest(p_inicio, v.desde) as inicio, least(p_fim, now()) as fim
        from public.empresas e cross join suiri_private.vigencia_pontos_jornada v
        where auth.uid() is not null and e.id::text = suiri_private.empresa()
    ), turnos as (
        select p.perfil_id, p.suiri_descansos, greatest(p.horario_entrada,l.inicio) inicio,
            least(l.fim, coalesce(p.horario_saida,
                ((p.data_registro + 1)::timestamp at time zone 'America/Sao_Paulo'))) fim
        from public.livro_ponto p join limites l on p.empresa_id=l.empresa
        where (p_perfil is null or p.perfil_id=p_perfil)
            and p.status_turno in ('presente','diaria_aprovada') and p.horario_entrada < l.fim
            and (p.horario_saida is null or p.horario_saida > l.inicio)
    ), jornadas as (
        select t.perfil_id,
            range_agg(tstzrange(t.inicio,t.fim,'[)')) as turnos,
            coalesce((select range_agg(tstzrange(pausa.inicio,pausa.fim,'[)')) from (
                select greatest(t2.inicio,(r.item->>'inicio')::timestamptz) as inicio,
                    least(t2.fim,coalesce((r.item->>'fim')::timestamptz,t2.fim)) as fim
                from turnos t2 cross join lateral jsonb_array_elements(t2.suiri_descansos) r(item)
                where t2.perfil_id=t.perfil_id and r.item->>'inicio' is not null
            ) pausa where pausa.inicio < pausa.fim),'{}'::tstzmultirange) as descanso
        from turnos t where t.inicio<t.fim group by t.perfil_id
    ), atividades as (
        select i.perfil_id, range_agg(tstzrange(greatest(i.inicio,l.inicio), least(i.fim,l.fim),'[)')) as faixa
        from suiri_private.atividade_pontos i join limites l on i.empresa_id=l.empresa
        where (p_perfil is null or i.perfil_id=p_perfil)
            and i.inicio<l.fim and (i.fim is null or i.fim>l.inicio)
            and greatest(i.inicio,l.inicio)<least(i.fim,l.fim) group by i.perfil_id
    ), tempos as (
        select j.perfil_id, j.turnos-j.descanso as trabalhado,
            (j.turnos-j.descanso) * coalesce(a.faixa,'{}'::tstzmultirange) as ativo
        from jornadas j left join atividades a on a.perfil_id=j.perfil_id
    ), pontos as (
        select t.perfil_id, round(coalesce((
            select sum(extract(epoch from upper(f)-lower(f)))
            from (select unnest(t.trabalhado) as f union all select unnest(t.ativo)) partes
        ),0) * 100 / 120)::bigint as pontos_centavos
        from tempos t
        union all
        select pe.perfil_id, pe.pontos_centavos::bigint from suiri_private.pontos_execucao pe
        join limites l on pe.empresa_id=l.empresa
        where pe.fim>=p_inicio and pe.fim<least(l.vigencia,l.fim)
            and (p_perfil is null or pe.perfil_id=p_perfil)
    )
    select p.perfil_id, sum(p.pontos_centavos)::bigint from pontos p
    group by p.perfil_id having sum(p.pontos_centavos)>0
$$;

create or replace function suiri_private.calcular_campeoes_mes()
returns jsonb language sql stable security definer set search_path = ''
as $$
    with periodo as (
        select e.id empresa_id, date_trunc('month',now() at time zone 'America/Sao_Paulo') inicio
        from public.empresas e where auth.uid() is not null and e.id::text=suiri_private.empresa()
    ), ranking as (
        select p.id, p.nome, coalesce(pt.total,0) as total,
            case when pt.total>0 then dense_rank() over(order by pt.total desc nulls last) end as posicao
        from periodo d
        join public.perfis p on p.empresa_id=d.empresa_id
        left join suiri_private.total_pontos_jornada(d.inicio at time zone 'America/Sao_Paulo',
            (d.inicio+interval '1 month') at time zone 'America/Sao_Paulo') pt on pt.perfil_id=p.id
    )
    select jsonb_build_object(
        'mes',(select to_char(inicio,'YYYY-MM') from periodo),
        'participantes',coalesce(jsonb_agg(jsonb_build_object('nome',nome,'pontos',total/100.0,
            'posicao',posicao,'voce',id=auth.uid()) order by total desc,lower(nome),id),'[]'::jsonb)
    ) from ranking
$$;

create or replace function suiri_private.campeoes_mes()
returns jsonb language sql stable security definer set search_path = ''
as $$
    select case when exists (
        select 1 from suiri_private.ler_modulos() where modulo='ranking' and habilitado
    ) then
        suiri_private.calcular_campeoes_mes() || jsonb_build_object('habilitado',true)
        || coalesce((
            select case when regras.configuracao->>'modo'='ranking'
                then jsonb_build_object('somente_ranking',true)
                else jsonb_build_object('xp_acumulado',coalesce((
                    select total from suiri_private.total_pontos_jornada('-infinity'::timestamptz,now(),perfil.id)
                ),0)/100.0)
            end
            from suiri_private.perfil_vinculado perfil
            left join suiri_private.recompensas_empresa regras using (empresa_id)
        ),'{}'::jsonb)
    else jsonb_build_object('habilitado',false,
        'mes',to_char(now() at time zone 'America/Sao_Paulo','YYYY-MM'),'participantes','[]'::jsonb)
    end
$$;

revoke all on function suiri_private.registrar_atividade_pontos(),
    suiri_private.total_pontos_jornada(timestamptz,timestamptz,uuid) from public, anon, authenticated;
notify pgrst, 'reload schema';
commit;
