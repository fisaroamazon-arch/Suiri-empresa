-- Mesmo tipo de empresa usado pelo vínculo, inclusive em instalações antigas.
create table suiri_private.ia_acessos as
 select usuario_id,empresa_id,array[]::text[] as areas, gen_random_uuid() as revisao
 from suiri_private.vinculos_empresa with no data;
alter table suiri_private.ia_acessos
 add primary key (usuario_id,empresa_id),
 add foreign key (usuario_id,empresa_id) references suiri_private.vinculos_empresa(usuario_id,empresa_id) on delete cascade,
 alter column areas set not null, alter column revisao set not null,
 add check (areas <@ array['chat','photo','tasks','point','purchases','bills','cash']::text[] and 'chat'=any(areas));
alter table suiri_private.ia_acessos enable row level security;
revoke all on table suiri_private.ia_acessos from public,anon,authenticated;

-- Impede que um vínculo reativado recupere autorizações antigas.
create function suiri_private.ia_desvincular() returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from suiri_private.ia_acessos where empresa_id=old.empresa_id and usuario_id=old.usuario_id;
 return new;
end
$$;
revoke all on function suiri_private.ia_desvincular() from public,anon,authenticated;
create trigger ia_revogar_vinculo after update of ativo on suiri_private.vinculos_empresa
 for each row when(new.ativo is not true) execute function suiri_private.ia_desvincular();

-- Só retorna a política efetiva da própria sessão. Não aceita usuário de destino.
create function suiri_private.ia_acesso() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare p record; regras text[]; liberadas text[]:='{}'; rev uuid;
begin
 select * into p from suiri_private.perfil_vinculado where id=auth.uid();
 if not found then raise exception 'Sem vínculo ativo' using errcode='42501'; end if;
 if p.is_admin is true then
   liberadas:=array['chat','tasks','point','purchases','bills','cash','photo'];
 else
   select areas,revisao into regras,rev from suiri_private.ia_acessos where usuario_id=p.id and empresa_id=p.empresa_id;
   if 'chat'=any(regras) then
     liberadas:=array['chat'];
     if 'photo'=any(regras) then liberadas:=array_append(liberadas,'photo'); end if;
     if 'tasks'=any(regras) and (suiri_private.permissao('tarefas') or suiri_private.permissao('relatorios') or suiri_private.permissao('inspecao')) then liberadas:=array_append(liberadas,'tasks'); end if;
     if 'point'=any(regras) and (suiri_private.permissao('ponto') or suiri_private.permissao('financeiro') or suiri_private.permissao('relatorios')) then liberadas:=array_append(liberadas,'point'); end if;
     if 'purchases'=any(regras) and (suiri_private.permissao('compras') or suiri_private.permissao('relatorios')) then liberadas:=array_append(liberadas,'purchases'); end if;
     if 'bills'=any(regras) and suiri_private.permissao('contas') then liberadas:=array_append(liberadas,'bills'); end if;
     if 'cash'=any(regras) and (suiri_private.permissao('fechar_caixa') or suiri_private.permissao('relatorios')) then liberadas:=array_append(liberadas,'cash'); end if;
   end if;
 end if;
 return jsonb_build_object('usuario_id',p.id,'empresa_id',p.empresa_id::text,'is_admin',p.is_admin is true,'areas',liberadas,'revisao',rev);
end $$;

create function suiri_private.ia_gerir(p_empresa text,p_usuario uuid,p_areas text[],p_revisao uuid)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare gestor record; atual uuid; lista jsonb;
begin
 select * into gestor from suiri_private.perfil_vinculado
 where id=auth.uid() and is_admin is true and empresa_id::text=p_empresa;
 if not found then raise exception 'Somente a administração da empresa' using errcode='42501'; end if;
 if p_usuario is not null then
   if p_areas is null or cardinality(p_areas)>7 or coalesce(array_ndims(p_areas),1)<>1 or array_position(p_areas,null) is not null
      or not (p_areas <@ array['chat','photo','tasks','point','purchases','bills','cash']::text[])
      or (cardinality(p_areas)>0 and not ('chat'=any(p_areas))) then raise exception 'Áreas inválidas' using errcode='22023'; end if;
   perform 1 from suiri_private.vinculos_empresa v join public.perfis f on f.id=v.usuario_id and f.empresa_id=v.empresa_id
     where v.usuario_id=p_usuario and v.ativo and v.empresa_id=gestor.empresa_id and f.is_admin is not true
     for update of v,f;
   if not found then raise exception 'Perfil indisponível' using errcode='42501'; end if;
   select revisao into atual from suiri_private.ia_acessos where usuario_id=p_usuario and empresa_id=gestor.empresa_id;
   if atual is distinct from p_revisao then raise exception 'Acesso alterado. Atualize a lista.' using errcode='40001'; end if;
   if cardinality(p_areas)=0 then
      delete from suiri_private.ia_acessos where usuario_id=p_usuario and empresa_id=gestor.empresa_id;
   else
      insert into suiri_private.ia_acessos(usuario_id,empresa_id,areas,revisao) values(p_usuario,gestor.empresa_id,p_areas,gen_random_uuid())
      on conflict(usuario_id,empresa_id) do update set areas=excluded.areas,revisao=excluded.revisao;
   end if;
 elsif p_areas is not null or p_revisao is not null then raise exception 'Selecione uma pessoa' using errcode='22023';
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',f.id,'nome',f.nome,'setor',f.setor,'areas',coalesce(a.areas,'{}'::text[]),'revisao',a.revisao) order by f.nome,f.id),'[]'::jsonb)
 into lista from suiri_private.vinculos_empresa v join public.perfis f on f.id=v.usuario_id and f.empresa_id=v.empresa_id
 left join suiri_private.ia_acessos a on a.usuario_id=v.usuario_id and a.empresa_id=v.empresa_id
 where v.ativo and v.empresa_id=gestor.empresa_id and f.is_admin is not true;
 return lista;
end $$;

create function public.suiri_ia_acesso_v1() returns jsonb language sql stable security invoker set search_path='' as $$
 select suiri_private.ia_acesso()
$$;
create function public.suiri_ia_gerir_v1(p_empresa text,p_usuario uuid,p_areas text[],p_revisao uuid)
 returns jsonb language sql security invoker set search_path='' as $$
 select suiri_private.ia_gerir(p_empresa,p_usuario,p_areas,p_revisao)
$$;
revoke all on function suiri_private.ia_acesso(),suiri_private.ia_gerir(text,uuid,text[],uuid),public.suiri_ia_acesso_v1(),public.suiri_ia_gerir_v1(text,uuid,text[],uuid) from public,anon,authenticated;
grant execute on function suiri_private.ia_acesso(),suiri_private.ia_gerir(text,uuid,text[],uuid),public.suiri_ia_acesso_v1(),public.suiri_ia_gerir_v1(text,uuid,text[],uuid) to authenticated;
notify pgrst,'reload schema';
