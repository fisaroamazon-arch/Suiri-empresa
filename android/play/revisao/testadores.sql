-- Instalação SOMENTE no projeto de testes, após preparar as duas contas de revisão.
begin;
do $$
begin
 if not exists (select 1 from suiri_private.revisao_play r
    join public.empresas e on e.id=r.empresa and e.cnpj like 'QAEMPRESA%'
    join auth.users u on u.id=r.gestor and u.email ~ '^gestao-[0-9a-f]{16}@revisao[.]example[.]com$'
    join auth.users v on v.id=r.membro and v.email ~ '^equipe-[0-9a-f]{16}@revisao[.]example[.]com$')
    or exists (select 1 from public.empresas where cnpj is null or cnpj not like 'QAEMPRESA%' and cnpj not like 'QATEST%')
    or exists (select 1 from auth.users u where u.is_anonymous is not true and not exists (
        select 1 from suiri_private.revisao_play r where u.id in (r.gestor,r.membro)))
 then raise exception 'Este ambiente não é exclusivo de testes'; end if;
end $$;

create table if not exists suiri_private.testes_play (
 empresa uuid primary key references public.empresas on delete cascade,
 gestor uuid unique not null, membro uuid unique,
 criado timestamptz not null default now(),
 codigo bytea unique, validade timestamptz, pareamento boolean,
 janela timestamptz not null default now(), convites integer not null default 0
);
create table if not exists suiri_private.tentativas_play (
 usuario uuid primary key references auth.users on delete cascade,
 janela timestamptz not null default now(), usos integer not null default 1
);
alter table suiri_private.testes_play enable row level security;
alter table suiri_private.tentativas_play enable row level security;
revoke all on suiri_private.testes_play,suiri_private.tentativas_play from public,anon,authenticated;
-- Nenhum cadastro convencional neste projeto. As duas contas permanentes já existem.
create or replace function suiri_private.limitar_demo() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.is_anonymous is not true or new.raw_user_meta_data ? 'suiri_cnpj' then
    raise exception 'Cadastro indisponível na demonstração';
 end if;
 perform pg_advisory_xact_lock(hashtext('suiri-limite-acessos-play'));
 if (select count(*) from auth.users where is_anonymous) >= 300 then
    raise exception 'Limite de acessos de demonstração atingido';
 end if;
 return new;
end $$;
revoke all on function suiri_private.limitar_demo() from public,anon,authenticated;
drop trigger if exists suiri_limitar_demo on auth.users;
create trigger suiri_limitar_demo before insert on auth.users for each row execute function suiri_private.limitar_demo();
-- Fechar os caminhos de cadastro convencional inclusive para chamadas diretas.
do $$
declare f regprocedure;
begin
 for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where (n.nspname='public' and (p.proname='suiri_vincular_empresa' or p.proname like 'suiri%convite%'))
    or (n.nspname='suiri_private' and (p.proname in ('vincular','vincular_usuario') or p.proname like '%convite%'))
 loop execute format('revoke execute on function %s from public,anon,authenticated',f); end loop;
end $$;

-- Identidade interna sintética, nunca consultada na Receita.
create or replace function suiri_private.documento_demo() returns text
language plpgsql set search_path='' as $$
declare c text:='QATEST'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
begin
 for i in 0..99 loop
    if suiri_private.cnpj_valido(c||lpad(i::text,2,'0')) then return c||lpad(i::text,2,'0'); end if;
 end loop;
 raise exception 'Falha ao preparar a demonstração';
end $$;
revoke all on function suiri_private.documento_demo() from public,anon,authenticated;

create or replace function suiri_private.experimentar(acao text, chave text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); e uuid; c text; t suiri_private.testes_play%rowtype;
 tentativas int; n int; papel text; convite text;
