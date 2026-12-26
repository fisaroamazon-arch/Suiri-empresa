-- Aplicar antes da interface. A fila fica privada e separada por empresa.
begin;
create table if not exists suiri_private.aceites_mural (
  empresa uuid not null references public.empresas(id) on delete cascade,
  pessoa uuid not null references public.perfis(id) on delete cascade,
  versao int not null, aceito_em timestamptz not null default now(),
  primary key (empresa,pessoa,versao)
);
create table if not exists suiri_private.bloqueios_mural (
  empresa uuid not null references public.empresas(id) on delete cascade,
  pessoa uuid not null references public.perfis(id) on delete cascade,
  alvo uuid not null references public.perfis(id) on delete cascade,
  criado_em timestamptz not null default now(),
  primary key(empresa,pessoa,alvo), check(pessoa<>alvo)
);
create table if not exists suiri_private.denuncias_mural (
  id uuid primary key default gen_random_uuid(),
  empresa uuid not null references public.empresas(id) on delete cascade,
  pessoa uuid references public.perfis(id) on delete set null,
  alvo uuid references public.perfis(id) on delete set null,
  aviso uuid references public.avisos(id) on delete set null,
  motivo text not null check (motivo in ('assedio','discriminacao','violencia','privacidade','spam','outro')),
  detalhe text not null check (length(detalhe)<=400),
  criado_em timestamptz not null default now(),
  decisao text check (decisao in ('manter','ocultar','suspender','reativar')),
  decidido_em timestamptz, moderador uuid references public.perfis(id) on delete set null
);
create index if not exists fila_mural_empresa on suiri_private.denuncias_mural(empresa,criado_em) where decisao is null;
create index if not exists fila_mural_ocultos on suiri_private.denuncias_mural(aviso) where decisao='ocultar';
create index if not exists fila_mural_autor on suiri_private.denuncias_mural(empresa,alvo,decidido_em desc) where decisao in ('suspender','reativar');
create index if not exists fila_mural_envios on suiri_private.denuncias_mural(pessoa,criado_em);
alter table suiri_private.aceites_mural enable row level security;
alter table suiri_private.bloqueios_mural enable row level security;
alter table suiri_private.denuncias_mural enable row level security;
revoke all on suiri_private.aceites_mural,suiri_private.bloqueios_mural,suiri_private.denuncias_mural from public, anon, authenticated;

-- Não mudar a autorização original. Estas condições apenas restringem o acesso.
create or replace function suiri_private.mural_permitido(e uuid, autor uuid, destino uuid, item uuid, envio boolean)
returns boolean language sql stable security definer set search_path='' as $$
 select (not envio or (
    autor=auth.uid() and exists(select 1 from suiri_private.aceites_mural a where a.empresa=e and a.pessoa=autor and versao=1)
    and coalesce((select decisao='reativar' from suiri_private.denuncias_mural d
      where d.empresa=e and d.alvo=autor and d.decisao in ('suspender','reativar') order by decidido_em desc limit 1),true)
 )) and (destino is null or (
    (not envio or exists(select 1 from public.perfis p where p.id=destino and p.empresa_id=e))
    and not exists(select 1 from suiri_private.bloqueios_mural b where b.empresa=e
      and ((b.pessoa=autor and b.alvo=destino) or (b.pessoa=destino and b.alvo=autor)))
 )) and not exists(select 1 from suiri_private.denuncias_mural d where d.empresa=e and d.aviso=item and d.decisao='ocultar')
 and e::text=suiri_private.empresa() and (autor=auth.uid() or destino is null or destino=auth.uid())
$$;
revoke all on function suiri_private.mural_permitido(uuid,uuid,uuid,uuid,boolean) from public,anon;
grant execute on function suiri_private.mural_permitido(uuid,uuid,uuid,uuid,boolean) to authenticated;
drop policy if exists convivencia_ler on public.avisos;
create policy convivencia_ler on public.avisos as restrictive for select to authenticated
 using (tarefa_autonoma_id is not null or ponto_freelance_id is not null
   or suiri_private.mural_permitido(empresa_id,criado_por,destinado_a,id,false));
drop policy if exists convivencia_enviar on public.avisos;
create policy convivencia_enviar on public.avisos as restrictive for insert to authenticated
 with check ((destinado_a is null and (tarefa_autonoma_id is not null or ponto_freelance_id is not null))
   or suiri_private.mural_permitido(empresa_id,criado_por,destinado_a,id,true));

-- Confirmações de leitura e rotinas internas continuam permitidas.
create or replace function suiri_private.preservar_autoria_mural()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if current_user='authenticated' and (new.criado_por,new.empresa_id,new.destinado_a,new.titulo,new.mensagem,
     new.setor_destino,new.ponto_freelance_id,new.tarefa_autonoma_id) is distinct from
     (old.criado_por,old.empresa_id,old.destinado_a,old.titulo,old.mensagem,
      old.setor_destino,old.ponto_freelance_id,old.tarefa_autonoma_id)
 then raise exception 'Para alterar uma publicação, retire-a e publique novamente.'; end if;
 return new;
