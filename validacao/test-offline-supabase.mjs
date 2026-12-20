import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomBytes, randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';

// Nunca executar contra um projeto externo: este teste instala um esquema fictício.
const {API_URL, DB_URL, ANON_KEY, SERVICE_ROLE_KEY} = JSON.parse(readFileSync(0,'utf8'));
for (const url of [API_URL,DB_URL]) assert.equal(new URL(url).hostname,'127.0.0.1');
assert.ok(ANON_KEY && SERVICE_ROLE_KEY);
const ler = file => readFileSync(new URL(file,import.meta.url),'utf8');
const sql = (input, capture=false) => execFileSync('psql',[DB_URL,'-X','-q','-A','-t','-v','ON_ERROR_STOP=1'],{
  input, encoding:'utf8', stdio:['pipe',capture?'pipe':'inherit','inherit']
});
assert.equal(sql("select to_regclass('public.empresas') is null;",true).trim(),'t','Exige Supabase local vazio e descartável.');
const fixture=ler('./schema-fixture.sql');
sql(fixture.slice(fixture.indexOf('create table public.empresas')));
sql(`alter table public.perfis
 alter column permissoes_socio drop default, alter column permissoes_gerente drop default,
 alter column permissoes_socio type jsonb using to_jsonb(permissoes_socio),
 alter column permissoes_gerente type jsonb using to_jsonb(permissoes_gerente),
 alter column permissoes_socio set default '[]'::jsonb, alter column permissoes_gerente set default '[]'::jsonb;`);
const migrar = nomes => {for (const nome of nomes) sql(ler('../banco/'+nome+'.sql'));};
migrar(['01_ATUALIZACAO','06_PONTUACAO_TAREFAS','07_REINICIO_PROGRAMADO',
  '02_CONSUMO_APROVACOES','15_EXECUCAO_E_EDICAO_DE_TAREFAS','09_CONFIGURACAO_MODULOS',
  '10_RANKING_POR_EMPRESA','11_VINCULOS_E_ACESSO_POR_EMPRESA','12_DEPENDENCIAS_MODULOS',
  '17_HORARIOS_DA_EMPRESA','18_PROGRESSO_DAS_TAREFAS','19_CONFIGURACAO_RECOMPENSAS',
  '20_MOMENTOS_DE_DESCANSO','25_PONTUACAO_POR_JORNADA','26_LIVRE_PONTO_E_CARGOS',
  '27_AGENDA_DE_ROTINAS']);
for (const nome of ['20261219154809_execucao_missoes_por_participante','20261219212000_participacao_missoes_central'])
  sql(ler('../supabase/migrations/'+nome+'.sql'));
migrar(['03_LOCALIZACAO_EMPRESA','34_TAXAS_XP_E_HISTORICO','37_FECHAMENTO_DE_PAGAMENTO',
  '21_NOTIFICACOES_PUSH','22_NOTIFICACOES_DETALHADAS','28_PRIVACIDADE_DE_ALERTAS']);
