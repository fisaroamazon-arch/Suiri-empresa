begin;

alter table public.tarefas
    add column if not exists suiri_intervalo_reinicio_dias smallint not null default 1
        constraint suiri_intervalo_reinicio_valido check (suiri_intervalo_reinicio_dias between 1 and 30);

-- O job já agendado chama esta função. O horário fica associado à data devida,
-- assim um minuto perdido não adia a reabertura para o próximo dia.
create or replace function suiri_private.reiniciar_rotinas(p_empresa text, p_agora timestamptz)
returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
    local_agora timestamp := p_agora at time zone 'America/Sao_Paulo';
    anterior text := current_setting('suiri.interno', true);
    alteradas integer;
begin
    perform set_config('suiri.interno', 'sim', true);

    update public.tarefas t
    set status = 'pendente',
        assumido_por = null,
        ajudantes = (select p.ajudantes
                     from jsonb_populate_record(null::public.tarefas, '{"ajudantes":[]}'::jsonb) p),
        hora_inicio = null,
        hora_fim = null,
        ultimo_reinicio = local_agora::date,
        subitens = coalesce((
            select jsonb_agg(item || jsonb_build_object('concluido', false, 'feito_por', null) order by posicao)
            from jsonb_array_elements(coalesce(t.subitens, '[]'::jsonb)) with ordinality as s(item, posicao)
        ), '[]'::jsonb)
    where t.empresa_id is not null
      and (p_empresa is null or t.empresa_id::text = p_empresa)
      and t.recorrente
      and t.status = 'concluida'
      and t.ultimo_reinicio is distinct from local_agora::date
      and (t.hora_fim at time zone 'America/Sao_Paulo')::date + t.suiri_intervalo_reinicio_dias
          + coalesce(nullif(btrim(t.horario_reinicio::text), '')::time, time '01:00') <= local_agora;

    get diagnostics alteradas = row_count;
    perform set_config('suiri.interno', coalesce(anterior, 'nao'), true);
    return alteradas;
end $$;

-- Clientes antigos podem editar a tarefa sem enviar o novo intervalo.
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
        suiri_intervalo_reinicio_dias = coalesce(meta.suiri_intervalo_reinicio_dias, tarefa.suiri_intervalo_reinicio_dias),
        suiri_checklist_obrigatorio = coalesce(meta.suiri_checklist_obrigatorio, true), subitens = itens
    where id = tarefa.id;
end $$;

notify pgrst, 'reload schema';
commit;
