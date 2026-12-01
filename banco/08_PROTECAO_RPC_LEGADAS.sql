begin;

-- As versões atuais usam suiri_excluir_empresa, suiri_excluir_membro
-- e suiri_excluir_minha_conta. Retira o acesso direto às rotas antigas.
do $$
declare
    assinatura regprocedure;
begin
    for assinatura in
        select p.oid::regprocedure
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.prokind = 'f'
          and p.proname in ('apagar_empresa_completa', 'excluir_propria_empresa')
    loop
        execute format('revoke execute on function %s from public, anon, authenticated', assinatura);
    end loop;
end;
$$;

notify pgrst, 'reload schema';
commit;