const offline=['39_EVENTOS_OFFLINE','40_RECONCILIACAO_OFFLINE','41_CONCILIACAO_MISSOES_OFFLINE','42_GPS_OFFLINE','43_MISSOES_COLETIVAS_OFFLINE'];
// Executar as cinco etapas em uma transação única, como no plano de implantação.
const loteSQL=offline.map(nome=>{
  const trecho=ler('../banco/'+nome+'.sql');
  assert.equal((trecho.match(/^begin;$/gmi)||[]).length,1);
  assert.equal((trecho.match(/^commit;$/gmi)||[]).length,1);
  return trecho.replace(/^begin;$/mi,'').replace(/^commit;$/mi,'');
}).join('\n');
sql('begin;\n'+loteSQL+'\ncommit;');
sql('begin;\n'+loteSQL+'\ncommit;'); // reinstalação integral antes dos eventos
sql("notify pgrst, 'reload schema'");
console.log('Instalação atômica e repetição SQL 39–43 PASS');
const chamar = async (path,token,body,key=ANON_KEY,extra={})=>{
 const r=await fetch(API_URL+path,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json',...extra},body:JSON.stringify(body)});
 const texto=await r.text();
 return {ok:r.ok,status:r.status,data:texto.trim()?JSON.parse(texto):null};
};
const rpc = async (nome,token,body={})=>{
 let r=await chamar('/rest/v1/rpc/'+nome,token,body);
 for(let i=0;i<20&&['PGRST202','PGRST204','PGRST205'].includes(r.data?.code);i++){
   await sleep(500);r=await chamar('/rest/v1/rpc/'+nome,token,body);
 }
 return r;
};
const ok = (r,msg) => {assert.ok(r.ok,msg+': HTTP '+r.status+' '+JSON.stringify(r.data));return r.data;};
const criar = async (nome,cnpj) => {
 const email=nome+'@offline.example.test',password=randomBytes(20).toString('hex');
 const u=ok(await chamar('/auth/v1/admin/users',SERVICE_ROLE_KEY,{email,password,email_confirm:true},SERVICE_ROLE_KEY),'Criar conta fictícia');
 const login=ok(await chamar('/auth/v1/token?grant_type=password',ANON_KEY,{email,password}),'Autenticar');
 const token=login.access_token;assert.ok(token&&u.id);
 ok(await rpc('suiri_vincular_empresa',token,{p_cnpj:cnpj,p_nome:nome,p_empresa:{nome_fantasia:'Empresa de teste offline'}}),'Vínculo');
 const a=ok(await rpc('suiri_acesso_empresa_v1',token),'Acesso');
 return {id:u.id,token,empresa:String(a.empresa_id),admin:a.is_admin};
};
const admin=await criar('admin-a','19131243000197');
const membro=await criar('membro-a','19131243000197');
const apoio=await criar('apoio-a','19131243000197');
const externo=await criar('admin-b','00000000000191');
assert.equal(admin.admin,true);assert.equal(membro.admin,false);
assert.equal(admin.empresa,membro.empresa);assert.notEqual(admin.empresa,externo.empresa);
const emp=admin.empresa;
const dia=sql("select ((now() at time zone 'America/Sao_Paulo')::date-1)::text;",true).trim();
const base=Date.parse(dia+'T06:00:00-03:00'), iso=min=>new Date(base+min*60000).toISOString();
sql(`update suiri_private.vigencia_pontos_jornada set desde='${iso(-4320)}',taxa_atual_desde='${iso(-4320)}';`);
const event=(lote,ordem,tipo,min,extra={})=>({id:randomUUID(),lote,ordem,tipo,tarefa:'',item:'',execucao:'',descricao:'Teste',estado_base:'sem_registro',
 ocorrido_ms:base+min*60000,captura_ms:base-60000,decorrido_ms:(min+1)*60000,boot_igual:true,...extra});
const enviar=(u,e,empresa=emp)=>rpc('suiri_receber_evento_offline_v1',u.token,{p_empresa:empresa,p_evento:e});
const listar=(u,equipe=false)=>rpc('suiri_listar_eventos_offline_v1',u.token,{p_equipe:equipe,p_pendentes:false});
const ponto=async u=>{
 const lote=randomUUID(),a=event(lote,1,'ponto_entrada',0),b=event(lote,2,'ponto_saida',480);
 const rb=ok(await enviar(u,b),'Enviar saída primeiro');
 assert.deepEqual(ok(await enviar(u,b),'Reenvio idempotente'),rb);
 assert.ok(!(await enviar(u,{...b,descricao:'Alterado'})).ok);
 ok(await enviar(u,a),'Enviar entrada');
 assert.ok(!(await enviar(externo,a)).ok);
 assert.ok(!(await rpc('suiri_receber_evento_offline_v1',ANON_KEY,{p_empresa:emp,p_evento:a})).ok);
 const p={p_empresa:emp,p_perfil:u.id,p_dia:dia};
 const v=ok(await rpc('suiri_previa_jornada_offline_v1',admin.token,p),'Prévia de jornada');
 assert.equal(v.elegivel,true,JSON.stringify(v.problemas));
 const args={...p,p_previa:v.previa,p_motivo:'Verificação independente da jornada de teste'};
 assert.ok(!(await rpc('suiri_conciliar_jornada_offline_v1',u.token,args)).ok);
 ok(await rpc('suiri_conciliar_jornada_offline_v1',admin.token,args),'Conciliar jornada');
 ok(await rpc('suiri_conciliar_jornada_offline_v1',admin.token,args),'Repetir recibo de jornada');
};
await ponto(membro);await ponto(apoio);
assert.ok(!(await listar(membro,true)).ok);
assert.equal(ok(await listar(externo,true),'Isolamento de empresa').length,0);
assert.equal(ok(await listar(membro),'Evidências próprias').length,2);
assert.equal(ok(await listar(admin,true),'Evidências de equipe').length,4);
assert.equal(sql("select count(*) from public.livro_ponto;",true).trim(),'2');
console.log('Auth, jornada, isolamento e recibos PASS');
const tarefa=randomUUID();
const subitens=[{id:'a',texto:'Item A',concluido:false},{id:'b',texto:'Item B',concluido:false}];
ok(await chamar('/rest/v1/tarefas',admin.token,{id:tarefa,empresa_id:emp,titulo:'Missão coletiva fictícia',status:'pendente',
 criado_por:admin.id,subitens,criado_em:iso(-2880),recorrente:false},ANON_KEY,{Prefer:'return=minimal'}),'Criar tarefa');
const referencia=async u=>ok(await rpc('suiri_referencias_missoes_offline_v2',u.token,{p_empresa:emp,p_tarefas:[tarefa]}),'Referência V2')[tarefa];
const a=await referencia(membro), b=await referencia(apoio);
assert.equal(a.fluxo,2);assert.equal(a.hash,b.hash);
assert.ok(!(await rpc('suiri_referencias_missoes_offline_v2',externo.token,{p_empresa:emp,p_tarefas:[tarefa]})).ok);
const l1=randomUUID(),l2=randomUUID(),m=(l,o,t,min,r,item='')=>event(l,o,t,min,{tarefa,estado_base:'pendente',ref_missao:r.hash,item});
for(const [u,e] of [
 [membro,m(l1,3,'missao_fim',100,a)],[apoio,m(l2,2,'subtarefa_concluir',40,b,'b')],
 [membro,m(l1,2,'subtarefa_concluir',20,a,'a')],[membro,m(l1,1,'missao_inicio',10,a)],
 [apoio,m(l2,1,'missao_apoio_inicio',30,b)]
]) ok(await enviar(u,e),'Receber missão');
const p={p_empresa:emp,p_dia:dia,p_tarefa:tarefa};
let v=ok(await rpc('suiri_previa_coletiva_offline_v1',admin.token,p),'Prévia incompleta');
assert.ok(v.problemas.includes('apoio_sem_confirmacao'));
ok(await enviar(apoio,m(l2,3,'missao_apoio_fim',101,b)),'Confirmar apoio');
v=ok(await rpc('suiri_previa_coletiva_offline_v1',admin.token,p),'Prévia coletiva');
assert.equal(v.elegivel,true,JSON.stringify(v.problemas));
assert.deepEqual(v.participantes.map(x=>x.segundos).sort((x,y)=>x-y),[4200,5400]);
assert.ok(!(await rpc('suiri_previa_coletiva_offline_v1',membro.token,p)).ok);
assert.ok(!(await rpc('suiri_previa_coletiva_offline_v1',externo.token,p)).ok);
const args={...p,p_previa:v.previa,p_motivo:'Verificação independente das evidências de teste'};
const r=ok(await rpc('suiri_conciliar_coletiva_offline_v1',admin.token,args),'Conciliar missão');
assert.equal(r.conciliada,true);
assert.equal(ok(await rpc('suiri_conciliar_coletiva_offline_v1',admin.token,args),'Repetição da missão').repetida,true);
assert.equal(sql(`select status from public.tarefas where id='${tarefa}';`,true).trim(),'concluida');
assert.equal(sql(`select count(*) from public.suiri_historico_tarefas where tarefa_id='${tarefa}';`,true).trim(),'1');
// O cálculo privado usa auth.uid() e o vínculo. A consulta de inspeção via psql
// deve reproduzir o contexto de uma conta fictícia já autenticada na Data API.
const xp=u=>sql(`begin;
 set local "request.jwt.claim.sub" = '${admin.id}';
 set local "request.jwt.claims" = '${JSON.stringify({sub:admin.id,role:'authenticated'})}';
 select total from suiri_private.total_pontos_jornada('${iso(0)}','${iso(480)}','${u.id}');
 rollback;`,true).trim();
assert.equal(sql(`select string_agg(segundos::text,',' order by segundos) from
 (select extract(epoch from fim-inicio)::int as segundos from suiri_private.atividade_pontos where execucao='${r.execucao}') s;`,true).trim(),'4200,5400');
assert.equal(xp(membro),'49800');
assert.equal(xp(apoio),'49400');
assert.equal(sql("select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='suiri_private' and c.relname in ('eventos_offline','conciliacoes_offline','conciliacoes_missoes_offline','conciliacoes_coletivas_offline','replay_missao_ctx') and c.relrowsecurity and not has_table_privilege('anon',c.oid,'select') and not has_table_privilege('authenticated',c.oid,'select');",true).trim(),'5');
console.log('Supabase isolado: SQL 39–43 juntos, Auth/PostgREST, jornada, missão coletiva, XP, recibos, isolamento e RLS PASS');