end $$;
revoke all on function suiri_private.preservar_autoria_mural() from public,anon,authenticated;
drop trigger if exists suiri_preservar_autoria on public.avisos;
create trigger suiri_preservar_autoria before update on public.avisos for each row
 execute function suiri_private.preservar_autoria_mural();

create or replace function public.suiri_convivencia_v1(
 p_acao text, p_alvo uuid default null, p_aviso uuid default null, p_motivo text default null,
 p_detalhe text default '', p_caso uuid default null, p_versao integer default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); e uuid; adm boolean; setor_user text; geral boolean;
 caso suiri_private.denuncias_mural%rowtype;
begin
 select empresa_id, is_admin is true, setor, (is_admin or is_socio or is_gerente) is true
 into e,adm,setor_user,geral from public.perfis where id=u;
 if e is null or e::text is distinct from suiri_private.empresa() then raise exception 'Acesso indisponível'; end if;
 if p_acao='contato' then
   return jsonb_build_object('permitido',p_alvo is not null and p_alvo<>u
      and suiri_private.mural_permitido(e,u,p_alvo,null,true));
 elsif p_acao='aceitar' and p_versao=1 then
   insert into suiri_private.aceites_mural(empresa,pessoa,versao) values(e,u,1) on conflict do nothing;
 elsif p_acao in ('bloquear','desbloquear','denunciar') then
   if p_alvo is null or p_alvo=u or not exists(select 1 from public.perfis where id=p_alvo and empresa_id=e)
   then raise exception 'Pessoa indisponível'; end if;
   if p_acao='bloquear' then
     insert into suiri_private.bloqueios_mural(empresa,pessoa,alvo) values(e,u,p_alvo) on conflict do nothing;
   elsif p_acao='desbloquear' then
     delete from suiri_private.bloqueios_mural where pessoa=u and empresa=e and alvo=p_alvo;
   else
     if p_aviso is not null then
       perform 1 from public.avisos where id=p_aviso and empresa_id=e and criado_por=p_alvo
         and (destinado_a=u or (destinado_a is null and (setor_destino is null or setor_destino in ('todos',setor_user)
             or geral or suiri_private.permissao('avisos'))))
         and (tarefa_autonoma_id is null or suiri_private.permissao('tarefas'))
         and (ponto_freelance_id is null or suiri_private.permissao('ponto'));
       if not found then raise exception 'Aviso indisponível'; end if;
     end if;
     perform pg_advisory_xact_lock(hashtext(u::text));
     if (select count(*) from suiri_private.denuncias_mural where pessoa=u and criado_em>now()-interval '1 hour')>=20
       then raise exception 'Limite de denúncias por hora'; end if;
     if not exists(select 1 from suiri_private.denuncias_mural where empresa=e and pessoa=u and alvo=p_alvo
        and aviso is not distinct from p_aviso and motivo=p_motivo and decisao is null) then
       insert into suiri_private.denuncias_mural(empresa,pessoa,alvo,aviso,motivo,detalhe)
        values(e,u,p_alvo,p_aviso,p_motivo,btrim(p_detalhe));
     end if;
   end if;
 elsif p_acao='fila' and adm then
   return coalesce((select jsonb_agg(x) from (
    select d.id,d.alvo,d.motivo,d.detalhe,d.criado_em,p.nome, left(a.titulo,140) titulo,left(a.mensagem,1200) mensagem,
       (a.id is not null and a.ponto_freelance_id is null and a.tarefa_autonoma_id is null) removivel
    from suiri_private.denuncias_mural d left join public.avisos a on a.id=d.aviso and a.empresa_id=e and a.criado_por=d.alvo
    left join public.perfis p on p.id=d.alvo and p.empresa_id=e
    where d.empresa=e and d.alvo is distinct from u and d.decisao is null order by d.criado_em limit 50
   ) x),'[]'::jsonb);
 elsif p_acao in ('manter','ocultar','suspender') and adm then
   select * into caso from suiri_private.denuncias_mural where empresa=e and id=p_caso
     and alvo is distinct from u and decisao is null for update;
   if not found then raise exception 'Caso indisponível'; end if;
   if p_acao='ocultar' and not exists(select 1 from public.avisos where id=caso.aviso and criado_por=caso.alvo
     and empresa_id=e and ponto_freelance_id is null and tarefa_autonoma_id is null)
     then raise exception 'Aviso indisponível'; end if;
   if p_acao='suspender' and caso.alvo is null then raise exception 'Pessoa indisponível'; end if;
   update suiri_private.denuncias_mural set decisao=p_acao,decidido_em=clock_timestamp(),moderador=u where id=caso.id;
 elsif p_acao='reativar' and adm and p_alvo<>u then
   insert into suiri_private.denuncias_mural(empresa,alvo,motivo,detalhe,decisao,decidido_em,moderador)
    select e,p_alvo,'outro','','reativar',clock_timestamp(),u where exists(
      select 1 from public.perfis where empresa_id=e and id=p_alvo)
    and exists(select 1 from suiri_private.denuncias_mural where empresa=e and alvo=p_alvo and decisao='suspender');
 elsif p_acao is distinct from 'estado' then raise exception 'Ação indisponível';
 end if;
 return jsonb_build_object('aceito',exists(select 1 from suiri_private.aceites_mural where empresa=e and pessoa=u and versao=1),
    'bloqueados',coalesce((select jsonb_agg(alvo) from suiri_private.bloqueios_mural where empresa=e and pessoa=u),'[]'),
    'admin',adm,'suspensos',case when adm then coalesce((select jsonb_agg(alvo) from (
      select distinct on (alvo) alvo,decisao from suiri_private.denuncias_mural where empresa=e and alvo<>u and decisao in ('suspender','reativar')
      order by alvo,decidido_em desc) s where s.decisao='suspender'),'[]') end);
