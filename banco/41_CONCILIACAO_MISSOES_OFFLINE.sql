-- 4.4.46. Conciliação de missão individual, integral e não recorrente.
-- Instalar após 39/40, 22/28 e as dependências de execução, ponto e XP.
begin;

-- Uma trilha interna e exclusiva da transação autoriza os gatilhos a usar
-- horários históricos. Não há parâmetro público nem configuração de sessão
-- controlável pelo aplicativo que substitua o relógio canônico.
create table if not exists suiri_private.replay_missao_ctx (
    backend integer not null, transacao bigint not null, empresa text not null,
    tarefa text not null, perfil uuid not null, ocorrido timestamptz not null,
    primary key(backend,transacao)
);
alter table suiri_private.replay_missao_ctx enable row level security;
revoke all on suiri_private.replay_missao_ctx from public,anon,authenticated;

create or replace function suiri_private.replay_missao_perfil(p_empresa text,p_tarefa text)
returns uuid language sql stable security definer set search_path='' as $$
select c.perfil from suiri_private.replay_missao_ctx c where c.backend=pg_backend_pid()
and c.transacao=txid_current() and c.empresa=p_empresa and c.tarefa=p_tarefa
$$;
create or replace function suiri_private.replay_missao_momento(p_empresa text,p_tarefa text)
returns timestamptz language sql volatile security definer set search_path='' as $$
select coalesce((select c.ocorrido from suiri_private.replay_missao_ctx c where c.backend=pg_backend_pid()
and c.transacao=txid_current() and c.empresa=p_empresa and c.tarefa=p_tarefa),clock_timestamp())
$$;
revoke all on function suiri_private.replay_missao_perfil(text,text),suiri_private.replay_missao_momento(text,text) from public,anon,authenticated;

create table if not exists suiri_private.conciliacoes_missoes_offline (
    id uuid primary key default gen_random_uuid(),
    empresa_id text not null, tarefa_id text not null,
    perfil_id uuid not null references public.perfis(id) on delete cascade,
    dia date not null, execucao uuid not null unique, eventos uuid[] not null,
    previa text not null, resultado jsonb not null,
    motivo text not null check(length(btrim(motivo)) between 5 and 400),
    criado_por uuid references public.perfis(id) on delete set null,
    criado_em timestamptz not null default clock_timestamp(),
    unique(empresa_id,tarefa_id)
);
alter table suiri_private.conciliacoes_missoes_offline enable row level security;
revoke all on suiri_private.conciliacoes_missoes_offline from public,anon,authenticated;
create or replace function suiri_private.excluir_conciliacoes_missoes_empresa()
returns trigger language plpgsql security definer set search_path='' as $$
begin delete from suiri_private.conciliacoes_missoes_offline where empresa_id=old.id::text;return old;end $$;
revoke all on function suiri_private.excluir_conciliacoes_missoes_empresa() from public,anon,authenticated;
drop trigger if exists suiri_excluir_conciliacoes_missoes_empresa on public.empresas;
create trigger suiri_excluir_conciliacoes_missoes_empresa after delete on public.empresas
for each row execute function suiri_private.excluir_conciliacoes_missoes_empresa();

-- A definição integral é assinada por hash canônico do registro, com fuso fixo.
-- Qualquer edição posterior obriga a revisão, inclusive alterações de checklist.
create or replace function suiri_private.hash_missao_offline(t public.tarefas)
returns text language sql stable set search_path='' set timezone='UTC' as $$
select encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') $$;
revoke all on function suiri_private.hash_missao_offline(public.tarefas) from public,anon,authenticated;

