-- Depois de 20261226230000_internacional e banco/29_CONVITES_POR_LINK.
begin;
do $$ begin
 if to_regclass('suiri_private.cadastro_global') is null or to_regclass('suiri_private.convites_empresa') is null
 then raise exception 'Instale primeiro cadastro global e convites.'; end if;
end $$;
create table suiri_private.codigos_equipe(
 empresa uuid primary key references public.empresas(id) on delete cascade,
 codigo text unique not null default ('SUI-'||upper(substr(gen_random_uuid()::text,1,4))||'-'||upper(substr(gen_random_uuid()::text,1,6)))
);
create table suiri_private.pedidos_equipe(
 pessoa uuid primary key references auth.users(id) on delete cascade,
 empresa uuid not null references public.empresas(id) on delete cascade,
 email text not null, criado timestamptz not null default now()
);
create index pedidos_por_empresa on suiri_private.pedidos_equipe(empresa,criado);
alter table suiri_private.codigos_equipe enable row level security;
alter table suiri_private.pedidos_equipe enable row level security;
revoke all on suiri_private.codigos_equipe,suiri_private.pedidos_equipe from public,anon,authenticated;
create function suiri_private.novo_codigo_equipe() returns trigger language plpgsql security definer set search_path='' as $$
begin
 loop
   insert into suiri_private.codigos_equipe(empresa) values(new.id) on conflict(codigo) do nothing;
   exit when found;
 end loop;
 return new;
end $$;
revoke all on function suiri_private.novo_codigo_equipe() from public,anon,authenticated;
create trigger novo_codigo_equipe after insert on public.empresas for each row execute function suiri_private.novo_codigo_equipe();
insert into suiri_private.codigos_equipe(empresa) select id from public.empresas;

create function suiri_private.entrada_equipe(acao text, referencia text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 pessoa_atual uuid:=auth.uid(); destino uuid; admin_empresa uuid; endereco text; codigo_atual text;
 ref text:=upper(regexp_replace(referencia,'[. /-]','','g')); saida jsonb;
begin
 select lower(u.email) into endereco from auth.users u where u.id=pessoa_atual and u.email_confirmed_at is not null;
 if endereco is null then raise exception 'Confirme seu e-mail.' using errcode='42501'; end if;
 if acao='pedir' then
    perform pg_advisory_xact_lock(hashtext('suiri-user-'||pessoa_atual::text));
    if exists(select from public.perfis where id=pessoa_atual and empresa_id is not null)
      or exists(select from suiri_private.vinculos_empresa where usuario_id=pessoa_atual)
    then raise exception 'Revise o vínculo existente com o administrador.' using errcode='42501'; end if;
    if ref ~ '^SUI[A-F0-9]{10}$' then
      select empresa into destino from suiri_private.codigos_equipe where codigo='SUI-'||substr(ref,4,4)||'-'||substr(ref,8);
    elsif length(ref)=14 and suiri_private.cnpj_valido(ref) then
      select id into destino from public.empresas where cnpj=ref;
    else raise exception 'Use o código ou CNPJ da empresa.' using errcode='22023'; end if;
    if destino is not null then
      insert into suiri_private.pedidos_equipe(pessoa,empresa,email) values(pessoa_atual,destino,endereco)
      on conflict(pessoa) do update set empresa=excluded.empresa,email=excluded.email,criado=now()
        where suiri_private.pedidos_equipe.criado < now()-interval '1 minute';
    end if;
    -- Não expor diretório, funcionários ou resultado da busca pelo documento.
    return jsonb_build_object('recebido',true);
 end if;
 select empresa_id into admin_empresa from suiri_private.perfil_vinculado where is_admin;
 if admin_empresa is null then raise exception 'Apenas administradores.' using errcode='42501'; end if;
 select codigo into codigo_atual from suiri_private.codigos_equipe where empresa=admin_empresa;
 if acao='codigo' then return jsonb_build_object('codigo',codigo_atual); end if;
 if acao='listar' then
   select coalesce(jsonb_agg(jsonb_build_object('email',p.email) order by p.criado desc),'[]'::jsonb)
   into saida from suiri_private.pedidos_equipe p join auth.users u on u.id=p.pessoa
   where p.empresa=admin_empresa and p.criado>now()-interval '7 days'
   and p.email=lower(u.email) and u.email_confirmed_at is not null
   and not exists(select from public.perfis f where f.id=p.pessoa and f.empresa_id is not null);
   return jsonb_build_object('codigo',codigo_atual,'pedidos',saida);
 end if;
 if acao in ('convidar','recusar') then
   delete from suiri_private.pedidos_equipe x where x.empresa=admin_empresa and x.email=lower(referencia)
       and x.criado>now()-interval '7 days' and exists(select 1 from auth.users u where u.id=x.pessoa and lower(u.email)=x.email and u.email_confirmed_at is not null)
       and not exists(select 1 from public.perfis f where f.id=x.pessoa and f.empresa_id is not null)
       returning x.email into endereco;
   if not found then raise exception 'Pedido indisponível.'; end if;
   if acao='convidar' then return suiri_private.criar_convite(endereco); end if;
   return jsonb_build_object('removido',true);
 end if;
 return null;
end $$;
create function public.suiri_entrada_equipe_v1(acao text, referencia text default null) returns jsonb language sql security invoker set search_path='' as $$
 select suiri_private.entrada_equipe(acao,referencia)
$$;
revoke all on function public.suiri_entrada_equipe_v1(text,text),suiri_private.entrada_equipe(text,text) from public,anon;
grant execute on function public.suiri_entrada_equipe_v1(text,text),suiri_private.entrada_equipe(text,text) to authenticated;
commit;
