-- Os dados privados só são acessados pelas funções que conferem o vínculo.
begin;
create index if not exists familia_perfil_empresa on suiri_private.familia_pessoa(perfil_id,empresa_id);
do $$
declare tabela text;
begin
    foreach tabela in array array['familia_empresa','familia_pessoa','familia_folha','familia_pedidos_usados'] loop
        if not exists (select 1 from pg_policies where schemaname='suiri_private'
            and tablename=tabela and policyname='familia_sem_acesso_direto') then
            execute format('create policy familia_sem_acesso_direto on suiri_private.%I as restrictive for all
                to anon, authenticated using(false) with check(false)', tabela);
        end if;
    end loop;
end $$;
commit;