begin
 if u is null or not exists(select 1 from auth.users where id=u and is_anonymous is true) then
    raise exception 'Sessão de teste necessária' using errcode='42501';
 end if;
 perform pg_advisory_xact_lock(hashtext('suiri-user-'||u::text));
 select empresa_id into e from public.perfis where id=u;
 if e is not null then
    select * into t from suiri_private.testes_play where empresa=e for update;
    if not found or not exists(select 1 from suiri_private.vinculos_empresa
        where usuario_id=u and empresa_id=e and ativo) then raise exception 'Acesso de teste indisponível'; end if;
    papel:=case when u=t.gestor then 'gestao' when u=t.membro then 'equipe' else 'convidado' end;
    if acao in ('convidar','parear','revogar') then
        if t.gestor<>u or not exists(select 1 from public.perfis where id=u and is_admin and empresa_id=e)
        then raise exception 'Apenas o gestor pode convidar' using errcode='42501'; end if;
        if acao='revogar' then
            update suiri_private.testes_play set codigo=null,validade=null where empresa=e;
            return '{"ok":true}';
        end if;
        if acao='parear' and t.membro is not null then raise exception 'Já existe um perfil de equipe neste teste'; end if;
        if acao='convidar' and t.membro is null then raise exception 'Conclua primeiro a configuração da equipe'; end if;
        if t.janela<=now()-interval '1 hour' then t.janela:=now();t.convites:=0;end if;
        if t.convites>=12 then raise exception 'Aguarde para gerar outro convite';end if;
        if (select count(*) from public.perfis where empresa_id=e)>=8 then raise exception 'Equipe de teste completa';end if;
        convite:=upper(substr(replace(gen_random_uuid()::text,'-',''),1,16));
        update suiri_private.testes_play set codigo=sha256(convert_to(convite,'UTF8')),validade=now()+interval '15 minutes',
            pareamento=(acao='parear'),janela=t.janela,convites=t.convites+1 where empresa=e;
        return jsonb_build_object('codigo',convite);
    end if;
    return jsonb_build_object('empresa',e,'papel',papel,'equipe',t.membro is not null);
 end if;
 if acao='criar' then
    perform pg_advisory_xact_lock(hashtext('suiri-nova-demo-play'));
    if (select count(*) from suiri_private.testes_play)>=50 then raise exception 'Limite de empresas de teste atingido';end if;
    c:=suiri_private.documento_demo();
    if exists(select 1 from public.empresas where cnpj=c) then raise exception 'Tente novamente';end if;
    e:=(suiri_private.vincular_usuario(u,c,'Marina • Gestão','{"nome_fantasia":"Café Lagoa • Demonstração"}')->>'empresa_id')::uuid;
    if not exists(select 1 from public.perfis where id=u and empresa_id=e and is_admin) then raise exception 'Gestor inválido';end if;
    insert into suiri_private.testes_play(empresa,gestor) values(e,u);
    perform set_config('suiri.interno','sim',true);
    insert into public.tarefas(empresa_id,titulo,criado_por,prioridade,categoria,subitens,aguardando_aprovacao,setor_destinado)
      values(e,'Preparar o salão',u,'1','abertura','[{"id":"a","texto":"Organizar as mesas","concluido":false}]',false,'todos'),
        (e,'Repor bebidas',u,'2','bonus','[]',false,'todos'),(e,'Conferir a copa',u,'3','fechamento','[]',false,'todos');
    insert into public.avisos(empresa_id,titulo,mensagem,criado_por)
      values(e,'Boas-vindas','Use dados fictícios. Registre sua entrada em Ponto e escolha uma missão.',u);
    insert into public.contas_pagar(empresa_id,fornecedor_descricao,valor,data_vencimento,status,criado_por)
      values(e,'Exemplo • Café em grãos',85,current_date+3,'pendente',u);
    return jsonb_build_object('empresa',e,'papel','gestao','equipe',false);
 elsif acao='aceitar' then
    insert into suiri_private.tentativas_play as a(usuario) values(u) on conflict(usuario) do update
        set usos=case when a.janela<now()-interval '15 minutes' then 1 else a.usos+1 end,
            janela=case when a.janela<now()-interval '15 minutes' then now() else a.janela end returning usos into tentativas;
    if tentativas>8 then return '{"erro":"limite"}'; end if;
    if chave is null or chave !~ '^[A-F0-9]{16}$' then return '{"erro":"convite"}';end if;
    select * into t from suiri_private.testes_play where codigo=sha256(convert_to(chave,'UTF8')) and validade>now() for update;
    if not found then return '{"erro":"convite"}'; end if;
    e:=t.empresa;
    select count(*) into n from public.perfis where empresa_id=e;
    select cnpj into c from public.empresas where id=e and cnpj like 'QATEST%';
    if c is null or n>=8 or not exists(select 1 from public.perfis where id=t.gestor and empresa_id=e and is_admin)
        then return '{"erro":"convite"}'; end if;
    perform suiri_private.vincular_usuario(u,c,case when t.pareamento then 'Caio • Equipe' else 'Visitante '||n end,'{}');
    if not exists(select 1 from public.perfis where id=u and empresa_id=e and not is_admin) then raise exception 'Vínculo inválido';end if;
    update suiri_private.testes_play set codigo=null,validade=null,membro=case when t.pareamento then u else membro end where empresa=e;
    if t.pareamento then
        perform set_config('suiri.interno','sim',true);
        insert into public.vales(empresa_id,perfil_id,criado_por,valor,data_vale,observacao)
            values(e,u,t.gestor,25,current_date,'Transporte • Exemplo');
    end if;
    return jsonb_build_object('empresa',e,'papel',case when t.pareamento then 'equipe' else 'convidado' end);
 end if;
 return '{"erro":"sem_vinculo"}';
end $$;
revoke all on function suiri_private.experimentar(text,text) from public,anon,authenticated;
grant execute on function suiri_private.experimentar(text,text) to authenticated;
create or replace function public.suiri_experimentar_v1(p_acao text,p_codigo text default null) returns jsonb
language sql security invoker set search_path='' as $$select suiri_private.experimentar(p_acao,p_codigo)$$;
revoke all on function public.suiri_experimentar_v1(text,text) from public,anon,authenticated;
grant execute on function public.suiri_experimentar_v1(text,text) to authenticated;
commit;
