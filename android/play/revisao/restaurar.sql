-- Exclusivo do projeto isolado de revisão. Não faz parte das migrações de produção.
begin;
create table if not exists suiri_private.revisao_play (
 unico boolean primary key default true check(unico),
 empresa uuid not null, gestor uuid not null, membro uuid not null,
 ciclo bigint not null default 0, ultima timestamptz, check(gestor<>membro)
);
alter table suiri_private.revisao_play enable row level security;
revoke all on suiri_private.revisao_play from public,anon,authenticated;
do $$
declare
 e uuid; g uuid; m uuid;
begin
 if exists(select 1 from suiri_private.revisao_play) then return; end if;
 if (select count(*) from public.empresas)<>1 or (select count(*) from auth.users)<>2
    or (select count(*) from public.perfis)<>2 then raise exception 'Projeto não exclusivo de revisão'; end if;
 select id into strict e from public.empresas where cnpj like 'QAEMPRESA%';
 select p.id into strict g from public.perfis p join auth.users u on u.id=p.id
    where p.empresa_id=e and p.is_admin and u.email ~ '^gestao-[a-f0-9]{16}@revisao[.]example[.]com$';
 select p.id into strict m from public.perfis p join auth.users u on u.id=p.id
    where p.empresa_id=e and p.is_admin is not true and u.email ~ '^equipe-[a-f0-9]{16}@revisao[.]example[.]com$';
 insert into suiri_private.revisao_play(empresa,gestor,membro) values(e,g,m) on conflict do nothing;
 if not exists(select 1 from suiri_private.revisao_play where (empresa,gestor,membro)=(e,g,m))
 then raise exception 'Divergência na configuração de revisão';end if;
end $$;

create or replace function suiri_private.restaurar_revisao_play() returns void
language plpgsql security invoker set search_path='' as $$
declare
 cfg suiri_private.revisao_play%rowtype; e uuid;
begin
 select * into strict cfg from suiri_private.revisao_play for update;
 if cfg.ultima is not null and (cfg.ultima at time zone 'America/Sao_Paulo' - interval '3 hours')::date >=
    (now() at time zone 'America/Sao_Paulo' - interval '3 hours')::date then return; end if;
 e:=cfg.empresa;
 if not exists(select 1 from public.empresas where id=e and cnpj like 'QAEMPRESA%')
    or (select count(*) from public.perfis where empresa_id=e)<>2
    or not exists(select 1 from public.perfis p join auth.users u on u.id=p.id where p.id=cfg.gestor and p.empresa_id=e and u.email ~ '^gestao-[a-f0-9]{16}@revisao[.]example[.]com$')
    or not exists(select 1 from public.perfis p join auth.users u on u.id=p.id where p.id=cfg.membro and p.empresa_id=e and u.email ~ '^equipe-[a-f0-9]{16}@revisao[.]example[.]com$')
 then raise exception 'Restauração cancelada. Confira o projeto e os perfis.'; end if;
 -- Somente registros fictícios. Preserva identidades, aceites, denúncias e preferências de push.
 perform set_config('suiri.interno','sim',true);
 delete from suiri_private.bloqueios_mural where empresa=e;
 delete from public.avisos where empresa_id=e;
 delete from public.suiri_historico_tarefas where empresa_id=e;
 delete from public.tarefas where empresa_id=e;
 delete from public.livro_ponto where empresa_id=e;
 delete from suiri_private.atividade_pontos where empresa_id=e;
 delete from suiri_private.pontos_execucao where empresa_id=e;
 delete from suiri_private.fechamentos_pagamento where empresa=e::text;
 delete from public.suiri_consumo_revisao where empresa_id=e;
 delete from public.itens_comprados where empresa_id=e;
 delete from public.vales where empresa_id=e;
 delete from public.pedidos_compra where empresa_id=e;
 delete from public.fechamento_caixa where empresa_id=e;
 delete from public.suiri_recebimentos where empresa_id=e;
 delete from public.suiri_vendas where empresa_id=e;
 delete from public.suiri_contatos where empresa_id=e;
 delete from public.contas_pagar where empresa_id=e;
 delete from public.cardapio_consumo where empresa_id=e;
 update public.empresas set nome_fantasia='Café Lagoa • Testes online',ponto_raio_m=null,
    ponto_latitude=null,ponto_longitude=null,telefone=null,endereco=null where id=e;
 update public.perfis set nome=case when id=cfg.gestor then 'Marina • Gestão' else 'Caio • Equipe' end,
    is_admin=(id=cfg.gestor),is_gerente=false,is_socio=false,permissoes_gerente=null,permissoes_socio=null,
    suiri_permissoes_individuais=null,telefone_whatsapp=null,avatar_url=null,suiri_livre_ponto=true,
    suiri_participa_missoes=true where empresa_id=e and id in (cfg.gestor,cfg.membro);
 insert into public.tarefas(empresa_id,titulo,criado_por,prioridade,categoria,subitens,aguardando_aprovacao)
 values(e,'Abrir o salão',cfg.gestor,'1','abertura','[{"id":"a","texto":"Conferir as mesas","concluido":false}]',false),
       (e,'Repor bebidas',cfg.gestor,'2','bonus','[]',false),
       (e,'Organizar a copa',cfg.gestor,'3','fechamento','[]',false);
 insert into public.vales(empresa_id,perfil_id,criado_por,valor,data_vale,observacao)
 values(e,cfg.membro,cfg.gestor,25,current_date,'Exemplo de transporte');
 insert into public.avisos(empresa_id,titulo,mensagem,criado_por)
 values(e,'Ambiente de testes','Use apenas dados fictícios. Restauração diária às 03h de Brasília.',cfg.gestor);
 -- Remover trabalhos antigos e os alertas gerados apenas pela restauração.
 delete from suiri_private.push_eventos where empresa=e::text;
 update suiri_private.revisao_play set ciclo=ciclo+1,ultima=now() where empresa=e;
end $$;
revoke all on function suiri_private.restaurar_revisao_play() from public,anon,authenticated;
select suiri_private.restaurar_revisao_play();
select cron.schedule('suiri-restaurar-revisao','0 6 * * *','select suiri_private.restaurar_revisao_play()');
commit;
