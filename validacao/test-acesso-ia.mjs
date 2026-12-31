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
  await db.exec(sql('ACESSO_IA_EMPRESA'));
  const get=async p=>(await como(db,p.id,'select suiri_ia_acesso_v1() as r')).rows[0].r;
  const manage=async(p,who=null,areas=null,revision=null,empresa=p.empresa)=>
   (await como(db,p.id,'select suiri_ia_gerir_v1($1,$2,$3::text[],$4) as r',[String(empresa),who?.id??null,areas,revision])).rows[0].r;
  const deny=fn=>assert.rejects(fn,e=>e.code==='42501');
  assert((await get(admin)).areas.includes('cash'));
  assert.deepEqual((await get(superv)).areas,[]);
  await deny(manage(func));await deny(manage(superv,superv,['chat']));
  await deny(manage(outro,func,['chat'],null,admin.empresa));
  await deny(manage(admin,outro,['chat']));await deny(manage(admin,admin,[]));
  await deny(como(db,func.id,'select * from suiri_private.ia_acessos'));
  await assert.rejects(manage(admin,func,['invalid']),e=>e.code==='22023');
  const list=await manage(admin,superv,['chat','tasks','cash','photo']);
  assert(!list.some(x=>[admin.id,outro.id].includes(x.id)));
  const v=list.find(x=>x.id===superv.id).revisao;assert(v);
  const r=await get(superv);
  assert.deepEqual(r.areas.sort(),['chat','photo','tasks']);
  await assert.rejects(manage(admin,superv,[]),e=>e.code==='40001');
  await manage(admin,superv,[],v);assert.deepEqual((await get(superv)).areas,[]);
  await manage(admin,func,['chat']);assert.deepEqual((await get(func)).areas,['chat']);
  await db.query("update suiri_private.vinculos_empresa set ativo=false where usuario_id=$1",[func.id]);
  await deny(get(func));
  await db.query("update suiri_private.vinculos_empresa set ativo=true where usuario_id=$1",[func.id]);
  assert.deepEqual((await get(func)).areas,[]);
  console.log('SUIRI-ACL',tipo,'OK isolamento, revogação, concorrência e permissões');
 }finally{await db.close()}
}
