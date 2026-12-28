-- Aprovação direta do pedido existente, sem alterar o contrato de convites por link.
create or replace function suiri_private.entrada_equipe(acao text, referencia text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 pessoa_atual uuid:=auth.uid(); destino uuid; admin_empresa uuid; endereco text; codigo_atual text;
 ref text:=upper(regexp_replace(referencia,'[. /-]','','g')); saida jsonb;
 candidato uuid; pedido suiri_private.pedidos_equipe; perfil public.perfis; nome_colaborador text; interno text;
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
   select coalesce(jsonb_agg(jsonb_build_object('pessoa',p.pessoa,'email',p.email,'criado',p.criado,'nome',left(coalesce(nullif(btrim(u.raw_user_meta_data->>'nome'),''),nullif(btrim(u.raw_user_meta_data->>'full_name'),''),'Colaborador'),180)) order by p.criado desc),'[]'::jsonb)
   into saida from suiri_private.pedidos_equipe p join auth.users u on u.id=p.pessoa
   where p.empresa=admin_empresa and p.criado>now()-interval '7 days'
   and p.email=lower(u.email) and u.email_confirmed_at is not null
   and not exists(select from public.perfis f where f.id=p.pessoa and f.empresa_id is not null);
   return jsonb_build_object('codigo',codigo_atual,'pedidos',saida);
 end if;
 if acao='aprovar' then
   -- O pedido foi criado por uma conta autenticada; o administrador autoriza
   -- explicitamente essa identidade, nunca um e-mail ou perfil informado pelo cliente.
   if referencia is null or referencia !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
     raise exception 'Pedido indisponível.' using errcode='22023';
   end if;
   candidato:=referencia::uuid;
   perform pg_advisory_xact_lock(hashtext('suiri-user-'||candidato::text));
   -- Revalida a autorização e o destino depois de adquirir o bloqueio.
   if not exists(select 1 from suiri_private.perfil_vinculado where is_admin and empresa_id=admin_empresa) then
     raise exception 'Apenas administradores.' using errcode='42501';
   end if;
   select p.* into pedido from suiri_private.pedidos_equipe p
     join auth.users u on u.id=p.pessoa
     where p.pessoa=candidato and p.empresa=admin_empresa and p.criado>now()-interval '7 days'
       and p.email=lower(u.email) and u.email_confirmed_at is not null for update of p;
   if pedido.pessoa is null then raise exception 'Pedido indisponível.' using errcode='42501'; end if;
   select * into perfil from public.perfis where id=candidato for update;
   if perfil.empresa_id is not null or exists(select 1 from suiri_private.vinculos_empresa where usuario_id=candidato) then
     raise exception 'O vínculo existente precisa ser revisado pelo administrador.' using errcode='42501';
   end if;
   select left(coalesce(nullif(btrim(perfil.nome),''),nullif(btrim(u.raw_user_meta_data->>'nome'),''),
          nullif(btrim(u.raw_user_meta_data->>'full_name'),''),'Colaborador'),180)
     into nome_colaborador from auth.users u where u.id=candidato;
   interno:=current_setting('suiri.interno',true);
   perform set_config('suiri.interno','sim',true);
   if perfil.id is null then
     insert into public.perfis(id,nome,setor,empresa_id,cargo,is_admin,is_socio,is_gerente,pode_fechar_caixa)
     values(candidato,nome_colaborador,'frente',admin_empresa,'staff',false,false,false,false);
   else
     update public.perfis set nome=nome_colaborador,setor='frente',empresa_id=admin_empresa,cargo='staff',
       is_admin=false,is_socio=false,is_gerente=false,pode_fechar_caixa=false,permissoes_socio=default,permissoes_gerente=default
       where id=candidato;
   end if;
   perform set_config('suiri.interno',coalesce(interno,''),true);
   if not exists(select 1 from public.perfis f join suiri_private.vinculos_empresa v on v.usuario_id=f.id and v.empresa_id=f.empresa_id
      where f.id=candidato and f.empresa_id=admin_empresa and v.ativo and f.cargo='staff' and not f.is_admin and not f.is_socio and not f.is_gerente and not f.pode_fechar_caixa) then
     raise exception 'Não foi possível criar vínculo de funcionário.' using errcode='42501';
   end if;
   delete from suiri_private.pedidos_equipe where pessoa=candidato and empresa=admin_empresa;
   return jsonb_build_object('aprovado',true);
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

notify pgrst, 'reload schema';