end $$;
revoke all on function public.suiri_convivencia_v1(text,uuid,uuid,text,text,uuid,integer) from public,anon;
grant execute on function public.suiri_convivencia_v1(text,uuid,uuid,text,text,uuid,integer) to authenticated;
-- As regras locais melhoram a resposta no aparelho. O banco decide antes do push.
create or replace function suiri_private.texto_ofensivo(texto text)
returns boolean language plpgsql immutable strict set search_path='' as $$
declare
 forma text;
 regras constant text[] := array[
'idiota','idiotas','imbecil','imbecis','babaca','babacas','otario','otaria',
        'otarios','otarias','arrombado','arrombada','arrombados','arrombadas',
        'cretino','cretina','cretinos','cretinas','desgracado','desgracada',
        'filho da puta','filha da puta','filhos da puta','filhas da puta','fdp',
        'puta','putas','vagabundo','vagabunda','vagabundos','vagabundas',
        'vadia','vadias','piranha de merda','bosta','merda','caralho','porra',
        'vai se foder','vai se fuder','vai tomar no cu','vai pra puta que pariu',
        'seu lixo','sua inutil','seu inutil','voce e um lixo','voce e uma inutil',
        'voce e um inutil','seu burro','sua burra','seu viado','seu viadinho',
        'seu macaco','sua macaca','preto de merda','preta de merda',
        'vou te matar','vou matar voce','vou te bater','vou te quebrar',
        'vou te espancar','vou te estuprar','se mata logo','vai se ferrar','voce e burro','voce e burra','voce e um merda',
        'voce e uma merda','seu retardado','sua retardada','macaco de merda','sua puta',
        'vou acabar com a sua vida','vou acabar com sua vida','vou te dar uma surra',
        'manda nude','manda nudes','me manda foto pelada','me manda foto pelado'
 ];
 expressao text;
begin
 forma:=regexp_replace(normalize(texto,NFKD),U&'[\0300-\036F\200B-\200F\2060\FEFF]','','g');
 forma:=translate(lower(forma collate "C"),'013457@$','oieastas');
 forma:=regexp_replace(forma collate "C",'[^a-z0-9]+',' ','g');
 forma:=regexp_replace(forma collate "C",'([a-z])\1{2,}','\1\1','g');
 -- Só letras ASCII das regras fixas entram no padrão. Nunca interpolar o texto recebido.
 select '(^| )(' || string_agg(padrao,'|') || ')( |$)' into expressao
 from (select string_agg(letra||'{1,2}',' *' order by pos) padrao
       from unnest(regras) r(frase)
       cross join lateral unnest(string_to_array(replace(frase,' ',''),null)) with ordinality t(letra,pos)
       group by frase) lista;
 return forma collate "C" ~ expressao;
end $$;
revoke all on function suiri_private.texto_ofensivo(text) from public,anon,authenticated;

create or replace function suiri_private.filtrar_texto_mural()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and new.titulo is not distinct from old.titulo
     and new.mensagem is not distinct from old.mensagem then return new; end if;
 if suiri_private.texto_ofensivo(new.titulo) then
    raise exception using errcode='SU401', message='Revise o assunto conforme os termos de convivência.';
 end if;
 if suiri_private.texto_ofensivo(new.mensagem) then
    raise exception using errcode='SU402', message='Revise a mensagem conforme os termos de convivência.';
 end if;
 return new;
end $$;
revoke all on function suiri_private.filtrar_texto_mural() from public,anon,authenticated;
drop trigger if exists suiri_filtrar_texto_mural on public.avisos;
create trigger suiri_filtrar_texto_mural before insert or update of titulo,mensagem on public.avisos
 for each row when (new.destinado_a is not null or (new.ponto_freelance_id is null and new.tarefa_autonoma_id is null))
 execute function suiri_private.filtrar_texto_mural();

commit;
