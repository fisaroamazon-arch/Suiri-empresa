-- Instalar junto com o cliente novo. O identificador de segurança continua sendo empresas.id.
begin;
alter table public.empresas alter column cnpj drop not null;
create table suiri_private.cadastro_global (
 empresa_id uuid primary key references public.empresas(id) on delete cascade,
 tipo text not null check(tipo in ('empresa','autonomo')),
 pais text not null check(pais ~ '^[A-Z]{2}$'),
 registro_declarado text check(length(registro_declarado) between 1 and 64),
 ramo text not null check(length(ramo) between 1 and 100),
 moeda text not null check(moeda in ('BRL','EUR','USD','GBP','MXN','CAD','ARS','CLP','COP','CHF','AUD','PEN','UYU')),
 fuso text not null
);
alter table suiri_private.cadastro_global enable row level security;
revoke all on suiri_private.cadastro_global from public,anon,authenticated;
-- Bloqueia adesão a uma empresa existente pelo simples conhecimento do CNPJ.
-- O vínculo por convite continua passando por aceitar_convite. Recusar se a base mudou.
do $$
declare fn text; trecho text;
begin
 fn:=pg_get_functiondef('suiri_private.vincular_usuario(uuid,text,text,jsonb)'::regprocedure);
 trecho:='select id::text into eid from public.empresas where cnpj=c for update;';
 if position(trecho in fn)=0 then raise exception 'Revisar versão de vincular_usuario'; end if;
 execute replace(fn,trecho,trecho||$guard$
 if eid is not null then raise exception 'Use um convite da empresa.' using errcode='42501'; end if;
 $guard$);
 fn:=pg_get_functiondef('suiri_private.excluir_empresa(text)'::regprocedure);
 trecho:='select e.cnpj into cnpj from public.empresas e where id::text=emp for update;';
 if position(trecho in fn)=0 then raise exception 'Revisar versão de excluir_empresa'; end if;
 execute replace(fn,trecho,$confirm$
 select coalesce(e.cnpj,'SUI'||upper(replace(e.id::text,'-',''))) into strict cnpj
 from public.empresas e where id::text=emp for update;
 $confirm$);
end $$;

create function suiri_private.criar_espaco(p jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); eid uuid; pessoa text:=trim(p->>'nome'); nome text:=trim(p->>'negocio');
 mod text:=nullif(p->>'modelo',''); bruto text:=nullif(trim(p->>'registro'),'');
 c text; antes text:=current_setting('suiri.interno',true);
begin
 if u is null or not exists(select from auth.users where id=u and email_confirmed_at is not null)
 then raise exception 'Confirme seu e-mail.' using errcode='42501'; end if;
 if coalesce(length(pessoa),0) not between 1 and 180 or coalesce(length(nome),0) not between 1 and 180
 or not exists(select from pg_catalog.pg_timezone_names where name=p->>'fuso') then raise exception 'Cadastro inválido'; end if;
 if p->>'tipo'='autonomo' then bruto:=null; end if;
 if p->>'pais'='BR' and bruto is not null then
  c:=upper(regexp_replace(bruto,'[./ -]','','g'));
  if c !~ '^[A-Z0-9]{12}[0-9]{2}$' or not suiri_private.cnpj_valido(c) then raise exception 'CNPJ inválido'; end if;
  perform pg_advisory_xact_lock(hashtext('suiri-cnpj-'||c));
  if exists(select from public.empresas where cnpj=c) then raise exception 'Use um convite da empresa.' using errcode='42501'; end if;
 end if;
 perform pg_advisory_xact_lock(hashtext('suiri-user-'||u::text));
 if exists(select from public.perfis where id=u and empresa_id is not null) then raise exception 'Conta já vinculada' using errcode='42501'; end if;
 insert into public.empresas(cnpj,nome_fantasia,razao_social,telefone,endereco)
 values(c,nome,left(p->>'legal',250),left(p->>'telefone',40),left(p->>'endereco',500)) returning id into eid;
 insert into suiri_private.cadastro_global values(eid,p->>'tipo',p->>'pais',case when c is null then bruto end,trim(p->>'ramo'),p->>'moeda',p->>'fuso');
 perform suiri_private.aplicar_modelo_empresa(eid::text,mod);
 perform set_config('suiri.interno','sim',true);
 update public.perfis set empresa_id=eid,nome=pessoa,setor='frente',cargo='adm',is_admin=true,is_socio=false,is_gerente=false,
 pode_fechar_caixa=true,permissoes_socio=default,permissoes_gerente=default where id=u and empresa_id is null;
 if not found then
  insert into public.perfis(id,empresa_id,nome,setor,cargo,is_admin,is_socio,is_gerente,pode_fechar_caixa)
  values(u,eid,pessoa,'frente','adm',true,false,false,true);
 end if;
 perform set_config('suiri.interno',coalesce(antes,'nao'),true);
 if suiri_private.empresa() is distinct from eid::text or suiri_private.admin() is not true then raise exception 'Vínculo não confirmado';end if;
 return eid;
end $$;
create function public.suiri_criar_espaco_v1(p jsonb) returns uuid language sql security invoker set search_path='' as $$select suiri_private.criar_espaco(p)$$;
create function suiri_private.regiao() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('empresa_id',empresa_id,'pais',pais,'moeda',moeda,'fuso',fuso,'ramo',ramo)
 from suiri_private.cadastro_global where empresa_id::text=suiri_private.empresa()
$$;
create function public.suiri_regiao_v1() returns jsonb language sql stable security invoker set search_path='' as $$select suiri_private.regiao()$$;
revoke all on function suiri_private.criar_espaco(jsonb),public.suiri_criar_espaco_v1(jsonb),suiri_private.regiao(),public.suiri_regiao_v1() from public,anon;
grant execute on function suiri_private.criar_espaco(jsonb),public.suiri_criar_espaco_v1(jsonb),suiri_private.regiao(),public.suiri_regiao_v1() to authenticated;
commit;
