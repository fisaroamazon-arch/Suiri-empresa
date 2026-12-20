-- Suíri Empresa 4.4.44: recepção idempotente de evidências offline.
-- Não altera tarefas, livro ponto, XP nem remuneração. Exige revisão posterior.
begin;

create table if not exists suiri_private.eventos_offline (
    empresa_id text not null,
    perfil_id uuid not null references public.perfis(id) on delete cascade,
    id uuid not null,
    lote uuid not null,
    ordem integer not null check (ordem between 1 and 500),
    evento jsonb not null check (jsonb_typeof(evento) = 'object' and octet_length(evento::text) <= 4096),
    ocorrido_em timestamptz not null,
    capturado_em timestamptz not null,
    recebido_em timestamptz not null default clock_timestamp(),
    relogio_suspeito boolean not null,
    referencia_atual boolean not null,
    estado text not null default 'pendente' check (estado in ('pendente','conferido','recusado')),
    revisado_por uuid references public.perfis(id) on delete set null,
    revisado_em timestamptz,
    motivo text,
    primary key (empresa_id, perfil_id, id),
    unique (empresa_id, perfil_id, lote, ordem)
);
alter table suiri_private.eventos_offline enable row level security;
revoke all on suiri_private.eventos_offline from public, anon, authenticated;
create index if not exists suiri_eventos_offline_empresa_pendentes
    on suiri_private.eventos_offline (empresa_id, ocorrido_em, id) where estado = 'pendente';
create index if not exists suiri_eventos_offline_pessoa_estado
    on suiri_private.eventos_offline (empresa_id, perfil_id, estado, ocorrido_em);
create index if not exists suiri_eventos_offline_recebidos
    on suiri_private.eventos_offline (empresa_id, perfil_id, recebido_em);

create index if not exists suiri_eventos_offline_conflitos
    on suiri_private.eventos_offline (empresa_id, (evento->>'tarefa'), ocorrido_em) where estado<>'recusado';

-- A identidade da empresa pode ser bigint ou UUID nas instalações anteriores.
-- Exclusão definitiva da empresa remove também suas evidências, inclusive de ex-membros.
create or replace function suiri_private.excluir_eventos_offline_empresa()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
    delete from suiri_private.eventos_offline where empresa_id=old.id::text;
    return old;
end $$;
revoke all on function suiri_private.excluir_eventos_offline_empresa() from public,anon,authenticated;
drop trigger if exists suiri_excluir_eventos_offline_empresa on public.empresas;
create trigger suiri_excluir_eventos_offline_empresa after delete on public.empresas
for each row execute function suiri_private.excluir_eventos_offline_empresa();

