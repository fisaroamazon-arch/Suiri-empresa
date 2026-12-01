-- Mantém os registros anteriores e acrescenta horários de execução com o relógio do servidor.
begin;

alter table public.tarefas
    add column if not exists horario_limite_alerta time,
    add column if not exists suiri_inicio_previsto time,
    add column if not exists suiri_checklist_obrigatorio boolean not null default true,
    add column if not exists suiri_pausa_inicio timestamptz,
    add column if not exists suiri_pausa_total_ms bigint not null default 0;

create or replace function suiri_private.preparar_execucao_tarefa()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare
    internas boolean := coalesce(current_setting('suiri.interno', true), '') = 'sim';
    campos text[] := array['iniciado_em', 'concluido_em', 'duracao_segundos', 'pausa_ms_ao_iniciar'];
begin
    if tg_op = 'INSERT' then
        new.suiri_pausa_inicio := null;
        new.suiri_pausa_total_ms := 0;
        if not internas and jsonb_typeof(new.subitens) = 'array' then
            select coalesce(jsonb_agg(item - campos order by pos), '[]'::jsonb) into new.subitens
            from jsonb_array_elements(new.subitens) with ordinality s(item, pos);
        end if;
        return new;
    end if;
    if old.status = 'em_andamento' and old.suiri_pausa_inicio is not null
       and new.status in ('concluida', 'aguardando_aprovacao') then
        raise exception 'Retome a tarefa antes de finalizar.' using errcode = '22023';
    end if;
    if new.status = 'pendente' and old.status is distinct from new.status then
        new.suiri_pausa_inicio := null;
        new.suiri_pausa_total_ms := 0;
        select coalesce(jsonb_agg((item - campos) || '{"concluido":false,"feito_por":null}'::jsonb order by pos), '[]'::jsonb)
        into new.subitens
        from jsonb_array_elements(coalesce(new.subitens, '[]'::jsonb)) with ordinality s(item, pos);
    elsif not internas then
        new.suiri_pausa_inicio := old.suiri_pausa_inicio;
        new.suiri_pausa_total_ms := old.suiri_pausa_total_ms;
        if old.subitens is distinct from new.subitens and jsonb_typeof(new.subitens) = 'array' then
            if old.suiri_pausa_inicio is not null and not suiri_private.permissao('tarefas') then
                raise exception 'Retome a tarefa antes de alterar os itens.' using errcode = '22023';
            end if;
            -- Clientes antigos ainda conseguem marcar um item, mas não definem seus relógios.
            select coalesce(jsonb_agg((n.item - campos) ||
                case
                    when n.item->'concluido' is not distinct from o.item->'concluido' then
                        jsonb_strip_nulls(jsonb_build_object(
                            'iniciado_em', o.item->'iniciado_em', 'concluido_em', o.item->'concluido_em',
                            'duracao_segundos', o.item->'duracao_segundos', 'pausa_ms_ao_iniciar', o.item->'pausa_ms_ao_iniciar'))
                    when old.status = 'em_andamento' and n.item->'concluido' = 'true'::jsonb then
                        jsonb_build_object('concluido_em', statement_timestamp())
                    else '{}'::jsonb
                end order by n.pos), '[]'::jsonb)
            into new.subitens
            from jsonb_array_elements(new.subitens) with ordinality n(item, pos)
            left join lateral (
                select antigo.dados as item from jsonb_array_elements(coalesce(old.subitens, '[]'::jsonb)) antigo(dados)
                where antigo.dados->>'id' = n.item->>'id' limit 1
            ) o on true;
        end if;
    end if;
    return new;
end $$;

revoke all on function suiri_private.preparar_execucao_tarefa() from public, anon, authenticated;
drop trigger if exists suiri_zy_executar_tarefa on public.tarefas;
create trigger suiri_zy_executar_tarefa before insert or update on public.tarefas
for each row execute function suiri_private.preparar_execucao_tarefa();

