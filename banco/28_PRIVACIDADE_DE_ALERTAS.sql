begin;

-- A fila verifica esta permissão ao criar e ao reservar uma entrega.
-- A conclusão identifica quem concluiu, mesmo quando há outro responsável.
create or replace function suiri_private.push_permite(p public.perfis, tipo text, dados jsonb)
returns boolean language sql stable set search_path = ''
as $$
    select coalesce(case (case when tipo in ('pontoPausa','pontoRetorno') then 'pontoEntrada' else tipo end)
        when 'mensagem' then p.id::text = dados->>'destinado_a'
        when 'mural' then coalesce(dados->>'setor_destino', '') in ('', 'todos', p.setor)
            or gestao or permissoes ? 'avisos'
        when 'aprovacao' then gestao and (dados->>'destinado_a' is null or p.id::text = dados->>'destinado_a')
        when 'revisao' then case when dados->>'status' = 'pendente' then gestao else p.id::text = dados->>'perfil_id' end
        when 'consumo' then p.id::text = dados->>'perfil_id' or p.is_admin or permissoes ?| array['financeiro','relatorios']
        when 'pontoEntrada' then p.id::text = dados->>'perfil_id' or p.is_admin or permissoes ?| array['ponto','inspecao','financeiro','relatorios']
        when 'pontoSaida' then p.id::text = dados->>'perfil_id' or p.is_admin or permissoes ?| array['ponto','inspecao','financeiro','relatorios']
        when 'pedido' then p.id::text = dados->>'criado_por' or p.is_admin or permissoes ?| array['compras','gestao']
        when 'atraso' then p.is_admin or permissoes ?| array['contas','gestao']
        when 'vencimento' then p.is_admin or permissoes ?| array['contas','gestao']
        when 'pagamento' then p.is_admin or permissoes ?| array['contas','gestao']
        when 'tarefaInicio' then p.is_admin or permissoes ?| array['tarefas','inspecao']
            or p.id::text = dados->>'assumido_por'
        when 'tarefaFim' then p.is_admin or permissoes ?| array['tarefas','inspecao']
            or p.id::text = dados->>'suiri_finalizado_por'
        else false end, false)
    from lateral (
        select p.is_admin or p.is_socio or p.is_gerente as gestao,
            (case when p.is_socio then coalesce(to_jsonb(p.permissoes_socio), '[]') else '[]' end)
            || (case when p.is_gerente then coalesce(to_jsonb(p.permissoes_gerente), '[]') else '[]' end) as permissoes
    ) acesso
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

commit;
