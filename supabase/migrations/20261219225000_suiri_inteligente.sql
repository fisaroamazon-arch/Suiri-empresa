-- 4.4.37: inteligência própria, dados por empresa, recomendações sem mutação operacional.
begin;
create table if not exists suiri_private.intel_fila (
  empresa text primary key, alterado_em timestamptz not null default clock_timestamp()
);
create table if not exists suiri_private.intel_estado (
  empresa text primary key, analisado_em timestamptz, aprendido_em timestamptz,
  falhou_em timestamptz
);
create table if not exists suiri_private.intel_baseline (
  empresa text not null, tarefa text not null, amostras integer not null check(amostras >= 5),
  mediana_seg numeric not null check(mediana_seg > 0), calculado_em timestamptz not null,
  primary key(empresa,tarefa)
);
create table if not exists suiri_private.intel_alertas (
  id uuid primary key default gen_random_uuid(), empresa text not null, chave text not null,
  area text not null check(area in ('missoes','ponto','desempenho','aprovacoes','compras','contas','sistema')),
  nivel text not null check(nivel in ('critico','atencao','melhoria')),
  alvo uuid, permissoes text[] not null default '{}',
  titulo text not null, motivo text not null, sugestao text not null,
  evidencia jsonb not null, rota text not null,
  aberto_em timestamptz not null default now(), visto_em timestamptz not null default now(),
  encerrado_em timestamptz, push_enviado boolean not null default false
);
create unique index if not exists intel_alerta_aberto on suiri_private.intel_alertas(empresa,chave) where encerrado_em is null;
create index if not exists intel_alerta_escopo on suiri_private.intel_alertas(empresa,alvo,encerrado_em);
create table if not exists suiri_private.intel_decisoes (
  id uuid primary key default gen_random_uuid(), seq bigint generated always as identity, alerta uuid not null references suiri_private.intel_alertas(id) on delete cascade,
  ator uuid not null, acao text not null check(acao in ('revisar','adiar','dispensar','reativar')),
  criado_em timestamptz not null default clock_timestamp(), adiado_ate timestamptz
);
create index if not exists intel_decisao_ultimo on suiri_private.intel_decisoes(alerta,ator,seq desc);
alter table suiri_private.intel_fila enable row level security;
alter table suiri_private.intel_estado enable row level security;
alter table suiri_private.intel_baseline enable row level security;
alter table suiri_private.intel_alertas enable row level security;
alter table suiri_private.intel_decisoes enable row level security;
revoke all on suiri_private.intel_fila,suiri_private.intel_estado,suiri_private.intel_baseline,
  suiri_private.intel_alertas,suiri_private.intel_decisoes from public,anon,authenticated;

-- Independente do ranking. Respeita a configuração existente de módulos por empresa.
insert into suiri_private.catalogo_modulos(codigo,nome,habilitado_por_padrao,configuravel)
values ('inteligente','Suíri Inteligente',true,true) on conflict(codigo) do nothing;
create or replace function suiri_private.intel_habilitado(emp text)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select c.habilitado from suiri_private.configuracao_modulos c
   where c.empresa_id::text=emp and c.modulo='inteligente'),
   (select m.habilitado_por_padrao from suiri_private.catalogo_modulos m where codigo='inteligente'),false)
$$;

-- A decisão só afeta a apresentação para o próprio ator; nunca os registros da empresa.
create or replace function suiri_private.intel_visivel(a suiri_private.intel_alertas)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(auth.uid() is not null and a.empresa=suiri_private.empresa()
   and suiri_private.intel_habilitado(a.empresa)
   and (case when a.alvo is not null then a.alvo=auth.uid()
      else suiri_private.admin() or exists(select 1 from unnest(a.permissoes) p where suiri_private.permissao(p)) end),false)
$$;

