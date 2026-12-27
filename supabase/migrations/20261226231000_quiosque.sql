begin;
create table suiri_private.limites_quiosque (
 perfil uuid references public.perfis(id) on delete cascade, tipo text check(tipo in ('origem','destino')),
 desde timestamptz not null, total integer not null, primary key(perfil,tipo)
);
alter table suiri_private.limites_quiosque enable row level security;
revoke all on suiri_private.limites_quiosque from public,anon,authenticated;
create function suiri_private.autorizar_quiosque(origem uuid,destino uuid) returns text language plpgsql security definer set search_path='' as $$
declare endereco text; n integer; m integer;
begin
 select u.email into endereco from suiri_private.vinculos_empresa a
 join suiri_private.vinculos_empresa b on a.empresa_id=b.empresa_id
 join public.perfis x on x.id=a.usuario_id and x.empresa_id=a.empresa_id
 join public.perfis y on y.id=b.usuario_id and y.empresa_id=b.empresa_id
 join auth.users u on u.id=b.usuario_id
 where a.ativo and b.ativo and a.usuario_id=origem and b.usuario_id=destino and origem<>destino and u.email_confirmed_at is not null;
 if endereco is null then return null; end if;
 insert into suiri_private.limites_quiosque as l values(origem,'origem',now(),1)
 on conflict (perfil,tipo) do update set
 total=case when l.desde<=now()-interval '5 minutes' then 1 else l.total+1 end,
 desde=case when l.desde<=now()-interval '5 minutes' then now() else l.desde end returning total into n;
 if n>30 then return null; end if;
 insert into suiri_private.limites_quiosque as l values(destino,'destino',now(),1)
 on conflict (perfil,tipo) do update set
 total=case when l.desde<=now()-interval '5 minutes' then 1 else l.total+1 end,
 desde=case when l.desde<=now()-interval '5 minutes' then now() else l.desde end returning total into m;
 if m<=6 then return endereco; end if;return null;
end $$;
create function public.suiri_autorizar_quiosque_v1(origem uuid,destino uuid) returns text language sql security invoker set search_path='' as $$
 select suiri_private.autorizar_quiosque(origem,destino)
$$;
revoke all on function public.suiri_autorizar_quiosque_v1(uuid,uuid),suiri_private.autorizar_quiosque(uuid,uuid) from public,anon,authenticated;
grant usage on schema suiri_private to service_role;
grant execute on function public.suiri_autorizar_quiosque_v1(uuid,uuid),suiri_private.autorizar_quiosque(uuid,uuid) to service_role;
commit;
