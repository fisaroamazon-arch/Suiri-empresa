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

  const socio=await membro('Socio','19131243000197');
  await como(db,admin.id,'update perfis set is_gerente=true, suiri_permissoes_individuais=null where id=$1',[superv.id]);
  await como(db,admin.id,'update perfis set is_socio=true where id=$1',[socio.id]);
  await db.exec(sql('REINICIO_GESTAO_MISSOES'));
  const id=(await como(db,admin.id,"insert into tarefas(titulo,criado_por,destinado_a,prioridade,subitens,recorrente) values ('Conferir QA',$1,$2,'1','[]',false) returning id",[admin.id,func.id])).rows[0].id;
  const iniciar=()=>como(db,func.id,"update tarefas set status='em_andamento',hora_inicio=now(),assumido_por=$2 where id=$1",[id,func.id]);
  const reiniciar=async (p,estado,expirada=false)=>{
   const q="select public.suiri_reiniciar_missao_gestao_v1($1,id,$3,"+(expirada?"gen_random_uuid()":"suiri_execucao_pontos")+",hora_inicio,hora_fim) as ok from tarefas where id=$2";
   return (await como(db,p.id,q,[String(admin.empresa),id,estado])).rows[0]?.ok;
  };
  await iniciar();
  await assert.rejects(reiniciar(func,'em_andamento'),e=>e.code==='42501');
  await assert.rejects(como(db,outro.id,"select public.suiri_reiniciar_missao_gestao_v1($1,$2,'em_andamento',null,null,null)",[String(admin.empresa),id]),e=>e.code==='42501');
  assert.equal(await reiniciar(admin,'em_andamento',true),false);
  assert.equal(await reiniciar(admin,'em_andamento'),true);
  assert.equal(await reiniciar(admin,'em_andamento'),false);
  await iniciar();
  assert.equal(await reiniciar(superv,'em_andamento'),true);
  await iniciar();
  await como(db,func.id,"update tarefas set status='concluida',hora_fim=now() where id=$1",[id]);
  assert.equal(await reiniciar(socio,'concluida'),true);
  const t=(await db.query("select status,assumido_por,destinado_a,hora_inicio,hora_fim,suiri_execucao_pontos from tarefas where id=$1",[id])).rows[0];
  assert.equal(t.status,'pendente');assert.equal(t.destinado_a,func.id);
  for(const k of ['assumido_por','hora_inicio','hora_fim','suiri_execucao_pontos'])assert.equal(t[k],null);
  assert.equal((await db.query("select * from suiri_private.reinicios_gestao")).rows.length,3);
  assert.equal((await db.query("select * from suiri_historico_tarefas where tarefa_id=$1",[id])).rows.length,1);
  console.log('SUIRI-RESET',tipo,'3 cargos, execução antiga, funcionário, isolamento e histórico OK');
 } finally{await db.close();}
}