create or replace function public.suiri_acao_tarefa_v1(p_tarefa text, p_acao text, p_subitem text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare
    usuario uuid := auth.uid();
    empresa text := suiri_private.empresa();
    gerir boolean := suiri_private.permissao('tarefas');
    tarefa public.tarefas;
    item jsonb;
    pos integer;
    agora timestamptz;
    inicio timestamptz;
    pausado bigint;
    anterior text := current_setting('suiri.interno', true);
begin
    if usuario is null or empresa is null then raise exception 'Sessão sem empresa.' using errcode = '42501'; end if;
    select * into tarefa from public.tarefas t where t.id::text = p_tarefa and t.empresa_id::text = empresa for update;
    if not found then raise exception 'Tarefa indisponível.' using errcode = '42501'; end if;
    if tarefa.status is distinct from 'em_andamento' then
        raise exception 'A tarefa precisa estar em andamento.' using errcode = '22023';
    end if;
    agora := clock_timestamp();
    if p_acao in ('pausar', 'retomar') then
        if tarefa.assumido_por is distinct from usuario and not gerir then
            raise exception 'Só o responsável ou a gestão pode pausar a tarefa.' using errcode = '42501';
        end if;
        if (p_acao = 'pausar' and tarefa.suiri_pausa_inicio is not null)
            or (p_acao = 'retomar' and tarefa.suiri_pausa_inicio is null) then return; end if;
        perform set_config('suiri.interno', 'sim', true);
        update public.tarefas set
            suiri_pausa_inicio = case when p_acao = 'pausar' then agora end,
            suiri_pausa_total_ms = tarefa.suiri_pausa_total_ms
                + coalesce(greatest(0, floor(extract(epoch from agora - tarefa.suiri_pausa_inicio) * 1000))::bigint, 0)
        where id = tarefa.id;
    else
        if not gerir and tarefa.assumido_por is distinct from usuario
            and not (coalesce(to_jsonb(tarefa.ajudantes), '[]'::jsonb) ? usuario::text) then
            raise exception 'Entre na tarefa para registrar os itens.' using errcode = '42501';
        end if;
        if tarefa.suiri_pausa_inicio is not null then
            raise exception 'Retome a tarefa antes de registrar os itens.' using errcode = '22023';
        end if;
        select s.item, s.p::integer - 1 into item, pos
        from jsonb_array_elements(coalesce(tarefa.subitens, '[]'::jsonb)) with ordinality s(item, p)
        where s.item->>'id' = p_subitem limit 1;
        if not found then raise exception 'Item indisponível.' using errcode = '22023'; end if;
        if p_acao = 'iniciar_item' then
            if item->'concluido' = 'true'::jsonb or item->>'iniciado_em' is not null then return; end if;
            item := item || jsonb_build_object('iniciado_em', agora, 'pausa_ms_ao_iniciar', tarefa.suiri_pausa_total_ms);
        elsif p_acao = 'concluir_item' then
            if item->'concluido' = 'true'::jsonb then return; end if;
            inicio := (item->>'iniciado_em')::timestamptz;
            pausado := greatest(0, tarefa.suiri_pausa_total_ms - coalesce((item->>'pausa_ms_ao_iniciar')::bigint, tarefa.suiri_pausa_total_ms));
            item := item || jsonb_build_object('concluido', true, 'feito_por', usuario, 'concluido_em', agora,
                'duracao_segundos', case when inicio is not null then
                    greatest(0, floor(extract(epoch from agora - inicio) - pausado / 1000.0))::bigint end);
        elsif p_acao = 'reabrir_item' then
            if item->'concluido' is distinct from 'true'::jsonb then return; end if;
            if not gerir and item->>'feito_por' is distinct from usuario::text then
                raise exception 'Só quem fez o item ou a gestão pode desmarcá-lo.' using errcode = '42501';
            end if;
            item := (item - array['iniciado_em','concluido_em','duracao_segundos','pausa_ms_ao_iniciar'])
                || '{"concluido":false,"feito_por":null}'::jsonb;
        else
            raise exception 'Ação inválida.' using errcode = '22023';
        end if;
        perform set_config('suiri.interno', 'sim', true);
        update public.tarefas set subitens = jsonb_set(tarefa.subitens, array[pos::text], item, false)
        where id = tarefa.id;
    end if;
    perform set_config('suiri.interno', coalesce(anterior, 'nao'), true);
end $$;

create or replace function public.suiri_editar_tarefa_v1(p_tarefa text, p_dados jsonb)
returns void language plpgsql security definer set search_path = ''
as $$
declare
    empresa text := suiri_private.empresa();
    tarefa public.tarefas;
    meta public.tarefas;
    itens jsonb;
begin
    if auth.uid() is null or empresa is null or not suiri_private.permissao('tarefas') then
        raise exception 'Você não tem permissão para editar tarefas.' using errcode = '42501';
    end if;
    select * into tarefa from public.tarefas t where t.id::text = p_tarefa and t.empresa_id::text = empresa for update;
    if not found then raise exception 'Tarefa indisponível.' using errcode = '42501'; end if;
    meta := jsonb_populate_record(null::public.tarefas, p_dados);
    if nullif(btrim(meta.titulo), '') is null or meta.categoria is null
        or meta.categoria not in ('abertura','bonus','fechamento') or meta.prioridade is null
        or meta.prioridade::text not in ('1','2','3') or jsonb_typeof(meta.subitens) is distinct from 'array' then
        raise exception 'Confira o título, a categoria, a prioridade e os itens.' using errcode = '22023';
    end if;
    if exists (select 1 from jsonb_array_elements(meta.subitens) s
        where nullif(btrim(s->>'texto'), '') is null or nullif(btrim(s->>'id'), '') is null)
        or (select count(distinct s->>'id') from jsonb_array_elements(meta.subitens) s) <> jsonb_array_length(meta.subitens) then
        raise exception 'Há itens sem texto ou com identificação repetida.' using errcode = '22023';
    end if;
    select coalesce(jsonb_agg(coalesce(v.item, '{"concluido":false,"feito_por":null}'::jsonb) || jsonb_build_object(
        'id', n.item->>'id', 'texto', btrim(n.item->>'texto'), 'opcional', n.item->'opcional' is not distinct from 'true'::jsonb
    ) order by n.p), '[]'::jsonb)
    into itens
    from jsonb_array_elements(meta.subitens) with ordinality n(item, p)
    left join lateral (
        select antigo.dados as item from jsonb_array_elements(coalesce(tarefa.subitens, '[]'::jsonb)) antigo(dados)
        where antigo.dados->>'id' = n.item->>'id' limit 1
    ) v on true;
    update public.tarefas set titulo = btrim(meta.titulo), instrucao = meta.instrucao,
        categoria = meta.categoria, prioridade = meta.prioridade, setor_destinado = meta.setor_destinado,
        destinado_a = meta.destinado_a, recorrente = coalesce(meta.recorrente, false),
        horario_reinicio = meta.horario_reinicio, horario_limite_alerta = meta.horario_limite_alerta,
        suiri_inicio_previsto = meta.suiri_inicio_previsto,
        suiri_checklist_obrigatorio = coalesce(meta.suiri_checklist_obrigatorio, true), subitens = itens
    where id = tarefa.id;
end $$;

revoke all on function public.suiri_acao_tarefa_v1(text,text,text), public.suiri_editar_tarefa_v1(text,jsonb) from public, anon;
grant execute on function public.suiri_acao_tarefa_v1(text,text,text), public.suiri_editar_tarefa_v1(text,jsonb) to authenticated;

-- A pontuação usa tempo ativo. O prazo de relógio definido pela gestão continua fixo.
create or replace function suiri_private.pontuar_tarefa()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
    status_anterior text;
    instante timestamptz := clock_timestamp();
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

commit;
