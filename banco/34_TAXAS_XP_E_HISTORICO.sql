-- A regra nova vale a partir desta migração. O XP das jornadas anteriores mantém as taxas da época.
begin;

alter table suiri_private.vigencia_pontos_jornada add column if not exists taxa_atual_desde timestamptz;
update suiri_private.vigencia_pontos_jornada
set taxa_atual_desde = greatest(desde, transaction_timestamp()) where taxa_atual_desde is null;
alter table suiri_private.vigencia_pontos_jornada alter column taxa_atual_desde set not null;

-- Atualiza o horário inicial do produto preservando os intervalos personalizados.
alter table public.empresas alter column suiri_historico_fim set default time '20:00';
update public.empresas set suiri_historico_fim = time '20:00'
where suiri_historico_inicio = time '06:00' and suiri_historico_fim = time '23:30';

create or replace function suiri_private.total_pontos_jornada(
    p_inicio timestamptz, p_fim timestamptz, p_perfil uuid, p_sem_execucao uuid)
returns table (perfil_id uuid, total bigint)
language sql stable set search_path = ''
as $$
    with limites as (
        select e.id as empresa, v.desde as vigencia, v.taxa_atual_desde,
            greatest(p_inicio, v.desde) as inicio, least(p_fim, now()) as fim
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
            and i.execucao is distinct from p_sem_execucao
            and i.inicio<l.fim and (i.fim is null or i.fim>l.inicio)
            and greatest(i.inicio,l.inicio)<least(i.fim,l.fim) group by i.perfil_id
    ), tempos as (
        select j.perfil_id, j.turnos-j.descanso as trabalhado,
            (j.turnos-j.descanso) * coalesce(a.faixa,'{}'::tstzmultirange) as ativo
        from jornadas j left join atividades a on a.perfil_id=j.perfil_id
    ), pontos as (
        select t.perfil_id, (
            round((duracao.jornada_anterior + duracao.atividade_anterior) * 3000 / 3600)
            + round((duracao.jornada_atual * 6000 + duracao.atividade_atual * 1200) / 3600)
        )::bigint as pontos_centavos
        from tempos t cross join limites l
        cross join lateral (
            -- Tempo ativo é um subconjunto da jornada já descontada das pausas.
            -- Antes da troca: 30 XP/h de base e 30 de bônus. Depois: 60 de base e 12 de bônus.
            select
                coalesce(sum(segundos.anterior) filter (where not parte.ativo),0) as jornada_anterior,
                coalesce(sum(segundos.anterior) filter (where parte.ativo),0) as atividade_anterior,
                coalesce(sum(segundos.atual) filter (where not parte.ativo),0) as jornada_atual,
                coalesce(sum(segundos.atual) filter (where parte.ativo),0) as atividade_atual
            from (
                select unnest(t.trabalhado) as faixa, false as ativo
                union all
                select unnest(t.ativo) as faixa, true as ativo
            ) parte
            cross join lateral (
                select greatest(0, extract(epoch from least(upper(parte.faixa),l.taxa_atual_desde)
                    - lower(parte.faixa))) as anterior,
                    greatest(0, extract(epoch from upper(parte.faixa)
                    - greatest(lower(parte.faixa),l.taxa_atual_desde))) as atual
            ) segundos
        ) duracao
        union all
        select pe.perfil_id, pe.pontos_centavos::bigint from suiri_private.pontos_execucao pe
        join limites l on pe.empresa_id=l.empresa
        where pe.fim>=p_inicio and pe.fim<least(l.vigencia,l.fim)
            and (p_perfil is null or pe.perfil_id=p_perfil)
    )
    select p.perfil_id, sum(p.pontos_centavos)::bigint from pontos p
    group by p.perfil_id having sum(p.pontos_centavos)>0
$$;

revoke all on function suiri_private.total_pontos_jornada(timestamptz,timestamptz,uuid,uuid)
    from public, anon, authenticated;

create or replace function suiri_private.total_pontos_jornada(p_inicio timestamptz, p_fim timestamptz, p_perfil uuid default null)
returns table (perfil_id uuid, total bigint)
language sql stable set search_path = ''
as $$
    select * from suiri_private.total_pontos_jornada(p_inicio, p_fim, p_perfil, null)
$$;

notify pgrst, 'reload schema';
commit;