create or replace function suiri_private.referencias_missoes_offline(p_empresa text,p_tarefas text[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid(); emp text:=suiri_private.empresa(); r jsonb;
begin
    if uid is null or emp is null or emp is distinct from p_empresa then raise exception 'Vínculo inativo.' using errcode='42501';end if;
    if p_tarefas is null or cardinality(p_tarefas)>180 then raise exception 'Lista inválida.' using errcode='22023';end if;
    select coalesce(jsonb_object_agg(t.id::text,jsonb_build_object('hash',suiri_private.hash_missao_offline(t),
      'dados',jsonb_build_object('id',t.id,'empresa_id',t.empresa_id,'titulo',t.titulo,'status',t.status,'destinado_a',t.destinado_a,
      'assumido_por',t.assumido_por,'ajudantes',t.ajudantes,'setor_destinado',t.setor_destinado,'subitens',t.subitens,
      'suiri_pausa_inicio',t.suiri_pausa_inicio,'prioridade',t.prioridade,'suiri_execucao_pontos',t.suiri_execucao_pontos,
      'suiri_checklist_obrigatorio',t.suiri_checklist_obrigatorio))),'{}') into r
    from public.tarefas t join public.perfis p on p.id=uid and p.empresa_id=t.empresa_id
    where t.empresa_id::text=emp and t.id::text=any(p_tarefas) and p.suiri_participa_missoes
      and t.status='pendente' and t.assumido_por is null and t.recorrente is not true and t.autonoma is not true
      and t.suiri_execucao_pontos is null and (t.destinado_a=uid or (t.destinado_a is null and
          (t.setor_destinado is null or t.setor_destinado in ('todos',p.setor))));
    return r;
end $$;
create or replace function public.suiri_referencias_missoes_offline_v1(p_empresa text,p_tarefas text[])
returns jsonb language sql stable security invoker set search_path='' as $$
select suiri_private.referencias_missoes_offline(p_empresa,p_tarefas) $$;

-- Gatilhos canônicos, com exceção delimitada exclusivamente pelo replay interno.
create or replace function suiri_private.pontuar_tarefa()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
    status_anterior text;
    instante timestamptz := suiri_private.replay_missao_momento(new.empresa_id::text,new.id::text);
    minutos integer;
    prazo_manual timestamptz;
    prazo_ativo timestamptz;
    total_centavos integer;
begin
    if tg_op = 'UPDATE' then
        status_anterior := old.status;
        new.suiri_execucao_pontos := old.suiri_execucao_pontos;
        new.suiri_pontos_inicio := old.suiri_pontos_inicio;
        new.suiri_pontos_fim := old.suiri_pontos_fim;
        new.suiri_tempo_previsto_min := old.suiri_tempo_previsto_min;
        new.suiri_prazo_execucao := old.suiri_prazo_execucao;
    else
        new.suiri_execucao_pontos := null;
        new.suiri_pontos_inicio := null;
        new.suiri_pontos_fim := null;
        new.suiri_tempo_previsto_min := null;
        new.suiri_prazo_execucao := null;
    end if;

    if new.status = 'pendente' then
        if status_anterior in ('concluida', 'aguardando_aprovacao')
            and coalesce(current_setting('suiri.interno', true), '') <> 'sim'
            and not suiri_private.permissao('tarefas') then
            raise exception 'A gestão precisa reabrir uma tarefa já finalizada.';
        end if;
        new.suiri_execucao_pontos := null;
        new.suiri_pontos_inicio := null;
        new.suiri_pontos_fim := null;
        new.suiri_tempo_previsto_min := null;
        new.suiri_prazo_execucao := null;
        return new;
    end if;

    if (status_anterior = 'concluida' and new.status is distinct from status_anterior)
        or (status_anterior = 'aguardando_aprovacao' and new.status not in (status_anterior, 'concluida')) then
        raise exception 'Reabra a tarefa pelo fluxo da gestão antes de iniciar outra execução.';
    end if;

    if new.status = 'em_andamento' and (status_anterior is null or status_anterior = 'pendente') then
        -- Scope to the same company and task. One sample per execution start.
        select case when count(*) >= 3 then round(avg(execucoes.duracao))::integer end into minutos
        from (
            select distinct on (inicio) inicio, duracao
            from (
                select h.inicio,
                    (extract(epoch from h.fim - h.inicio) - h.pausa_ms / 1000.0) / 60 as duracao
                from (
                    select
                        (case when registro ? 'suiri_pontos_inicio' then registro->>'suiri_pontos_inicio'
                            else registro->>'hora_inicio' end)::timestamptz as inicio,
                        (case when registro ? 'suiri_pontos_fim' then registro->>'suiri_pontos_fim'
                            else registro->>'hora_fim' end)::timestamptz as fim,
                        coalesce((registro->>'suiri_pausa_total_ms')::bigint, 0) as pausa_ms
                    from public.suiri_historico_tarefas
                    where empresa_id = new.empresa_id and tarefa_id = new.id::text
                      and suiri_private.tamanho_apoio_tarefa(registro) = suiri_private.tamanho_apoio_tarefa(to_jsonb(new))
                ) h
            ) historico
            where duracao between 1 and 600
            order by inicio desc, duracao desc
            limit 10
        ) execucoes;

        new.suiri_execucao_pontos := gen_random_uuid();
        new.suiri_pontos_inicio := instante;
        new.suiri_tempo_previsto_min := minutos;
        if minutos is not null then
            new.suiri_prazo_execucao := instante + make_interval(mins => minutos);
        end if;
    end if;

    if tg_op = 'UPDATE' and status_anterior = 'aguardando_aprovacao' and new.status = 'concluida' then
        -- The manager's approval may happen later. Keep the finish supplied during submission.
        new.hora_fim := coalesce(old.hora_fim, new.hora_fim);
    end if;

    if status_anterior = 'em_andamento' and new.status in ('aguardando_aprovacao', 'concluida') then
        if new.suiri_checklist_obrigatorio and exists (
            select 1 from jsonb_array_elements(coalesce(to_jsonb(new.subitens), '[]'::jsonb)) s
            where s->'opcional' is distinct from 'true'::jsonb and s->'concluido' is distinct from 'true'::jsonb
        ) then
            raise exception 'Conclua o checklist antes de finalizar a tarefa.';
        end if;
        if new.suiri_execucao_pontos is not null then new.suiri_pontos_fim := instante; end if;
    end if;

    if new.status <> 'concluida' or status_anterior not in ('em_andamento', 'aguardando_aprovacao')
        or new.suiri_pontos_fim is null or new.suiri_tempo_previsto_min is null then
        return new;
    end if;
    if old.autonoma is true and not suiri_private.permissao('tarefas') then
        raise exception 'Tarefa autônoma precisa de aprovação da gestão.';
    end if;

    if to_jsonb(new)->>'horario_limite_alerta' ~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' then
        prazo_manual := ((new.suiri_pontos_inicio at time zone 'America/Sao_Paulo')::date
            + (to_jsonb(new)->>'horario_limite_alerta')::time) at time zone 'America/Sao_Paulo';
    end if;
    prazo_ativo := least(prazo_manual,
        new.suiri_pontos_inicio + make_interval(mins => new.suiri_tempo_previsto_min,
            secs => new.suiri_pausa_total_ms / 1000.0));
    total_centavos := greatest(0, new.suiri_tempo_previsto_min * 10 -
        50 * greatest(0, floor(extract(epoch from new.suiri_pontos_fim - prazo_ativo) / 600))::integer);
    if total_centavos = 0 then return new; end if;

    -- Split the same award among active profiles in this company. Never multiply it by headcount.
    with participantes as (
        select p.id, row_number() over (order by (p.id = new.assumido_por) desc, p.id) as posicao,
            count(*) over () as quantidade
        from public.perfis p
        where p.empresa_id = new.empresa_id and (
            p.id = new.assumido_por
            or coalesce(to_jsonb(new.ajudantes), '[]'::jsonb) ? p.id::text
        )
    ), reparticao as (
        select id, total_centavos / quantidade + (posicao <= total_centavos % quantidade)::integer as pontos
        from participantes
    )
    insert into suiri_private.pontos_execucao (empresa_id, perfil_id, execucao, fim, pontos_centavos)
    select new.empresa_id, id, new.suiri_execucao_pontos, new.suiri_pontos_fim, pontos::integer
    from reparticao where pontos > 0
    on conflict (execucao, perfil_id) do nothing;
    return new;
end $$;

create or replace function suiri_private.registrar_atividade_pontos()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
    momento timestamptz := suiri_private.replay_missao_momento(
      case when tg_op='DELETE' then old.empresa_id::text else new.empresa_id::text end,
      case when tg_op='DELETE' then old.id::text else new.id::text end);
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

create or replace function suiri_private.atribuir_finalizacao_tarefa()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
    if new.status not in ('aguardando_aprovacao','concluida') or new.status is null then
        new.suiri_finalizado_por := null;
    elsif tg_op = 'INSERT' then
        new.suiri_finalizado_por := coalesce(suiri_private.replay_missao_perfil(new.empresa_id::text,new.id::text),auth.uid(), new.assumido_por);
    elsif old.status = 'aguardando_aprovacao' then
        new.suiri_finalizado_por := coalesce(old.suiri_finalizado_por, old.assumido_por);
    elsif old.status is distinct from new.status or old.hora_fim is distinct from new.hora_fim then
        new.suiri_finalizado_por := coalesce(suiri_private.replay_missao_perfil(new.empresa_id::text,new.id::text),auth.uid(), new.assumido_por);
    else
        new.suiri_finalizado_por := old.suiri_finalizado_por;
    end if;
    return new;
end
$$;

create or replace function suiri_private.respeitar_descanso_tarefa()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
    usuario uuid := auth.uid();
begin
    if usuario is null or suiri_private.replay_missao_perfil(new.empresa_id::text,new.id::text) is not null then return new; end if;

    if tg_op = 'INSERT' then
        if new.status is distinct from 'em_andamento' then return new; end if;
    elsif not (
        (old.status is distinct from new.status and new.status in ('em_andamento', 'aguardando_aprovacao', 'concluida')
            and (old.status is distinct from 'aguardando_aprovacao' or new.assumido_por = usuario))
        or (new.status = 'em_andamento' and (
            new.ajudantes is distinct from old.ajudantes or new.subitens is distinct from old.subitens
            or (old.suiri_pausa_inicio is not null and new.suiri_pausa_inicio is null)))
    ) then
        return new;
    end if;

    perform pg_advisory_xact_lock(hashtextextended('suiri-descanso:' || usuario::text, 0));
    if exists (
        select 1 from public.livro_ponto p where p.perfil_id = usuario and p.empresa_id = new.empresa_id
            and p.status_turno = 'presente' and p.horario_saida is null
            and p.suiri_descansos->-1->>'inicio' is not null and p.suiri_descansos->-1->>'fim' is null
    ) then
        raise exception 'Finalize o momento de descanso antes de trabalhar nas tarefas.' using errcode = '22023';
    end if;
    return new;
end
$$;

create or replace function suiri_private.push_ao_gravar()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
    atual jsonb := to_jsonb(new);
    anterior jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
    empresa_atual text := atual->>'empresa_id';
    ref text := atual->>'id';
    tipo text;
    campos text[];
    detalhes jsonb := '{}'::jsonb;
    perfil uuid;
    descanso jsonb;
    descanso_anterior jsonb;
begin
    if tg_table_name='tarefas' and suiri_private.replay_missao_perfil(empresa_atual,ref) is not null then return new;end if;
    if tg_table_name='suiri_historico_tarefas' and suiri_private.replay_missao_perfil(empresa_atual,atual->>'tarefa_id') is not null then return new;end if;
    case tg_table_name
        when 'avisos' then
            tipo := case when atual->>'tarefa_autonoma_id' is not null or atual->>'ponto_freelance_id' is not null then 'aprovacao'
                when atual->>'destinado_a' is not null then 'mensagem' else 'mural' end;
            campos := array['destinado_a','setor_destino'];
        when 'tarefas' then
            if atual->>'hora_inicio' is null or atual->>'status' <> 'em_andamento'
                or atual->>'hora_inicio' is not distinct from anterior->>'hora_inicio' then return new; end if;
            tipo := 'tarefaInicio';
            detalhes := suiri_private.push_contexto(empresa_atual, (atual->>'assumido_por')::uuid,
                atual->>'titulo', (atual->>'hora_inicio')::timestamptz);
            ref := ref || ':' || (atual->>'hora_inicio');
            campos := array['assumido_por'];
        when 'suiri_historico_tarefas' then
            tipo := 'tarefaFim';
            atual := atual->'registro';
            detalhes := suiri_private.push_contexto(empresa_atual,
                coalesce(atual->>'suiri_finalizado_por', atual->>'assumido_por')::uuid,
                atual->>'titulo', new.concluida_em);
            campos := array['suiri_finalizado_por'];
        when 'livro_ponto' then
            perfil := new.perfil_id;
            if new.horario_entrada is not null and anterior->>'horario_entrada' is null then
                perform suiri_private.push_enfileirar(empresa_atual, 'pontoEntrada', ref,
                    jsonb_build_object('perfil_id', perfil)
                    || suiri_private.push_contexto(empresa_atual, perfil, null, new.horario_entrada));
            end if;

            descanso := atual->'suiri_descansos'->-1;
            descanso_anterior := anterior->'suiri_descansos'->-1;
            if new.horario_saida is null and new.status_turno = 'presente' and descanso->>'inicio' is not null then
                if descanso->>'fim' is null and (descanso->>'inicio') is distinct from (descanso_anterior->>'inicio') then
                    perform suiri_private.push_enfileirar(empresa_atual, 'pontoPausa', ref || ':' || (descanso->>'inicio'),
                        jsonb_build_object('perfil_id', perfil)
                        || suiri_private.push_contexto(empresa_atual, perfil, null, (descanso->>'inicio')::timestamptz));
                elsif descanso->>'fim' is not null and descanso_anterior->>'fim' is null
                    and descanso->>'inicio' = descanso_anterior->>'inicio' then
                    perform suiri_private.push_enfileirar(empresa_atual, 'pontoRetorno', ref || ':' || (descanso->>'inicio'),
                        jsonb_build_object('perfil_id', perfil)
                        || suiri_private.push_contexto(empresa_atual, perfil, null, (descanso->>'fim')::timestamptz));
                end if;
            end if;

            if new.horario_saida is null or anterior->>'horario_saida' is not null then return new; end if;
            tipo := 'pontoSaida';
            detalhes := suiri_private.push_contexto(empresa_atual, perfil, null, new.horario_saida);
            campos := array['perfil_id'];
        when 'itens_comprados' then
            tipo := 'consumo';
            campos := array['perfil_id'];
        when 'suiri_consumo_revisao' then
            if atual->>'status' is not distinct from anterior->>'status' then return new; end if;
            tipo := 'revisao';
            ref := ref || ':' || (atual->>'status');
            campos := array['perfil_id','status'];
        when 'pedidos_compra' then
            if atual->>'status' is not distinct from anterior->>'status' and tg_op = 'UPDATE' then return new; end if;
            tipo := 'pedido';
            ref := ref || ':' || coalesce(atual->>'status','pendente');
            campos := array['criado_por'];
        when 'contas_pagar' then
            if atual->>'status' is distinct from 'pago' or anterior->>'status' = 'pago' then return new; end if;
            tipo := 'pagamento';
            ref := ref || ':' || coalesce(atual->>'data_pagamento','pago');
            campos := array[]::text[];
        else return new;
    end case;
    perform suiri_private.push_enfileirar(empresa_atual,tipo,ref,(
        select coalesce(jsonb_object_agg(key,value),'{}') from jsonb_each(atual) where key = any(campos)
    ) || detalhes);
    return new;
end
$$;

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
       or (p_evento - array['id','lote','ordem','tipo','tarefa','item','execucao','descricao','estado_base','ocorrido_ms','captura_ms','decorrido_ms','boot_igual','ref_missao']) <> '{}'::jsonb then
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
       or (p_evento ? 'ref_missao' and (tipo like 'ponto_%' or coalesce(p_evento->>'ref_missao','') !~ '^[a-f0-9]{64}$'))
       or ((tipo = 'subtarefa_concluir') is distinct from (item is not null)) then
        raise exception 'Conteúdo de evento inválido.' using errcode = '22023';
    end if;
    if tarefa is not null then perform pg_advisory_xact_lock(hashtextextended(empresa||':missao-offline:'||tarefa,0));end if;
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

-- Prévia independente de uma missão. Somente a pessoa ou a administração da
-- mesma empresa pode consultá-la. Não depende da ordem dos recibos.
create or replace function suiri_private.previa_missao_offline(p_empresa text,p_perfil uuid,p_dia date,p_tarefa text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
    uid uuid:=auth.uid(); emp text:=suiri_private.empresa(); pessoa public.perfis; tarefa public.tarefas;
    ponto public.livro_ponto; c suiri_private.conciliacoes_missoes_offline;
    a timestamptz; b timestamptz; e suiri_private.eventos_offline;
    ini timestamptz; fim timestamptz; trecho timestamptz; ultima timestamptz; ordem_local int:=0; lote_ref uuid;
    estado text:='pendente'; ids uuid[]:='{}'; marcados text[]:='{}'; erros text[]:='{}'; trilha jsonb:='[]';
    hash_ref text; faixas tstzmultirange:='{}'; jornada tstzmultirange:='{}'; pausa record;
    total numeric; vigencia timestamptz; r jsonb; ja boolean:=false;
begin
    if uid is null or emp is null or emp is distinct from p_empresa or p_perfil is null
        or (p_perfil<>uid and not suiri_private.admin()) then raise exception 'Acesso não autorizado.' using errcode='42501';end if;
    if p_dia is null or p_dia<date '2000-01-01' or p_dia>(now() at time zone 'America/Sao_Paulo')::date
        or p_tarefa is null or length(p_tarefa) not between 1 and 100 then raise exception 'Parâmetros inválidos.' using errcode='22023';end if;
    a:=p_dia::timestamp at time zone 'America/Sao_Paulo';b:=(p_dia+1)::timestamp at time zone 'America/Sao_Paulo';
    select * into pessoa from public.perfis p where p.id=p_perfil and p.empresa_id::text=emp
       and exists(select 1 from suiri_private.vinculos_empresa v where v.usuario_id=p.id and v.empresa_id=p.empresa_id and v.ativo);
    if not found then raise exception 'Perfil sem vínculo ativo.' using errcode='42501';end if;
    select * into c from suiri_private.conciliacoes_missoes_offline x where x.empresa_id=emp and x.tarefa_id=p_tarefa;
    ja:=found;
    -- Não revela a identidade de outro participante a um usuário comum.
    if ja then erros:=array_append(erros,'missao_ja_conciliada');end if;
    -- Só há acesso ao conteúdo da missão quando há evidência própria.
    if not exists(select 1 from suiri_private.eventos_offline x where x.empresa_id=emp and x.perfil_id=p_perfil
        and x.evento->>'tarefa'=p_tarefa and x.ocorrido_em>=a and x.ocorrido_em<b) then
        raise exception 'Nenhuma evidência nesta data.' using errcode='42501';end if;
    if (select count(*) from suiri_private.eventos_offline x where x.empresa_id=emp and x.perfil_id=p_perfil
        and x.evento->>'tarefa'=p_tarefa and x.ocorrido_em>=a and x.ocorrido_em<b)>500 then
        raise exception 'Excesso de evidências; encaminhe à revisão.' using errcode='54000';end if;
    select * into tarefa from public.tarefas t where t.empresa_id=pessoa.empresa_id and t.id::text=p_tarefa;
    if not found then erros:=array_append(erros,'missao_ausente');
    else
        hash_ref:=suiri_private.hash_missao_offline(tarefa);
        if tarefa.status is distinct from 'pendente' or tarefa.assumido_por is not null or tarefa.autonoma is true
          or tarefa.recorrente is true or tarefa.suiri_execucao_pontos is not null or tarefa.hora_inicio is not null
          or tarefa.hora_fim is not null or tarefa.suiri_pausa_inicio is not null
          or coalesce(to_jsonb(tarefa.ajudantes),'[]')<>'[]'::jsonb
          or exists(select 1 from public.suiri_historico_tarefas h where h.empresa_id=pessoa.empresa_id and h.tarefa_id=p_tarefa)
          or (tarefa.destinado_a is not null and tarefa.destinado_a<>p_perfil)
          or (tarefa.destinado_a is null and tarefa.setor_destinado is not null
              and tarefa.setor_destinado<>'todos' and tarefa.setor_destinado is distinct from pessoa.setor)
          then erros:=array_append(erros,'missao_alterada');end if;
        if jsonb_typeof(tarefa.subitens) is distinct from 'array' then erros:=array_append(erros,'checklist');
        elsif jsonb_array_length(tarefa.subitens)>30
          or exists(select 1 from jsonb_array_elements(tarefa.subitens) s where nullif(s->>'id','') is null
              or s->'concluido'='true'::jsonb or s->>'feito_por' is not null)
          or (select count(distinct s->>'id') from jsonb_array_elements(tarefa.subitens) s)<>jsonb_array_length(tarefa.subitens)
          then erros:=array_append(erros,'checklist');end if;
    end if;
    if pessoa.suiri_participa_missoes is not true or pessoa.suiri_livre_ponto is not true
       or coalesce(pessoa.tipo_contrato,'fixo')<>'fixo' then erros:=array_append(erros,'perfil_ou_contrato');end if;
    for e in select * from suiri_private.eventos_offline x where x.empresa_id=emp and x.perfil_id=p_perfil
        and x.evento->>'tarefa'=p_tarefa and x.ocorrido_em>=a and x.ocorrido_em<b
        order by x.ocorrido_em,x.lote,x.ordem,x.id
    loop
        ids:=array_append(ids,e.id);
        trilha:=trilha||jsonb_build_array(jsonb_build_object('id',e.id,'tipo',e.evento->>'tipo','item',e.evento->>'item',
            'ocorrido_em',e.ocorrido_em,'lote',e.lote,'ordem',e.ordem,'estado',e.estado,'ref',e.evento->>'ref_missao'));
        if lote_ref is null then lote_ref:=e.lote;end if;
        if lote_ref<>e.lote or e.ordem<=ordem_local or (ultima is not null and e.ocorrido_em<=ultima)
           or e.relogio_suspeito or e.ocorrido_em>now() or e.estado='recusado' or not e.referencia_atual
           or e.evento->>'estado_base' is distinct from 'pendente' or nullif(e.evento->>'execucao','') is not null
           then erros:=array_append(erros,'evidencia_missao');end if;
        if hash_ref is null or e.evento->>'ref_missao' is distinct from hash_ref or tarefa.criado_em is null or tarefa.criado_em>e.capturado_em
           then erros:=array_append(erros,'versao_missao');end if;
        ordem_local:=e.ordem;ultima:=e.ocorrido_em;
        case e.evento->>'tipo'
        when 'missao_inicio' then
            if estado='pendente' then estado:='ativa';ini:=e.ocorrido_em;trecho:=ini;else erros:=array_append(erros,'sequencia_missao');end if;
        when 'missao_pausa' then
            if estado='ativa' and trecho<e.ocorrido_em then
                faixas:=faixas+tstzmultirange(tstzrange(trecho,e.ocorrido_em,'[)'));estado:='pausada';
            else erros:=array_append(erros,'sequencia_missao');end if;
        when 'missao_retorno' then
            if estado='pausada' then estado:='ativa';trecho:=e.ocorrido_em;else erros:=array_append(erros,'sequencia_missao');end if;
        when 'subtarefa_concluir' then
            if estado='ativa' and not coalesce(e.evento->>'item'=any(marcados),false) then marcados:=array_append(marcados,e.evento->>'item');
            else erros:=array_append(erros,'sequencia_missao');end if;
        when 'missao_fim' then
            if estado='ativa' and trecho<e.ocorrido_em then
                faixas:=faixas+tstzmultirange(tstzrange(trecho,e.ocorrido_em,'[)'));fim:=e.ocorrido_em;estado:='fechada';
            else erros:=array_append(erros,'sequencia_missao');end if;
        else erros:=array_append(erros,'sequencia_missao');
        end case;
    end loop;
    if estado<>'fechada' then erros:=array_append(erros,'missao_incompleta');end if;
    if lote_ref is null or (select count(*) from suiri_private.eventos_offline x where x.empresa_id=emp and x.perfil_id=p_perfil
          and x.lote=lote_ref and x.ordem<=ordem_local)<>ordem_local
       or exists(select 1 from suiri_private.eventos_offline x where x.empresa_id=emp and x.perfil_id=p_perfil and x.lote=lote_ref
          and x.evento->>'tarefa'=p_tarefa and (x.ocorrido_em<a or x.ocorrido_em>=b))
       then erros:=array_append(erros,'lote_incompleto_ou_multidia');end if;
    if tarefa.id is not null and jsonb_typeof(tarefa.subitens)='array' and
        (exists(select 1 from unnest(marcados) i where not exists(select 1 from jsonb_array_elements(tarefa.subitens) s where s->>'id'=i))
        or (tarefa.suiri_checklist_obrigatorio is not false and exists(select 1 from jsonb_array_elements(tarefa.subitens) s
         where s->'opcional' is distinct from 'true'::jsonb and not coalesce(s->>'id'=any(marcados),false))))
        then erros:=array_append(erros,'checklist');end if;
    -- Todos os outros aparelhos são comparados, inclusive evidências que chegaram depois.
    if exists(select 1 from suiri_private.eventos_offline x where x.empresa_id=emp and x.evento->>'tarefa'=p_tarefa
          and x.perfil_id<>p_perfil and x.estado<>'recusado' and x.ocorrido_em>=a-interval '24 hours' and x.ocorrido_em<b+interval '24 hours')
       then erros:=array_append(erros,'conflito_equipe');end if;
    if exists(select 1 from suiri_private.eventos_offline x where x.empresa_id=emp and x.evento->>'tarefa'=p_tarefa
          and x.perfil_id=p_perfil and x.lote is distinct from lote_ref and x.estado<>'recusado'
          and x.ocorrido_em>=a-interval '24 hours' and x.ocorrido_em<b+interval '24 hours')
       then erros:=array_append(erros,'conflito_dispositivo');end if;
    select * into ponto from public.livro_ponto p where p.empresa_id=pessoa.empresa_id and p.perfil_id=p_perfil
          and p.data_registro=p_dia and p.status_turno='presente' and p.horario_entrada<p.horario_saida limit 1;
    if not found or (select count(*) from public.livro_ponto p where p.empresa_id=pessoa.empresa_id and p.perfil_id=p_perfil
          and (p.data_registro=p_dia or (p.horario_entrada<b and (p.horario_saida is null or p.horario_saida>a))))<>1 then
        erros:=array_append(erros,'ponto_oficial_necessario');
    else
        jornada:=tstzmultirange(tstzrange(ponto.horario_entrada,ponto.horario_saida,'[)'));
        for pausa in select value v from jsonb_array_elements(coalesce(ponto.suiri_descansos,'[]')) loop
            if pausa.v->>'inicio' is not null then
                if pausa.v->>'fim' is null or (pausa.v->>'fim')::timestamptz<(pausa.v->>'inicio')::timestamptz then
                    erros:=array_append(erros,'ponto_oficial_necessario');
                else jornada:=jornada-tstzmultirange(tstzrange((pausa.v->>'inicio')::timestamptz,(pausa.v->>'fim')::timestamptz,'[)'));end if;
            end if;
        end loop;
        if not (faixas<@jornada) then erros:=array_append(erros,'fora_jornada');end if;
    end if;
    select greatest(desde,taxa_atual_desde) into vigencia from suiri_private.vigencia_pontos_jornada where unica;
    if ini is null or vigencia is null or ini<vigencia then erros:=array_append(erros,'periodo_xp');end if;
    if exists(select 1 from suiri_private.fechamentos_pagamento f where f.empresa=emp and f.perfil_id=p_perfil and p_dia between f.inicio and f.fim)
       then erros:=array_append(erros,'folha_fechada');end if;
    select coalesce(sum(extract(epoch from upper(f)-lower(f))),0) into total from unnest(faixas) f;
    if total<=0 then erros:=array_append(erros,'missao_incompleta');end if;
    select coalesce(array_agg(distinct x order by x),'{}') into erros from unnest(erros) x;
    r:=jsonb_build_object('perfil_id',p_perfil,'dia',p_dia,'tarefa',p_tarefa,'titulo',coalesce(tarefa.titulo,'Missão indisponível'),
       'inicio',ini,'fim',fim,'segundos_ativos',floor(total),'eventos',ids,'trilha',trilha,'hash_missao',hash_ref,
       'ponto_hash',case when ponto.id is not null then encode(sha256(convert_to(to_jsonb(ponto)::text,'UTF8')),'hex') end,
       'problemas',erros,'elegivel',cardinality(erros)=0,'conciliada',ja,
       'recibo',case when ja and (c.perfil_id=p_perfil or suiri_private.admin()) then jsonb_build_object('id',c.id,'execucao',c.execucao,'criado_em',c.criado_em,'motivo',c.motivo) end);
    return r||jsonb_build_object('previa',encode(sha256(convert_to(r::text,'UTF8')),'hex'));
end $$;
create or replace function public.suiri_previa_missao_offline_v1(p_empresa text,p_perfil uuid,p_dia date,p_tarefa text)
returns jsonb language sql stable security invoker set search_path='' as $$
select suiri_private.previa_missao_offline(p_empresa,p_perfil,p_dia,p_tarefa) $$;

create or replace function suiri_private.conciliar_missao_offline(p_empresa text,p_perfil uuid,p_dia date,p_tarefa text,p_previa text,p_motivo text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
    uid uuid:=auth.uid();emp text:=suiri_private.empresa();r jsonb;c suiri_private.conciliacoes_missoes_offline;
    pessoa public.perfis;tarefa public.tarefas;e suiri_private.eventos_offline;ids uuid[];
    pos int; item jsonb; exec uuid;cid uuid:=gen_random_uuid();anterior text:=current_setting('suiri.interno',true);
begin
    if uid is null or emp is null or emp is distinct from p_empresa or not suiri_private.admin() or p_perfil is null then
        raise exception 'Somente administrador total pode conciliar.' using errcode='42501';end if;
    if p_dia is null or p_tarefa is null or length(p_tarefa) not between 1 and 100 or p_previa is null
        or p_motivo is null or length(btrim(p_motivo)) not between 5 and 400 then
        raise exception 'Confirme a prévia e justifique.' using errcode='22023';end if;
    -- Ordem comum com a recepção de evidência da mesma missão.
    perform pg_advisory_xact_lock(hashtextextended(emp||':missao-offline:'||p_tarefa,0));
    perform pg_advisory_xact_lock(hashtextextended(emp||':'||p_perfil::text,0));
    perform pg_advisory_xact_lock(hashtextextended(emp||':folha:'||p_perfil::text,0));
    perform pg_advisory_xact_lock(hashtextextended(emp||':ponto-offline:'||p_perfil::text,0));
    select * into pessoa from public.perfis p where p.id=p_perfil and p.empresa_id::text=emp for share;
    if not found then raise exception 'Perfil indisponível.' using errcode='42501';end if;
    perform 1 from suiri_private.vinculos_empresa v where v.usuario_id=p_perfil and v.empresa_id=pessoa.empresa_id and v.ativo for share;
    if not found then raise exception 'Vínculo inativo.' using errcode='42501';end if;
    select * into c from suiri_private.conciliacoes_missoes_offline x where x.empresa_id=emp and x.tarefa_id=p_tarefa;
    if found then
        if c.perfil_id=p_perfil and c.dia=p_dia and c.previa=p_previa and exists(select 1 from public.suiri_historico_tarefas h
            where h.empresa_id=pessoa.empresa_id and h.tarefa_id=p_tarefa and h.registro->>'suiri_execucao_pontos'=c.execucao::text)
          then return jsonb_build_object('id',c.id,'execucao',c.execucao,'conciliada',true,'repetida',true);end if;
        raise exception 'Missão já conciliada; não será reaplicada.' using errcode='40001';
    end if;
    select * into tarefa from public.tarefas t where t.id::text=p_tarefa and t.empresa_id=pessoa.empresa_id for update;
    if not found then raise exception 'Missão indisponível.' using errcode='42501';end if;
    perform 1 from public.livro_ponto p where p.empresa_id=pessoa.empresa_id and p.perfil_id=p_perfil and p.data_registro=p_dia for share;
    perform 1 from suiri_private.eventos_offline x where x.empresa_id=emp and x.evento->>'tarefa'=p_tarefa for update;
    r:=suiri_private.previa_missao_offline(p_empresa,p_perfil,p_dia,p_tarefa);
    if r->>'previa' is distinct from p_previa then raise exception 'A prévia mudou; confira novamente.' using errcode='40001';end if;
    if r->'elegivel' is distinct from 'true'::jsonb then raise exception 'Missão não elegível.' using errcode='22023';end if;
    select array_agg(x::uuid) into ids from jsonb_array_elements_text(r->'eventos') x;
    perform set_config('suiri.interno','sim',true);
    insert into suiri_private.replay_missao_ctx values(pg_backend_pid(),txid_current(),emp,p_tarefa,p_perfil,(r->>'inicio')::timestamptz);
    for e in select * from suiri_private.eventos_offline x where x.empresa_id=emp and x.perfil_id=p_perfil and x.id=any(ids)
            order by x.ocorrido_em,x.lote,x.ordem,x.id loop
        update suiri_private.replay_missao_ctx set ocorrido=e.ocorrido_em where backend=pg_backend_pid() and transacao=txid_current();
        case e.evento->>'tipo'
        when 'missao_inicio' then
            update public.tarefas set status='em_andamento',assumido_por=p_perfil,hora_inicio=e.ocorrido_em
              where id=tarefa.id returning * into tarefa;
        when 'missao_pausa' then
            update public.tarefas set suiri_pausa_inicio=e.ocorrido_em where id=tarefa.id returning * into tarefa;
        when 'missao_retorno' then
            update public.tarefas set suiri_pausa_total_ms=suiri_pausa_total_ms+floor(extract(epoch from e.ocorrido_em-suiri_pausa_inicio)*1000)::bigint,
              suiri_pausa_inicio=null where id=tarefa.id returning * into tarefa;
        when 'subtarefa_concluir' then
            select s.item,s.p::int-1 into item,pos from jsonb_array_elements(tarefa.subitens) with ordinality s(item,p)
              where s.item->>'id'=e.evento->>'item';
            item:=item||jsonb_build_object('concluido',true,'feito_por',p_perfil,'concluido_em',e.ocorrido_em);
            update public.tarefas set subitens=jsonb_set(subitens,array[pos::text],item,false) where id=tarefa.id returning * into tarefa;
        when 'missao_fim' then
            update public.tarefas set status='concluida',hora_fim=e.ocorrido_em,aguardando_aprovacao=false where id=tarefa.id returning * into tarefa;
        else raise exception 'Evento inesperado durante conciliação.' using errcode='22023';
        end case;
    end loop;
    exec:=tarefa.suiri_execucao_pontos;
    if tarefa.status<>'concluida' or exec is null or tarefa.suiri_finalizado_por is distinct from p_perfil
       or tarefa.suiri_pontos_inicio is distinct from (r->>'inicio')::timestamptz
       or tarefa.suiri_pontos_fim is distinct from (r->>'fim')::timestamptz
       or exists(select 1 from suiri_private.atividade_pontos i where i.execucao=exec and (i.perfil_id<>p_perfil or i.fim is null))
       or not exists(select 1 from public.suiri_historico_tarefas h where h.empresa_id=pessoa.empresa_id
            and h.tarefa_id=p_tarefa and h.concluida_em=tarefa.hora_fim and h.registro->>'suiri_execucao_pontos'=exec::text)
       or (select coalesce(floor(sum(extract(epoch from i.fim-i.inicio))),0) from suiri_private.atividade_pontos i where i.execucao=exec and i.perfil_id=p_perfil)
            is distinct from (r->>'segundos_ativos')::numeric then
        raise exception 'Falha na validação do lançamento oficial; transação cancelada.' using errcode='22023';end if;
    insert into suiri_private.conciliacoes_missoes_offline(id,empresa_id,tarefa_id,perfil_id,dia,execucao,eventos,previa,resultado,motivo,criado_por)
      values(cid,emp,p_tarefa,p_perfil,p_dia,exec,ids,p_previa,r-array['trilha','previa'],btrim(p_motivo),uid);
    update suiri_private.eventos_offline set estado='conferido',revisado_por=uid,revisado_em=clock_timestamp(),motivo=btrim(p_motivo)
      where empresa_id=emp and perfil_id=p_perfil and id=any(ids) and estado='pendente';
    delete from suiri_private.replay_missao_ctx where backend=pg_backend_pid() and transacao=txid_current();
    perform set_config('suiri.interno',coalesce(anterior,'nao'),true);
    return jsonb_build_object('id',cid,'execucao',exec,'conciliada',true,'repetida',false);
end $$;
create or replace function public.suiri_conciliar_missao_offline_v1(p_empresa text,p_perfil uuid,p_dia date,p_tarefa text,p_previa text,p_motivo text)
returns jsonb language sql security invoker set search_path='' as $$
select suiri_private.conciliar_missao_offline(p_empresa,p_perfil,p_dia,p_tarefa,p_previa,p_motivo) $$;

revoke all on function suiri_private.referencias_missoes_offline(text,text[]),public.suiri_referencias_missoes_offline_v1(text,text[]),
    suiri_private.previa_missao_offline(text,uuid,date,text),public.suiri_previa_missao_offline_v1(text,uuid,date,text),
    suiri_private.conciliar_missao_offline(text,uuid,date,text,text,text),public.suiri_conciliar_missao_offline_v1(text,uuid,date,text,text,text)
from public,anon,authenticated;
grant execute on function suiri_private.referencias_missoes_offline(text,text[]),public.suiri_referencias_missoes_offline_v1(text,text[]),
    suiri_private.previa_missao_offline(text,uuid,date,text),public.suiri_previa_missao_offline_v1(text,uuid,date,text),
    suiri_private.conciliar_missao_offline(text,uuid,date,text,text,text),public.suiri_conciliar_missao_offline_v1(text,uuid,date,text,text,text)
to authenticated;
notify pgrst,'reload schema';
commit;
