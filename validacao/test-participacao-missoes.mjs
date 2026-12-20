import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {como, criarBanco} from './test-db.mjs';
const sql = nome => readFileSync('banco/'+nome+'.sql','utf8');
const migracao = readFileSync('supabase/migrations/20261219212000_participacao_missoes_central.sql','utf8');
for (const tipo of ['uuid','bigint']) {
 const db=await criarBanco(tipo);
 try {
  if(tipo==='uuid') await db.exec("alter table tarefas alter column ajudantes drop default, alter column ajudantes type jsonb using to_jsonb(ajudantes), alter column ajudantes set default '[]'::jsonb");
  await db.exec(sql('06_PONTUACAO_TAREFAS'));
  await db.exec("create schema cron; create function cron.schedule(text,text,text) returns integer language sql as 'select 1';");
  await db.exec(sql('07_REINICIO_PROGRAMADO').replace('create extension if not exists pg_cron;', ''));
  await db.exec(sql('15_EXECUCAO_E_EDICAO_DE_TAREFAS'));
  for(const nome of ['09_CONFIGURACAO_MODULOS','10_RANKING_POR_EMPRESA','11_VINCULOS_E_ACESSO_POR_EMPRESA','12_DEPENDENCIAS_MODULOS','17_HORARIOS_DA_EMPRESA','18_PROGRESSO_DAS_TAREFAS','19_CONFIGURACAO_RECOMPENSAS','20_MOMENTOS_DE_DESCANSO','25_PONTUACAO_POR_JORNADA']) await db.exec(sql(nome));
  await db.exec(sql('26_LIVRE_PONTO_E_CARGOS'));
  await db.exec(sql('27_AGENDA_DE_ROTINAS'));
  await db.exec(readFileSync('supabase/migrations/20261219154809_execucao_missoes_por_participante.sql','utf8'));
  await db.exec(migracao); await db.exec(migracao);
  const [admin,func,externo]=Array.from({length:3},()=>crypto.randomUUID());
  for (const [i,id] of [admin,func,externo].entries()){
   await db.query('insert into auth.users(id) values ($1)',[id]);
   await como(db,id,'select suiri_vincular_empresa($1,$2,$3)',[id===externo?'00000000000191':'19131243000197','Teste '+i,'{"nome_fantasia":"Empresa QA"}']);
  }
  const op=(ator,id,valor)=>como(db,ator,'update perfis set suiri_participa_missoes=$2 where id=$1 returning suiri_participa_missoes',[id,valor]);
  await assert.rejects(()=>op(func,func,false));
  assert.equal((await op(admin,externo,false)).rows.length,0);
  const criar=async(dest=null)=>(await como(db,admin,"insert into tarefas(titulo,criado_por,recorrente,subitens,destinado_a) values('Teste',$1,false,'[]',$2) returning id",[admin,dest])).rows[0].id;
  const t=await criar();
  const iniciar=(id,ator)=>como(db,ator,"update tarefas set status='em_andamento',hora_inicio=now(),assumido_por=$2 where id=$1",[id,ator]);
  await iniciar(t,admin);
  await assert.rejects(()=>op(admin,admin,false),{code:'23514'});
  await como(db,admin,"update tarefas set status='concluida',hora_fim=now() where id=$1",[t]);
  const anterior=(await db.query('select status,assumido_por,hora_fim from tarefas where id=$1',[t])).rows[0];
  await op(admin,admin,false);
  assert.deepEqual((await db.query('select status,assumido_por,hora_fim from tarefas where id=$1',[t])).rows[0],anterior);
  const p=(await db.query('select is_admin,suiri_livre_ponto,suiri_participa_missoes from perfis where id=$1',[admin])).rows[0];
  assert.equal(p.is_admin,true);assert.equal(p.suiri_participa_missoes,false);assert.equal(p.suiri_livre_ponto,true);
  const outra=await criar();
  await assert.rejects(()=>iniciar(outra,admin),{code:'42501'});
  await assert.rejects(()=>criar(admin),{code:'42501'});
  await assert.rejects(()=>criar(externo));
  const rank=(await como(db,admin,'select public.suiri_campeoes_mes() ranking')).rows[0].ranking;
  assert.equal(rank.participantes.some(p=>p.voce),false);
  await iniciar(outra,func);
  const execucao=(await db.query('select suiri_execucao_pontos from tarefas where id=$1',[outra])).rows[0].suiri_execucao_pontos;
  await assert.rejects(()=>como(db,admin,'select suiri_unir_tarefa_v1($1,$2,$3)',[outra,execucao,func]),{code:'42501'});
  await assert.rejects(()=>op(admin,func,false),{code:'23514'});
  const eq=(await como(db,admin,'select suiri_equipe_basica() as equipe')).rows[0].equipe;
  assert.equal(eq.find(e=>e.id===admin).suiri_participa_missoes,false);
  await op(admin,admin,true);
  await como(db,admin,'select suiri_unir_tarefa_v1($1,$2,$3)',[outra,execucao,func]);
  await assert.rejects(()=>op(admin,admin,false),{code:'23514'});
  console.log('Participação ('+tipo+'): permissões, isolamento, início, união, designação, desativação e preservação passaram.');
 } finally {await db.close();}
}
