-- Preserva as regras instaladas de ponto, gestão, mensagens e alertas inteligentes.
begin;
do $migrar$
declare
 reg text := pg_get_functiondef('suiri_private.push_registrar(uuid,uuid,text,text[])'::regprocedure);
 filtro text := pg_get_functiondef('suiri_private.push_permite(public.perfis,text,jsonb)'::regprocedure);
 limite integer := case when strpos(reg,'''inteligente''')>0 then 16 else 15 end;
 marcador text := 'cardinality(p_categorias) > '||limite;
 f regprocedure;
begin
 if strpos(reg,'''tarefaNova''')=0 then
    if strpos(reg,marcador)=0 or strpos(reg,'''tarefaInicio''')=0 then
        raise exception 'Cadastro de dispositivos incompatível. Confira a lista de categorias.';
    end if;
    execute replace(replace(reg,marcador,'cardinality(p_categorias) > '||(limite+1)),
        '''tarefaInicio''','''tarefaNova'',''tarefaInicio''');
 end if;
 if strpos(filtro,'when ''tarefaNova''')=0 then
    if strpos(filtro,'when ''tarefaInicio''')=0 then raise exception 'Filtro de destinatários incompatível'; end if;
    execute replace(filtro,'when ''tarefaInicio''',$regra$when 'tarefaNova' then p.suiri_participa_missoes is not false and exists (
            select 1 from public.tarefas t
            where t.id=(dados->>'tarefa_id')::uuid and t.empresa_id=p.empresa_id
                and t.criado_por is distinct from p.id and t.status='pendente'
                and t.autonoma is not true and t.aguardando_aprovacao is not true and t.assumido_por is null
                and (t.destinado_a=p.id or (t.destinado_a is null and coalesce(t.setor_destinado,'')
                    in ('','todos',coalesce(nullif(p.setor,''),'frente'))))
        )
        when 'tarefaInicio'$regra$);
 end if;
 -- Clientes antigos não podem mais solicitar o teste de 30 segundos.
 for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on p.pronamespace=n.oid
    where n.nspname='public' and p.proname='suiri_agendar_teste_push_v1'
 loop
    execute format('revoke execute on function %s from public,anon,authenticated',f);
 end loop;
end $migrar$;

create or replace function suiri_private.push_nova_tarefa() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform suiri_private.push_enfileirar(new.empresa_id::text,'tarefaNova',new.id::text,
    jsonb_build_object('tarefa_id',new.id,'conteudo',jsonb_build_object('referencia',new.id::text)));
 return new;
end $$;
revoke all on function suiri_private.push_nova_tarefa() from public,anon,authenticated;
drop trigger if exists suiri_push_nova_tarefa on public.tarefas;
create trigger suiri_push_nova_tarefa after insert on public.tarefas for each row
 when (new.status='pendente' and new.autonoma is not true and new.aguardando_aprovacao is not true and new.assumido_por is null)
 execute function suiri_private.push_nova_tarefa();
commit;