-- Treinamento diário: somente execuções concluídas e durações positivas,
-- sem comparar ou classificar pessoas. Intervalo de 90 dias; mínimo de cinco amostras.
create or replace function suiri_private.intel_aprender(emp text, instante timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare empresa_alvo public.empresas.id%type;
begin
 select id into empresa_alvo from public.empresas where id::text=emp;
 if empresa_alvo is null then return; end if;
 delete from suiri_private.intel_baseline where empresa=emp;
 insert into suiri_private.intel_baseline
 select emp,h.tarefa_id,count(*)::int,
   percentile_cont(0.5) within group(order by segundos),instante
 from (
   select a.tarefa_id,
     extract(epoch from a.concluida_em-(a.registro->>'hora_inicio')::timestamptz)
       - greatest(0,coalesce(case when a.registro->>'suiri_pausa_total_ms' ~ '^\d+$'
          then (a.registro->>'suiri_pausa_total_ms')::numeric end,0))/1000 as segundos
   from public.suiri_historico_tarefas a
   where a.empresa_id=empresa_alvo and a.concluida_em between instante-interval '90 days' and instante
     and a.registro->>'hora_inicio' ~ '^\d{4}-\d{2}-\d{2}T'
 ) h where segundos between 1 and 86400
 group by h.tarefa_id having count(*)>=5;
end $$;

-- Candidatos determinísticos: cada ocorrência é explicada por contagens, prazo ou amostra.
-- Nenhuma inferência de ausência, fraude, preguiça ou culpa a partir de registros incompletos.
create or replace function suiri_private.intel_candidatos(emp text, instante timestamptz)
returns table(chave text,area text,nivel text,alvo uuid,permissoes text[],titulo text,motivo text,
  sugestao text,evidencia jsonb,rota text)
language sql stable set search_path='' as $$
with e as (select id from public.empresas where id::text=emp),
hoje as (select (instante at time zone 'America/Sao_Paulo')::date d),
t as (
 select t.*,coalesce(t.suiri_pontos_inicio,t.hora_inicio) inicio
 from public.tarefas t join e on e.id=t.empresa_id
 where t.status in ('pendente','em_andamento','aguardando_aprovacao')
), limites as (
 select t.*,least(t.suiri_prazo_execucao+greatest(0,coalesce(t.suiri_pausa_total_ms,0))*interval '1 millisecond',
   case when t.horario_limite_alerta is not null and t.inicio is not null then
    (((t.inicio at time zone 'America/Sao_Paulo')::date
      + case when t.suiri_inicio_previsto is not null
          and t.horario_limite_alerta::time<t.suiri_inicio_previsto::time
          and (t.inicio at time zone 'America/Sao_Paulo')::time>=t.suiri_inicio_previsto::time
        then 1 else 0 end) + t.horario_limite_alerta::time) at time zone 'America/Sao_Paulo'
   end) prazo from t where t.status='em_andamento' and t.suiri_pausa_inicio is null
), atrasadas as (
 select * from limites where prazo<instante
), atrasos as (
 select a.id,a.prioridade,a.prazo,a.suiri_execucao_pontos,a.inicio,
   null::uuid pessoa from atrasadas a
 union all
 select a.id,a.prioridade,a.prazo,a.suiri_execucao_pontos,a.inicio,p.id
 from atrasadas a join public.perfis p on p.empresa_id=a.empresa_id and p.suiri_participa_missoes
   and (p.id=a.assumido_por or coalesce(to_jsonb(a.ajudantes),'[]'::jsonb) ? p.id::text)
), ponto_aberto as (
 select l.id,l.perfil_id,l.horario_entrada from public.livro_ponto l join e on e.id=l.empresa_id
 where l.horario_saida is null and l.horario_entrada < instante-interval '18 hours'
 and l.status_turno in ('presente','diaria_aprovada')
), contagens as (
 select 'urgentes-pendentes' chave,'missoes' area,'atencao' nivel,array['tarefas','inspecao'] perms,
 'Missões urgentes pendentes' titulo,'Há missões com prioridade urgente ainda não iniciadas.' motivo,
 'Revise a disponibilidade e as prioridades da equipe.' sugestao,count(*) qtd,'missoes' rota
 from t where status='pendente' and prioridade::text='1'
 union all
 select 'checklist-pendente','missoes','atencao',array['tarefas','inspecao'],
 'Checklists obrigatórios em aberto','Execuções em andamento possuem subtarefas obrigatórias não concluídas.',
 'Revise o checklist antes de finalizar.',count(*),'missoes'
 from t where status='em_andamento' and suiri_pausa_inicio is null and suiri_checklist_obrigatorio
 and exists(select 1 from jsonb_array_elements(case when jsonb_typeof(t.subitens)='array' then t.subitens else '[]'::jsonb end) i
   where coalesce(i->>'opcional','false')<>'true' and coalesce(i->>'concluido','false')<>'true')
 union all
 select 'aprovacao-missao','aprovacoes','atencao',array['tarefas'],
 'Missões aguardando aprovação','Execuções aguardam a análise de um usuário autorizado.',
 'Revise as solicitações no mural e nas missões.',count(*),'aprovacoes'
 from t where status='aguardando_aprovacao'
 union all
 select 'aprovacao-diaria','aprovacoes','atencao',array['ponto'],
 'Diárias aguardando aprovação','Registros de diária aguardam decisão.',
 'Revise o livro ponto.',count(*),'ponto'
 from public.livro_ponto l join e on e.id=l.empresa_id where l.status_turno='aguardando_aprovacao_diaria'
 union all
 select 'pedidos-reposicao','compras','atencao',array['compras'],
 'Pedidos de reposição pendentes','Há pedidos de compra ainda pendentes.',
 'Revise os pedidos e defina prioridades.',count(*),'compras'
 from public.pedidos_compra x join e on e.id=x.empresa_id where x.status='pendente'
 union all
 select 'consumo-revisao','compras','atencao',array['compras','financeiro'],
 'Consumos aguardando revisão','Solicitações de consumo aguardam revisão dos valores informados.',
 'Confira as solicitações pela função de consumo.',count(*),'consumo'
 from public.suiri_consumo_revisao x join e on e.id=x.empresa_id where x.status='pendente'
 union all
 select 'contas-vencem','contas','atencao',array['contas'],
 'Contas vencendo ou vencidas','Existem contas pendentes com vencimento até hoje.',
 'Confira os vencimentos antes de confirmar qualquer pagamento.',count(*),'contas'
 from public.contas_pagar c join e on e.id=c.empresa_id cross join hoje
 where c.status='pendente' and c.data_vencimento<=hoje.d
 union all
 select 'turnos-abertos','ponto','atencao',array['ponto'],
 'Turnos abertos há mais de 18 horas','Alguns horários de entrada não têm saída registrada há mais de 18 horas. Pode ser um turno longo ou falta de sincronização.',
 'Confira os registros; não é uma constatação de irregularidade.',count(*),'ponto'
 from ponto_aberto
), aprendizado as (
 select a.id,a.suiri_execucao_pontos,a.inicio,b.amostras,b.mediana_seg,b.calculado_em,
   floor(extract(epoch from instante-a.inicio)-greatest(0,coalesce(a.suiri_pausa_total_ms,0))/1000)::bigint segundos
 from t a join suiri_private.intel_baseline b on b.empresa=emp and b.tarefa=a.id::text
 where a.status='em_andamento' and a.suiri_pausa_inicio is null and a.inicio is not null
   and b.calculado_em>=instante-interval '2 days'
), pessoais_consumo as (
 select c.perfil_id,count(*) qtd from public.suiri_consumo_revisao c join e on e.id=c.empresa_id
 where c.status='pendente' group by c.perfil_id
)
select 'prazo:'||a.id::text||':'||coalesce(a.suiri_execucao_pontos::text,a.inicio::text,'sem_inicio')||':'||coalesce(a.pessoa::text,'empresa'),
 'missoes',case when a.prioridade::text='1' then 'critico' else 'atencao' end,a.pessoa,
 array['tarefas','inspecao'],'Prazo de missão excedido',
 'Uma execução sem pausa ultrapassou o prazo registrado no sistema.',
 'Abra as missões para revisar o prazo e a necessidade de ajuda.',
 jsonb_build_object('quantidade',1,'prazo',a.prazo,'tarefa',a.id),'missoes' from atrasos a
union all
select c.chave,c.area,c.nivel,null::uuid,c.perms,c.titulo,c.motivo,c.sugestao,jsonb_build_object('quantidade',c.qtd),c.rota
 from contagens c where c.qtd>0
union all
select 'ponto:'||l.id::text,'ponto','atencao',l.perfil_id,array[]::text[],
 'Expediente aberto há mais de 18 horas','Seu registro de entrada ainda não possui saída. Pode ser um turno longo ou falta de sincronização.',
 'Confira seu próprio livro ponto.',jsonb_build_object('entrada',l.horario_entrada),'meu_ponto'
 from ponto_aberto l
union all
select 'consumo:'||p.perfil_id::text,'compras','atencao',p.perfil_id,array[]::text[],
 'Seu consumo aguarda revisão','Existem solicitações suas ainda pendentes de análise.',
 'Acompanhe suas solicitações no perfil.',jsonb_build_object('quantidade',p.qtd),'perfil'
 from pessoais_consumo p
union all
select 'urgente-pessoal:'||t.id::text||':'||p.id::text,'missoes','atencao',p.id,array[]::text[],
 'Sua missão urgente está pendente','Uma missão urgente foi designada ao seu perfil e ainda não foi iniciada.',
 'Veja as instruções e priorize conforme a orientação da equipe.',jsonb_build_object('quantidade',1,'tarefa',t.id),'missoes'
 from t join public.perfis p on p.empresa_id=t.empresa_id and p.id=t.destinado_a and p.suiri_participa_missoes
 where t.status='pendente' and t.prioridade::text='1'
union all
select 'duracao:'||a.id::text||':'||coalesce(a.suiri_execucao_pontos::text,a.inicio::text),
 'desempenho','melhoria',null::uuid,array['tarefas','relatorios'],
 'Oportunidade de revisar a duração da missão',
 'A duração ativa desta missão ultrapassou 150% da mediana das execuções anteriores. Isso não avalia o funcionário.',
 'Investigue a demanda, os materiais, as orientações e a organização do trabalho.',
 jsonb_build_object('amostras',a.amostras,'mediana_min',round(a.mediana_seg/60,1),'atual_min',round(a.segundos/60.0,1),'tarefa',a.id,'aprendido_em',a.calculado_em),'missoes'
 from aprendizado a where a.segundos>greatest(300,a.mediana_seg*1.5)
union all
select 'push-desatualizado','sistema','atencao',null::uuid,array[]::text[],
 'Serviço de notificações sem sinal recente','O servidor de notificações não registrou consulta nos últimos 15 minutos, embora existam aparelhos ativos.',
 'Confira as notificações; isso não prova perda de mensagens.',jsonb_build_object('janela_min',15),'ajustes'
 where exists(select 1 from suiri_private.push_aparelhos a where a.empresa=emp and a.atualizado_em>instante-interval '60 days')
 and not exists(select 1 from suiri_private.push_estado s where s.consultado_em>instante-interval '15 minutes')
$$;

-- Estende apenas a categoria de notificação; conserva a regra atual das categorias existentes.
CREATE OR REPLACE FUNCTION suiri_private.push_permite(p public.perfis, tipo text, dados jsonb)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
    select coalesce(case (case when tipo in ('pontoPausa','pontoRetorno') then 'pontoEntrada' else tipo end)
        when 'inteligente' then exists (
            select 1 from suiri_private.intel_alertas a
            where a.id::text=dados->>'alerta' and a.empresa=p.empresa_id::text
             and a.encerrado_em is null and a.nivel='critico' and suiri_private.intel_habilitado(a.empresa)
             and case when a.alvo is null then p.is_admin or acesso.permissoes ?| a.permissoes
                 else p.id=a.alvo and p.suiri_participa_missoes and not (p.is_admin or acesso.permissoes ?| array['tarefas','inspecao']) end
        )
        when 'mensagem' then p.id::text = dados->>'destinado_a'
        when 'mural' then coalesce(dados->>'setor_destino', '') in ('', 'todos', p.setor)
            or gestao or permissoes ? 'avisos'
        when 'aprovacao' then (p.is_admin or permissoes ?| array['tarefas','ponto']) and (dados->>'destinado_a' is null or p.id::text = dados->>'destinado_a')
        when 'revisao' then case when dados->>'status' = 'pendente' then p.is_admin or permissoes ?| array['compras','financeiro'] else p.id::text = dados->>'perfil_id' end
        when 'consumo' then p.id::text = dados->>'perfil_id' or p.is_admin or permissoes ?| array['financeiro','relatorios']
        when 'pontoEntrada' then p.id::text = dados->>'perfil_id' or p.is_admin or permissoes ?| array['ponto','inspecao','financeiro','relatorios']
        when 'pontoSaida' then p.id::text = dados->>'perfil_id' or p.is_admin or permissoes ?| array['ponto','inspecao','financeiro','relatorios']
        when 'pedido' then p.id::text = dados->>'criado_por' or p.is_admin or permissoes ? 'compras'
        when 'atraso' then p.is_admin or permissoes ? 'contas'
        when 'vencimento' then p.is_admin or permissoes ? 'contas'
        when 'pagamento' then p.is_admin or permissoes ? 'contas'
        when 'tarefaInicio' then p.is_admin or permissoes ?| array['tarefas','inspecao']
            or p.id::text = dados->>'assumido_por'
        when 'tarefaFim' then p.is_admin or permissoes ?| array['tarefas','inspecao']
            or p.id::text = dados->>'suiri_finalizado_por'
        else false end, false)
    from lateral (
        select p.is_admin as gestao,
            coalesce(p.suiri_permissoes_individuais,
            (case when p.is_socio then coalesce(to_jsonb(p.permissoes_socio), '[]') else '[]' end)
            || (case when p.is_gerente then coalesce(to_jsonb(p.permissoes_gerente), '[]') else '[]' end)) as permissoes
    ) acesso
$function$;

CREATE OR REPLACE FUNCTION suiri_private.push_registrar(p_instalacao uuid, p_sessao uuid, p_token text, p_categorias text[])
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
    empresa_atual text := suiri_private.empresa();
    usuario uuid := auth.uid();
    pronto boolean := exists (select 1 from suiri_private.push_estado where consultado_em > now() - interval '3 minutes');
begin
    if empresa_atual is null or usuario is null or p_instalacao is null or p_sessao is null then
        raise exception 'Sessão inválida para registrar notificações.' using errcode = '42501';
    end if;
    if exists (
        select 1 from suiri_private.push_aparelhos where instalacao = p_instalacao and perfil_id = usuario
            and empresa = empresa_atual and sessao = p_sessao and token = p_token and categorias = p_categorias
            and atualizado_em > now() - interval '1 day'
    ) then return pronto; end if;
    if p_token is null or length(p_token) not between 24 and 4096 or p_token !~ '^[a-zA-Z0-9:_-]+$'
        or p_categorias is null or cardinality(p_categorias) > 16
        or not p_categorias <@ array['mural','mensagem','vencimento','atraso','pagamento','tarefaInicio','tarefaFim',
            'pontoEntrada','pontoSaida','pontoPausa','pontoRetorno','consumo','revisao','pedido','aprovacao','inteligente'] then
        raise exception 'Configuração de notificações inválida.' using errcode = '22023';
    end if;
    -- Uma reinstalação pode manter o token durante a rotação do identificador local.
    perform pg_advisory_xact_lock(hashtextextended(p_token, 0));
    delete from suiri_private.push_aparelhos a where a.token = p_token and a.instalacao <> p_instalacao;
    insert into suiri_private.push_aparelhos as a(instalacao, sessao, perfil_id, empresa, token, categorias)
    values (p_instalacao, p_sessao, usuario, empresa_atual, p_token, p_categorias)
    on conflict (instalacao) do update set sessao = excluded.sessao, perfil_id = excluded.perfil_id,
        empresa = excluded.empresa, token = excluded.token, categorias = excluded.categorias, atualizado_em = now()
    where a.token = excluded.token or (a.perfil_id = usuario and a.sessao = excluded.sessao);
    if not found then
        raise exception 'Reative as notificações neste aparelho.' using errcode = '42501';
    end if;
    return pronto;
end
$function$;

revoke all on function suiri_private.push_permite(public.perfis,text,jsonb),suiri_private.push_registrar(uuid,uuid,text,text[]) from public,anon,authenticated;
grant execute on function suiri_private.push_registrar(uuid,uuid,text,text[]) to authenticated;

-- Marca alterações sem executar análises dentro da gravação original.
create or replace function suiri_private.intel_marcar()
returns trigger language plpgsql security definer set search_path='' as $$
declare emp text;
begin
 if tg_op='DELETE' then emp:=old.empresa_id::text; else emp:=new.empresa_id::text; end if;
 if emp is not null then
  insert into suiri_private.intel_fila(empresa,alterado_em) values(emp,clock_timestamp())
   on conflict(empresa) do update set alterado_em=excluded.alterado_em;
 end if;
 return null;
end $$;
do $$
declare tabela text;
begin
 foreach tabela in array array['tarefas','livro_ponto','suiri_historico_tarefas','contas_pagar','pedidos_compra','suiri_consumo_revisao','perfis']
 loop
  execute format('drop trigger if exists suiri_intel_marcar on public.%I',tabela);
  execute format('create trigger suiri_intel_marcar after insert or update or delete on public.%I for each row execute function suiri_private.intel_marcar()',tabela);
 end loop;
end $$;

-- Dados do módulo seguem a exclusão do perfil/empresa, sem guardar nomes de funcionários.
create or replace function suiri_private.intel_limpar_excluido()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='empresas' then
  delete from suiri_private.intel_alertas where empresa=old.id::text;
  delete from suiri_private.intel_fila where empresa=old.id::text;
  delete from suiri_private.intel_estado where empresa=old.id::text;
  delete from suiri_private.intel_baseline where empresa=old.id::text;
 else
  delete from suiri_private.intel_decisoes where ator=old.id;
  delete from suiri_private.intel_alertas where alvo=old.id;
 end if;
 return null;
end $$;
revoke all on function suiri_private.intel_limpar_excluido() from public,anon,authenticated;
drop trigger if exists suiri_intel_limpar on public.empresas;
create trigger suiri_intel_limpar after delete on public.empresas for each row execute function suiri_private.intel_limpar_excluido();
drop trigger if exists suiri_intel_limpar on public.perfis;
create trigger suiri_intel_limpar after delete on public.perfis for each row execute function suiri_private.intel_limpar_excluido();

create or replace function suiri_private.intel_processar(emp text)
returns boolean language plpgsql security definer set search_path='' as $$
declare instante timestamptz:=clock_timestamp(); dados jsonb; aprendido timestamptz; sinal timestamptz; aviso record;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('suiri:intel:'||emp,0)) then return false; end if;
 select alterado_em into sinal from suiri_private.intel_fila where empresa=emp;
 select aprendido_em into aprendido from suiri_private.intel_estado where empresa=emp;
 if not suiri_private.intel_habilitado(emp) then
  update suiri_private.intel_alertas set encerrado_em=instante where empresa=emp and encerrado_em is null;
 else
  if aprendido is null or (aprendido at time zone 'America/Sao_Paulo')::date<(instante at time zone 'America/Sao_Paulo')::date then
   perform suiri_private.intel_aprender(emp,instante); aprendido:=instante;
  end if;
  select coalesce(jsonb_agg(to_jsonb(c)),'[]'::jsonb) into dados from suiri_private.intel_candidatos(emp,instante) c;
  insert into suiri_private.intel_alertas as a(empresa,chave,area,nivel,alvo,permissoes,titulo,motivo,sugestao,evidencia,rota,aberto_em,visto_em)
  select emp,c.chave,c.area,c.nivel,c.alvo,c.permissoes,c.titulo,c.motivo,c.sugestao,c.evidencia,c.rota,instante,instante
  from jsonb_to_recordset(dados) as c(chave text,area text,nivel text,alvo uuid,permissoes text[],titulo text,motivo text,sugestao text,evidencia jsonb,rota text)
  on conflict(empresa,chave) where encerrado_em is null do update set nivel=excluded.nivel, motivo=excluded.motivo,
    evidencia=excluded.evidencia,sugestao=excluded.sugestao,visto_em=excluded.visto_em,
    push_enviado=case when a.nivel<>excluded.nivel and excluded.nivel='critico' then false else a.push_enviado end;
  update suiri_private.intel_alertas a set encerrado_em=instante
    where a.empresa=emp and a.encerrado_em is null and not exists(select 1 from jsonb_array_elements(dados) c where c->>'chave'=a.chave);
  -- Entrega no canal push já existente. Uma ocorrência gera um aviso genérico;
  -- os detalhes e a autorização continuam exclusivamente no aplicativo.
  for aviso in select id from suiri_private.intel_alertas
    where empresa=emp and encerrado_em is null and nivel='critico' and not push_enviado
    order by aberto_em limit 20
  loop
   begin
    perform suiri_private.push_enfileirar(emp,'inteligente',aviso.id::text,jsonb_build_object('alerta',aviso.id));
    update suiri_private.intel_alertas set push_enviado=true where id=aviso.id;
   exception when others then
    -- Falha temporária do push não apaga a recomendação; nova análise poderá tentar novamente.
    null;
   end;
  end loop;
 end if;
 insert into suiri_private.intel_estado(empresa,analisado_em,aprendido_em,falhou_em) values(emp,instante,aprendido,null)
 on conflict(empresa) do update set analisado_em=excluded.analisado_em,aprendido_em=excluded.aprendido_em,falhou_em=null;
 delete from suiri_private.intel_fila where empresa=emp and alterado_em is not distinct from sinal;
 return true;
