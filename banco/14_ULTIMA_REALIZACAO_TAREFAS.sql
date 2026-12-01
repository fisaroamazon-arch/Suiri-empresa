-- Consulta o último registro confirmado por tarefa, respeitando o RLS existente.
begin;

create index if not exists suiri_historico_empresa_tarefa_data
    on public.suiri_historico_tarefas (empresa_id, tarefa_id, concluida_em desc);

create or replace function public.suiri_ultima_realizacao_tarefas_v1()
returns jsonb
language sql stable security invoker set search_path = ''
as $$
    select coalesce(jsonb_object_agg(t.id::text, jsonb_build_object(
        'concluida_em', ultima.concluida_em, 'responsavel_id', ultima.responsavel_id
    )), '{}'::jsonb)
    from public.tarefas t
    cross join lateral (
        select h.concluida_em, h.registro->>'assumido_por' as responsavel_id
        from public.suiri_historico_tarefas h
        where h.empresa_id = t.empresa_id and h.tarefa_id = t.id::text
        order by h.concluida_em desc
        limit 1
    ) ultima;
$$;

revoke all on function public.suiri_ultima_realizacao_tarefas_v1() from public, anon;
grant execute on function public.suiri_ultima_realizacao_tarefas_v1() to authenticated;

commit;
