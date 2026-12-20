import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {como,criarBanco} from './test-db.mjs';
const sql=n=>readFileSync('banco/'+n+'.sql','utf8');
const mig=n=>readFileSync('supabase/migrations/'+n,'utf8');
for(const tipo of ['uuid','bigint']){
 const db=await criarBanco(tipo);
 try{
  await db.exec("create role service_role; create schema cron; create function cron.schedule(text,text,text) returns integer language sql as 'select 1';");
  if(tipo==='uuid')await db.exec("alter table tarefas alter column ajudantes drop default,alter column ajudantes type jsonb using to_jsonb(ajudantes),alter column ajudantes set default '[]'::jsonb");
  for(const n of ['02_CONSUMO_APROVACOES','04_CATEGORIAS_COMPRAS','06_PONTUACAO_TAREFAS','09_CONFIGURACAO_MODULOS','10_RANKING_POR_EMPRESA','11_VINCULOS_E_ACESSO_POR_EMPRESA','12_DEPENDENCIAS_MODULOS','13_MODELOS_E_SETORES_EMPRESA','15_EXECUCAO_E_EDICAO_DE_TAREFAS','17_HORARIOS_DA_EMPRESA','18_PROGRESSO_DAS_TAREFAS','19_CONFIGURACAO_RECOMPENSAS','20_MOMENTOS_DE_DESCANSO','21_NOTIFICACOES_PUSH','22_NOTIFICACOES_DETALHADAS','23_APROVACOES_E_MURAL','25_PONTUACAO_POR_JORNADA','26_LIVRE_PONTO_E_CARGOS','27_AGENDA_DE_ROTINAS','28_PRIVACIDADE_DE_ALERTAS','33_PERMISSOES_INDIVIDUAIS'])await db.exec(sql(n));
  await db.exec(mig('20261219154809_execucao_missoes_por_participante.sql'));
  await db.exec(mig('20261219212000_participacao_missoes_central.sql'));
  const m=mig('20261219225000_suiri_inteligente.sql');await db.exec(m);await db.exec(m);
  const membro=async(nome,cnpj)=>{
   const id=crypto.randomUUID();await db.query('insert into auth.users(id,email) values($1,$2)',[id,nome+'@example.com']);
   const r=(await como(db,id,'select suiri_vincular_empresa($1,$2,$3) as acesso',[cnpj,nome,'{"nome_fantasia":"QA"}'])).rows[0].acesso;
   return {id,empresa:r.empresa_id,instalacao:crypto.randomUUID(),sessao:crypto.randomUUID()};
  };
  const [admin,func,outro,superv]=[await membro('Admin','19131243000197'),await membro('Funcionario','19131243000197'),await membro('Externo','00000000000191'),await membro('Gestor','19131243000197')];
  await como(db,admin.id,"update perfis set suiri_permissoes_individuais='[\"tarefas\"]' where id=$1",[superv.id]);
  const reg=async p=>como(db,p.id,'select suiri_push_registrar_v1($1,$2,$3,$4)',[p.instalacao,p.sessao,'token_teste_'+p.id.replaceAll('-','')+'x'.repeat(32),['inteligente']]);
  await reg(admin);await reg(func);await reg(outro);await reg(superv);
  const tarefa=(await como(db,admin.id,"insert into tarefas(titulo,criado_por,destinado_a,prioridade,subitens,recorrente) values ('Urgente QA',$1,$2,'1','[]',false) returning id",[admin.id,func.id])).rows[0].id;
  await como(db,func.id,"update tarefas set status='em_andamento',hora_inicio=now(),assumido_por=$2 where id=$1",[tarefa,func.id]);
  // Dados fictícios: prazo vencido, sem alterar dados de um ambiente real.
  await db.exec("begin; set local suiri.interno='sim'; alter table tarefas disable trigger suiri_zz_pontuar_tarefa");
  await db.query("update tarefas set suiri_prazo_execucao=now()-interval '5 minutes',suiri_pontos_inicio=now()-interval '20 minutes',hora_inicio=now()-interval '20 minutes' where id=$1",[tarefa]);
  await db.exec("alter table tarefas enable trigger suiri_zz_pontuar_tarefa; commit");
  const conta=(await como(db,admin.id,"insert into contas_pagar(fornecedor_descricao,valor,data_vencimento,status,criado_por) values('Fornecedor QA',10,current_date-1,'pendente',$1) returning id",[admin.id])).rows[0].id;
  await como(db,admin.id,"insert into pedidos_compra(mensagem,categoria,status,criado_por) values('Reposição QA','outros','pendente',$1)",[admin.id]);
  await como(db,admin.id,"insert into livro_ponto(perfil_id,data_registro,status_turno,horario_entrada) values($1,current_date-2,'presente',now()-interval '48 hours')",[func.id]);
  await como(db,admin.id,"insert into livro_ponto(perfil_id,data_registro,status_turno,horario_entrada) values($1,current_date-1,'aguardando_aprovacao_diaria',now()-interval '24 hours')",[func.id]);
  // Cinco execuções sintéticas de 5 minutos para estabelecer uma mediana diária.
  const data=new Date(Date.now()-86400000);
  for(let i=0;i<5;i++){
   const fim=new Date(data.getTime()-i*3600000), ini=new Date(fim.getTime()-300000);
   await db.query('insert into suiri_historico_tarefas(empresa_id,tarefa_id,concluida_em,registro) values($1,$2,$3,$4)',[admin.empresa,String(tarefa),fim.toISOString(),JSON.stringify({id:tarefa,hora_inicio:ini.toISOString(),hora_fim:fim.toISOString(),suiri_pausa_total_ms:0})]);
  }
  const process=()=>db.query('select suiri_private.intel_processar($1)',[String(admin.empresa)]);
  await process();
  const listar=async(p,visao='empresa')=>(await como(db,p.id,'select suiri_inteligente_listar_v1($1) as r',[visao])).rows[0].r;
  const adm=await listar(admin);
  const crit=adm.alertas.find(x=>x.nivel==='critico'&&x.area==='missoes');
  assert.ok(crit);
  for(const area of ['missoes','ponto','desempenho','aprovacoes','compras','contas','sistema'])assert.ok(adm.alertas.some(x=>x.area===area),'Área ausente: '+area);
  assert.ok(adm.alertas.some(x=>x.area==='desempenho'&&x.evidencia.amostras===5));
  assert.equal((await listar(func)).alertas.length,0);
  assert.ok((await listar(func,'pessoal')).alertas.some(x=>x.nivel==='critico'));
  assert.ok(!(await listar(superv)).alertas.some(x=>x.area==='contas'));
  assert.equal((await listar(outro)).alertas.length,0);
  const decidir=(p,id,acao)=>como(db,p.id,'select suiri_inteligente_decidir_v1($1,$2)',[id,acao]);
  await assert.rejects(()=>decidir(outro,crit.id,'dispensar'),{code:'42501'});
  await assert.rejects(()=>decidir(func,crit.id,'dispensar'),{code:'42501'});
  await assert.rejects(()=>como(db,func.id,'select * from suiri_private.intel_alertas'),{code:'42501'});
  await decidir(admin,crit.id,'adiar');
  assert.equal((await listar(admin)).alertas.find(x=>x.id===crit.id).acao,'adiar');
  assert.equal((await listar(superv)).alertas.find(x=>x.id===crit.id).acao,null);
  await decidir(admin,crit.id,'dispensar');await decidir(admin,crit.id,'reativar');
  assert.equal((await listar(admin)).alertas.find(x=>x.id===crit.id).acao,'reativar');
  const hist=(await como(db,admin.id,'select suiri_inteligente_historico_v1() as r')).rows[0].r;
  assert.ok(hist.length>=3);
  const pushCount=async()=>Number((await db.query("select count(*) qtd from suiri_private.push_eventos where categoria='inteligente'")).rows[0].qtd);
  const primeira=await pushCount();assert.ok(primeira>0);
  await process();assert.equal(await pushCount(),primeira);
  const entregas=(await db.query("select a.perfil_id from suiri_private.push_entregas d join suiri_private.push_eventos e on e.id=d.evento join suiri_private.push_aparelhos a on a.instalacao=d.instalacao where e.categoria='inteligente'")).rows;
  assert.ok(entregas.some(x=>x.perfil_id===admin.id));assert.ok(entregas.some(x=>x.perfil_id===func.id));assert.ok(!entregas.some(x=>x.perfil_id===outro.id));
  // Não executou nenhuma mutação operacional por conta da recomendação.
  assert.equal((await db.query('select status from contas_pagar where id=$1',[conta])).rows[0].status,'pendente');
  assert.equal((await db.query('select status from tarefas where id=$1',[tarefa])).rows[0].status,'em_andamento');
  await como(db,func.id,'select suiri_acao_tarefa_v1($1,$2,$3)',[tarefa,'pausar',null]);await process();
  assert.ok(!(await listar(admin)).alertas.some(x=>x.id===crit.id));
  await como(db,admin.id,"select suiri_configurar_modulo_v1('inteligente',false)");
  assert.equal((await listar(admin)).habilitado,false);assert.equal((await listar(admin)).alertas.length,0);
  console.log('Inteligente '+tipo+': isolamento, permissões, aprendizado, deduplicação, push, decisão e pausa passaram.');
 } finally{await db.close();}
}