end $$;

-- Um único cron limita a carga: alterações recentes até o próximo minuto;
-- sem alterações, nova leitura a cada 15 minutos; até 30 empresas por execução.
create or replace function suiri_private.intel_tick()
returns void language plpgsql security definer set search_path='' as $$
declare emp text; 
begin
 for emp in
   select empresa.id::text from public.empresas empresa
   left join suiri_private.intel_estado s on s.empresa=empresa.id::text
   left join suiri_private.intel_fila f on f.empresa=empresa.id::text
   where (s.falhou_em is null or s.falhou_em<now()-interval '5 minutes')
     and (f.empresa is not null or s.analisado_em is null or s.analisado_em<now()-interval '15 minutes')
   order by s.analisado_em nulls first,empresa.id limit 30
 loop
  begin
   perform suiri_private.intel_processar(emp);
  exception when others then
   insert into suiri_private.intel_estado(empresa,falhou_em) values(emp,clock_timestamp())
   on conflict(empresa) do update set falhou_em=excluded.falhou_em;
  end;
 end loop;
 -- Preserva as recomendações encerradas e o histórico de decisões. Somente a janela de aprendizado é limitada.
end $$;

create or replace function suiri_private.intel_listar(visao text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare emp text:=suiri_private.empresa(); uid uuid:=auth.uid(); estado suiri_private.intel_estado;
begin
 if uid is null or emp is null or visao is null or visao not in ('empresa','pessoal') then
  raise exception 'Acesso inválido.' using errcode='42501';
 end if;
 select * into estado from suiri_private.intel_estado where empresa=emp;
 return jsonb_build_object('habilitado',suiri_private.intel_habilitado(emp),'pode_configurar',suiri_private.admin(),
 'analisado_em',estado.analisado_em,'aprendido_em',estado.aprendido_em,
 'desatualizado',estado.analisado_em is null or estado.analisado_em<now()-interval '20 minutes' or estado.falhou_em is not null,
 'resumo',(select jsonb_build_object(
    'melhorias_hoje',count(*) filter(where a.aberto_em>=date_trunc('day',now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'),
    'melhorias_semana',count(*) filter(where a.aberto_em>=date_trunc('week',now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo'))
    from suiri_private.intel_alertas a where a.empresa=emp and a.nivel='melhoria' and suiri_private.intel_visivel(a)
      and ((visao='empresa' and a.alvo is null) or (visao='pessoal' and a.alvo=uid))),
 'alertas',(select coalesce(jsonb_agg(to_jsonb(r) order by r.ordem,r.aberto_em), '[]'::jsonb) from (
   select a.id,a.area,a.nivel,a.titulo,a.motivo,a.sugestao,a.evidencia,a.rota,a.aberto_em,a.visto_em,
    d.acao,d.adiado_ate,
    case a.nivel when 'critico' then 1 when 'atencao' then 2 else 3 end ordem
   from suiri_private.intel_alertas a
   left join lateral(select acao,adiado_ate from suiri_private.intel_decisoes x
      where x.alerta=a.id and x.ator=uid order by x.seq desc limit 1) d on true
   where a.empresa=emp and a.encerrado_em is null and suiri_private.intel_visivel(a)
    and ((visao='empresa' and a.alvo is null) or (visao='pessoal' and a.alvo=uid))
   order by ordem,a.aberto_em limit 200
 ) r));
end $$;

create or replace function suiri_private.intel_decidir(p_alerta uuid,p_acao text)
returns boolean language plpgsql security definer set search_path='' as $$
declare a suiri_private.intel_alertas; uid uuid:=auth.uid();
begin
 if uid is null or p_acao is null or p_acao not in ('revisar','adiar','dispensar','reativar') then
  raise exception 'Ação inválida.' using errcode='42501';
 end if;
 select * into a from suiri_private.intel_alertas where id=p_alerta and encerrado_em is null for share;
 if not found or not suiri_private.intel_visivel(a) then raise exception 'Recomendação indisponível.' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('suiri:intel:decisao:'||p_alerta::text||':'||uid::text,0));
 if exists(select 1 from (
   select acao,criado_em from suiri_private.intel_decisoes d where d.alerta=p_alerta and d.ator=uid order by d.seq desc limit 1
 ) ultima where ultima.acao=p_acao and ultima.criado_em>now()-interval '5 seconds') then return true; end if;
 insert into suiri_private.intel_decisoes(alerta,ator,acao,adiado_ate)
 values(p_alerta,uid,p_acao,case when p_acao='adiar' then now()+interval '2 hours' end);
 return true;
end $$;

-- Histórico de decisões sem acesso direto às tabelas. O ator vê suas ações;
-- a gestão vê somente alertas das áreas que está autorizada a supervisionar.
create or replace function suiri_private.intel_historico()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare emp text:=suiri_private.empresa(); uid uuid:=auth.uid();
begin
 if uid is null or emp is null then raise exception 'Acesso inválido.' using errcode='42501'; end if;
 return (select coalesce(jsonb_agg(to_jsonb(r)-'seq' order by r.seq desc),'[]'::jsonb) from (
  select d.seq,d.acao,d.criado_em,d.adiado_ate,a.titulo,a.area,
    case when d.ator=uid then 'Você' else coalesce(p.nome,'Integrante') end ator
  from suiri_private.intel_decisoes d join suiri_private.intel_alertas a on a.id=d.alerta
  left join public.perfis p on p.id=d.ator and p.empresa_id::text=emp
  where a.empresa=emp and suiri_private.intel_visivel(a)
   and (d.ator=uid or (a.alvo is null and suiri_private.admin()))
  order by d.seq desc limit 100
 ) r);
end $$;

create or replace function public.suiri_inteligente_listar_v1(p_visao text)
returns jsonb language sql stable security invoker set search_path='' as $$ select suiri_private.intel_listar(p_visao) $$;
create or replace function public.suiri_inteligente_decidir_v1(p_alerta uuid,p_acao text)
returns boolean language sql security invoker set search_path='' as $$ select suiri_private.intel_decidir(p_alerta,p_acao) $$;
create or replace function public.suiri_inteligente_historico_v1()
returns jsonb language sql stable security invoker set search_path='' as $$ select suiri_private.intel_historico() $$;
revoke all on function suiri_private.intel_habilitado(text),suiri_private.intel_visivel(suiri_private.intel_alertas),
 suiri_private.intel_aprender(text,timestamptz),suiri_private.intel_candidatos(text,timestamptz),
 suiri_private.intel_marcar(),suiri_private.intel_processar(text),suiri_private.intel_tick(),
 suiri_private.intel_listar(text),suiri_private.intel_decidir(uuid,text),suiri_private.intel_historico(),
 public.suiri_inteligente_listar_v1(text),public.suiri_inteligente_decidir_v1(uuid,text),public.suiri_inteligente_historico_v1()
 from public,anon,authenticated;
grant execute on function suiri_private.intel_listar(text),suiri_private.intel_decidir(uuid,text),suiri_private.intel_historico(),
 public.suiri_inteligente_listar_v1(text),public.suiri_inteligente_decidir_v1(uuid,text),public.suiri_inteligente_historico_v1() to authenticated;

insert into suiri_private.intel_fila(empresa) select id::text from public.empresas on conflict do nothing;
-- O projeto já usa pg_cron. A migração falha atomicamente se o agendador não estiver instalado.
select cron.schedule('suiri-inteligente-v1','* * * * *','select suiri_private.intel_tick();');
notify pgrst,'reload schema';
commit;