create or replace function suiri_private.receber_evento_offline(p_empresa text, p_evento jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
    uid uuid := auth.uid();
    empresa text := suiri_private.empresa();
    e suiri_private.eventos_offline;
    eid uuid; lote_id uuid; ordem_local integer;
    tipo text; tarefa text; item text; execucao text;
    ocorreu timestamptz; captura timestamptz;
    horario bigint; base_horario bigint; decorrido bigint;
    referencia boolean := false; suspeito boolean;
begin
    if uid is null or empresa is null or empresa is distinct from p_empresa then
        raise exception 'Sessão sem vínculo ativo nesta empresa.' using errcode = '42501';
    end if;
    if jsonb_typeof(p_evento) is distinct from 'object' or octet_length(p_evento::text) > 4096
       or (p_evento - array['id','lote','ordem','tipo','tarefa','item','execucao','descricao','estado_base','ocorrido_ms','captura_ms','decorrido_ms','boot_igual']) <> '{}'::jsonb then
        raise exception 'Evento inválido.' using errcode = '22023';
    end if;
    eid := (p_evento->>'id')::uuid; lote_id := (p_evento->>'lote')::uuid;
    ordem_local := (p_evento->>'ordem')::integer;
    tipo := p_evento->>'tipo'; tarefa := nullif(p_evento->>'tarefa',''); item := nullif(p_evento->>'item','');
    execucao := nullif(p_evento->>'execucao','');
    horario := (p_evento->>'ocorrido_ms')::bigint; base_horario := (p_evento->>'captura_ms')::bigint;
    decorrido := (p_evento->>'decorrido_ms')::bigint;
    if eid is null or lote_id is null or ordem_local is null or ordem_local not between 1 and 500
       or horario is null or base_horario is null or decorrido is null
       or horario not between 946684800000 and 4102444800000
       or base_horario not between 946684800000 and 4102444800000
       or decorrido < 0 or decorrido > 4102444800000
       or jsonb_typeof(p_evento->'boot_igual') is distinct from 'boolean'
       or tipo is null or tipo not in ('missao_inicio','missao_pausa','missao_retorno','subtarefa_concluir','missao_fim','ponto_entrada','ponto_saida','ponto_pausa','ponto_retorno')
       or length(coalesce(tarefa,'')) > 100 or length(coalesce(item,'')) > 100 or length(coalesce(execucao,'')) > 100
       or length(coalesce(p_evento->>'descricao','')) > 180 or length(coalesce(p_evento->>'estado_base','')) > 50
       or (tipo like 'ponto_%' and (tarefa is not null or item is not null or execucao is not null))
       or (tipo not like 'ponto_%' and tarefa is null)
       or ((tipo = 'subtarefa_concluir') is distinct from (item is not null)) then
        raise exception 'Conteúdo de evento inválido.' using errcode = '22023';
    end if;
    -- Serializa a cota e as recepções concorrentes da mesma conta/empresa.
    perform pg_advisory_xact_lock(hashtextextended(empresa || ':' || uid::text, 0));
    select * into e from suiri_private.eventos_offline
    where empresa_id=empresa and perfil_id=uid and id=eid;
    if found then
        if e.evento is distinct from p_evento then
            raise exception 'Identificador de evento já utilizado com outro conteúdo.' using errcode='23505';
        end if;
        return jsonb_build_object('id',e.id,'recebido_em',e.recebido_em,'estado',e.estado);
    end if;
    if (select count(*) from suiri_private.eventos_offline
        where empresa_id=empresa and perfil_id=uid and recebido_em >= clock_timestamp()-interval '24 hours') >= 2000 then
        raise exception 'Limite de recepção atingido. Preserve a fila e tente novamente mais tarde.' using errcode='54000';
    end if;
    ocorreu := to_timestamp(horario::double precision/1000);
    captura := to_timestamp(base_horario::double precision/1000);
    suspeito := ocorreu < captura or ocorreu > captura + interval '24 hours'
        or ocorreu > clock_timestamp() + interval '5 minutes'
        or not (p_evento->>'boot_igual')::boolean
        or abs((horario-base_horario)-decorrido) > 300000;
    -- Informação para revisão, não autorização para executar. Não revela dados de outra empresa.
    if tipo like 'ponto_%' then
        select exists(select 1 from public.perfis p where p.id=uid and p.empresa_id::text=empresa
            and p.suiri_livre_ponto is not false) into referencia;
    else
        select exists(select 1 from public.tarefas t join public.perfis p on p.id=uid and p.empresa_id=t.empresa_id
            where t.empresa_id::text=empresa and t.id::text=tarefa and p.suiri_participa_missoes
              and (t.assumido_por=uid or coalesce(to_jsonb(t.ajudantes),'[]'::jsonb) ? uid::text
                or (t.status='pendente' and (t.assumido_por is null or t.assumido_por=uid)
                    and (t.destinado_a=uid or (t.destinado_a is null and
                        (t.setor_destinado is null or t.setor_destinado in ('todos',p.setor))))))
              and (execucao is null or t.suiri_execucao_pontos::text=execucao)
              and (item is null or exists(select 1 from jsonb_array_elements(coalesce(t.subitens,'[]'::jsonb)) i where i->>'id'=item))) into referencia;
    end if;
    insert into suiri_private.eventos_offline(empresa_id,perfil_id,id,lote,ordem,evento,ocorrido_em,capturado_em,relogio_suspeito,referencia_atual)
    values(empresa,uid,eid,lote_id,ordem_local,p_evento,ocorreu,captura,suspeito,referencia) returning * into e;
    return jsonb_build_object('id',e.id,'recebido_em',e.recebido_em,'estado',e.estado);
end $$;

create or replace function public.suiri_receber_evento_offline_v1(p_empresa text,p_evento jsonb)
returns jsonb language sql security invoker set search_path = '' as $$
    select suiri_private.receber_evento_offline(p_empresa,p_evento)
$$;

-- A própria pessoa consulta os seus registros. Somente administrador total pode consultar a equipe.
create or replace function suiri_private.listar_eventos_offline(p_equipe boolean,p_pendentes boolean)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid:=auth.uid(); empresa text:=suiri_private.empresa(); resultado jsonb;
begin
    if uid is null or empresa is null or (p_equipe is true and not suiri_private.admin()) then
        raise exception 'Acesso não autorizado.' using errcode='42501';
    end if;
    select coalesce(jsonb_agg(to_jsonb(r) order by r.ocorrido_em,r.recebido_em,r.id),'[]'::jsonb) into resultado
    from (
        select e.id,e.perfil_id,p.nome,e.lote,e.ordem,e.evento,e.ocorrido_em,e.recebido_em,e.relogio_suspeito,e.referencia_atual,
            e.estado,e.revisado_em,e.motivo,
            (nullif(e.evento->>'tarefa','') is not null and exists (
                select 1 from suiri_private.eventos_offline o
                where o.empresa_id=e.empresa_id and o.perfil_id<>e.perfil_id and o.estado<>'recusado'
                and o.evento->>'tarefa'=e.evento->>'tarefa'
                and o.ocorrido_em between e.ocorrido_em-interval '24 hours' and e.ocorrido_em+interval '24 hours'
                and o.evento->>'tipo' in ('missao_inicio','missao_fim') and e.evento->>'tipo' in ('missao_inicio','missao_fim')
            )) as possivel_conflito
        from suiri_private.eventos_offline e join public.perfis p on p.id=e.perfil_id
        where e.empresa_id=empresa and (p_equipe is true or e.perfil_id=uid) and (p_pendentes is not true or e.estado='pendente')
        order by e.ocorrido_em,e.recebido_em,e.id limit 200
    ) r;
    return resultado;
end $$;
create or replace function public.suiri_listar_eventos_offline_v1(p_equipe boolean default false,p_pendentes boolean default true)
returns jsonb language sql stable security invoker set search_path = '' as $$
    select suiri_private.listar_eventos_offline(p_equipe,p_pendentes)
$$;

-- Revisão administrativa de evidências; nunca altera o registro oficial.
create or replace function suiri_private.revisar_evento_offline(p_perfil uuid,p_id uuid,p_estado text,p_motivo text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare uid uuid:=auth.uid(); empresa text:=suiri_private.empresa();
begin
    if uid is null or empresa is null or not suiri_private.admin() then
        raise exception 'Somente administrador total pode revisar.' using errcode='42501';
    end if;
    if p_estado is null or p_estado not in ('conferido','recusado') or p_motivo is null
       or length(btrim(p_motivo)) not between 5 and 400 then
        raise exception 'Informe a decisão e a justificativa.' using errcode='22023';
    end if;
    update suiri_private.eventos_offline set estado=p_estado,motivo=btrim(p_motivo),revisado_por=uid,revisado_em=clock_timestamp()
    where empresa_id=empresa and perfil_id=p_perfil and id=p_id and estado='pendente';
    return found;
end $$;
create or replace function public.suiri_revisar_evento_offline_v1(p_perfil uuid,p_id uuid,p_estado text,p_motivo text)
returns boolean language sql security invoker set search_path = '' as $$
    select suiri_private.revisar_evento_offline(p_perfil,p_id,p_estado,p_motivo)
$$;

-- A capacidade também informa os alvos com evidência própria ainda não revisada.
create or replace function suiri_private.bloqueios_offline()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid:=auth.uid(); empresa text:=suiri_private.empresa(); r jsonb;
begin
    if uid is null or empresa is null then raise exception 'Vínculo inativo.' using errcode='42501'; end if;
    select jsonb_build_object('habilitado',true,'tarefas',coalesce(jsonb_agg(distinct evento->>'tarefa')
        filter (where nullif(evento->>'tarefa','') is not null),'[]'::jsonb),
        'ponto',coalesce(bool_or(evento->>'tipo' like 'ponto_%' and ocorrido_em >= date_trunc('day',now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'),false))
    into r from suiri_private.eventos_offline where empresa_id=empresa and perfil_id=uid and estado='pendente';
    return r;
end $$;
create or replace function public.suiri_bloqueios_offline_v1()
returns jsonb language sql stable security invoker set search_path = '' as $$select suiri_private.bloqueios_offline()$$;

revoke all on function suiri_private.receber_evento_offline(text,jsonb), public.suiri_receber_evento_offline_v1(text,jsonb),
    suiri_private.listar_eventos_offline(boolean,boolean),public.suiri_listar_eventos_offline_v1(boolean,boolean),
    suiri_private.revisar_evento_offline(uuid,uuid,text,text),public.suiri_revisar_evento_offline_v1(uuid,uuid,text,text),
    suiri_private.bloqueios_offline(),public.suiri_bloqueios_offline_v1() from public,anon,authenticated;
grant execute on function suiri_private.receber_evento_offline(text,jsonb), public.suiri_receber_evento_offline_v1(text,jsonb),
    suiri_private.listar_eventos_offline(boolean,boolean),public.suiri_listar_eventos_offline_v1(boolean,boolean),
    suiri_private.revisar_evento_offline(uuid,uuid,text,text),public.suiri_revisar_evento_offline_v1(uuid,uuid,text,text),
    suiri_private.bloqueios_offline(),public.suiri_bloqueios_offline_v1() to authenticated;
notify pgrst, 'reload schema';
commit;
