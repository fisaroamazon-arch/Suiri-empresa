-- Autorização de uso único. O servidor não recebe a chave que abre o conteúdo.
begin;
create table suiri_private.trocas_turno (
  bilhete uuid primary key default gen_random_uuid(),
  usuario uuid not null references public.perfis(id) on delete cascade,
  empresa uuid not null references public.empresas(id) on delete cascade,
  ponto uuid not null references public.livro_ponto(id) on delete cascade,
  sessao uuid not null unique,
  pacote text not null check (length(pacote) between 24 and 4096)
);
alter table suiri_private.trocas_turno enable row level security;
revoke all on suiri_private.trocas_turno from public, anon, authenticated;

create function suiri_private.fechar_trocas_turno() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 delete from suiri_private.trocas_turno where ponto=old.id;
 return new;
end $$;
revoke all on function suiri_private.fechar_trocas_turno() from public, anon, authenticated;
create trigger fechar_trocas_turno after update of horario_saida,perfil_id,empresa_id,horario_entrada,status_turno on public.livro_ponto
 for each row when (new.horario_saida is not null or new.perfil_id is distinct from old.perfil_id or
 new.empresa_id is distinct from old.empresa_id or new.horario_entrada is distinct from old.horario_entrada or new.status_turno is distinct from 'presente')
 execute function suiri_private.fechar_trocas_turno();

create function suiri_private.troca_turno(acao text, destino uuid, empresa_id_alvo uuid, turno uuid, ticket uuid, carga text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 origem uuid:=auth.uid(); sid uuid:=nullif(auth.jwt()->>'session_id','')::uuid;
 salvo suiri_private.trocas_turno%rowtype; autorizado boolean;
begin
 if origem is null or sid is null or not exists (
   select 1 from suiri_private.vinculos_empresa v join public.perfis p on p.id=v.usuario_id and p.empresa_id=v.empresa_id
   join auth.sessions s on s.id=sid and s.user_id=v.usuario_id
   where v.ativo and v.usuario_id=origem and v.empresa_id=empresa_id_alvo and (s.not_after is null or s.not_after>now())
 ) then return null; end if;
 if acao='cancelar' then
   delete from suiri_private.trocas_turno where usuario=origem and sessao=sid;
   return null;
 end if;
 select true into autorizado from public.livro_ponto l
 join public.perfis p on p.id=l.perfil_id and p.empresa_id=l.empresa_id
 join suiri_private.vinculos_empresa v on v.usuario_id=p.id and v.empresa_id=p.empresa_id
 where l.id=turno and l.perfil_id=destino and l.empresa_id=empresa_id_alvo
   and l.horario_entrada is not null and l.horario_entrada<=now() and l.horario_saida is null and l.status_turno='presente'
   and v.ativo and p.is_admin is not true and p.is_socio is not true and p.suiri_livre_ponto is not false
 for share of l,p,v;
 if autorizado is not true then return null; end if;
 if acao in ('guardar','confirmar') and origem=destino and
   auth.jwt()->'amr' @> '[{"method":"password"}]'::jsonb then
   if acao='confirmar' then return jsonb_build_object('ativo',true); end if;
   if carga is null or length(carga)>4096 or carga !~ '^[a-zA-Z0-9+/=]{24,}$' then return null; end if;
   insert into suiri_private.trocas_turno(usuario,empresa,ponto,sessao,pacote)
     values(origem,empresa_id_alvo,turno,sid,carga)
     on conflict(sessao) do update set bilhete=gen_random_uuid(),ponto=excluded.ponto,pacote=excluded.pacote
     returning * into salvo;
   return jsonb_build_object('bilhete',salvo.bilhete);
 end if;
 if origem=destino or ticket is null then return null; end if;
 select t.* into salvo from suiri_private.trocas_turno t
   join auth.sessions s on s.user_id=t.usuario and t.sessao=s.id and (s.not_after is null or s.not_after>now())
   where t.bilhete=ticket and t.usuario=destino and t.empresa=empresa_id_alvo and t.ponto=turno for update of t;
 if not found then return null; end if;
 if acao='consultar' then return jsonb_build_object('ativo',true); end if;
 if acao='usar' then
   delete from suiri_private.trocas_turno where bilhete=ticket;
   return jsonb_build_object('pacote',salvo.pacote);
 end if;
 return null;
end $$;
create function public.suiri_troca_turno_v1(acao text, destino uuid, empresa_id_alvo uuid, turno uuid, ticket uuid default null, carga text default null)
returns jsonb language sql security invoker set search_path='' as $$
 select suiri_private.troca_turno(acao,destino,empresa_id_alvo,turno,ticket,carga)
$$;
revoke all on function suiri_private.troca_turno(text,uuid,uuid,uuid,uuid,text),public.suiri_troca_turno_v1(text,uuid,uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function suiri_private.troca_turno(text,uuid,uuid,uuid,uuid,text),public.suiri_troca_turno_v1(text,uuid,uuid,uuid,uuid,text) to authenticated;
commit;
