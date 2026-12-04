begin;

create or replace function suiri_private.xp_da_tarefa(p_execucao uuid)
returns numeric language sql stable security definer set search_path = ''
as $$
    with titular as (
        select p.id, p.empresa_id
        from suiri_private.perfil_vinculado p
        left join suiri_private.recompensas_empresa r on r.empresa_id = p.empresa_id
        where p.id = auth.uid()
            and (r.configuracao->>'modo') is distinct from 'ranking'
            and exists (select 1 from suiri_private.ler_modulos() where modulo = 'ranking' and habilitado)
    ), janela as (
        select p.id, min(a.inicio) inicio, max(a.fim) fim
        from titular p
        join suiri_private.atividade_pontos a on a.perfil_id = p.id and a.empresa_id = p.empresa_id
        where a.execucao = p_execucao
        group by p.id
        having count(*) filter (where a.fim is null) = 0
    )
    -- A diferença é só o XP extra desta execução. O XP-base da jornada é o mesmo nos dois totais.
    select greatest(0, coalesce(com_tarefa.total,0) - coalesce(sem_tarefa.total,0)) / 100.0
    from janela j
    left join lateral suiri_private.total_pontos_jornada(j.inicio, j.fim, j.id) com_tarefa on true
    left join lateral suiri_private.total_pontos_jornada(j.inicio, j.fim, j.id, p_execucao) sem_tarefa on true
$$;

create or replace function public.suiri_xp_da_tarefa_v1(p_execucao uuid)
returns numeric language sql stable security invoker set search_path = ''
as $$ select suiri_private.xp_da_tarefa(p_execucao) $$;

revoke all on function suiri_private.xp_da_tarefa(uuid), public.suiri_xp_da_tarefa_v1(uuid)
    from public, anon, authenticated;
grant execute on function suiri_private.xp_da_tarefa(uuid), public.suiri_xp_da_tarefa_v1(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
