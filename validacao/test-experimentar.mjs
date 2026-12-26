// Nunca usa um projeto remoto. Cada execução começa com uma cópia descartável.
import {PGlite} from '@electric-sql/pglite';
import fs from 'node:fs';import assert from 'node:assert/strict';
const db=await PGlite.create({loadDataDir:new Blob([fs.readFileSync(process.argv[2]+'/cafe.tgz')])});
const q=async (s,args=[])=>(await db.query(s,args)).rows;
const sql=fs.readFileSync('android/play/revisao/restaurar.sql','utf8');
const [a,b,c]=JSON.parse(fs.readFileSync(process.argv[2]+'/pessoas.json')).map(x=>x.id);
try{
await db.exec(fs.readFileSync('supabase/migrations/20261225230000_push_tarefa_nova.sql','utf8'));
await assert.rejects(db.exec(sql),/não exclusivo/);await db.exec('rollback');
await q('delete from suiri_private.vinculos_empresa where usuario_id=$1',[c]);
await q('delete from public.perfis where id=$1',[c]);await q('delete from auth.users where id=$1',[c]);
for(let [id,n] of [[a,'gestao'],[b,'equipe']]) await q("update auth.users set email=$1 where id=$2",[n+'-1234567890abcdef@revisao.example.com',id]);
await db.exec(sql);await db.exec(sql);
await db.exec('alter table auth.users add column if not exists is_anonymous boolean default false');
const demo=fs.readFileSync('android/play/revisao/testadores.sql','utf8');
await db.exec(demo);await db.exec(demo);
const novo=async()=>{
 const id=crypto.randomUUID();
 await q('insert into auth.users(id,is_anonymous) values($1,true)',[id]);return id;
};
async function rpc(id,acao,chave=null){
 await q("select set_config('request.jwt.claim.sub',$1,false)",[id]);
 await db.exec('set role authenticated');
 try{return (await q('select public.suiri_experimentar_v1($1,$2) d',[acao,chave]))[0].d;}finally{await db.exec('reset role');}
}
const g=await novo(),m=await novo(),v=await novo(),outro=await novo();
const resp=await rpc(g,'criar');
assert.equal(resp.papel,'gestao');
assert.equal((await rpc(g,'criar')).empresa,resp.empresa);
const par=await rpc(g,'parear');
assert.equal((await rpc(m,'aceitar',par.codigo)).papel,'equipe');
const convite=await rpc(g,'convidar');
assert.equal((await rpc(v,'aceitar',convite.codigo)).papel,'convidado');
assert.equal((await rpc(outro,'aceitar',convite.codigo)).erro,'convite');
assert.notEqual((await rpc(outro,'criar')).empresa,resp.empresa);
await assert.rejects(rpc(v,'convidar'),/gestor/);
await assert.rejects(rpc(a,'criar'),/Sessão/);
const rejeitado=await novo();
const cancelado=await rpc(g,'convidar');
await rpc(g,'revogar');
assert.equal((await rpc(rejeitado,'aceitar',cancelado.codigo)).erro,'convite');
const vencido=await rpc(g,'convidar');
await q("update suiri_private.testes_play set validade=now()-interval '1 second' where empresa=$1",[resp.empresa]);
assert.equal((await rpc(rejeitado,'aceitar',vencido.codigo)).erro,'convite');
for(let i=0;i<6;i++)assert.equal((await rpc(rejeitado,'aceitar','0000000000000000')).erro,'convite');
assert.equal((await rpc(rejeitado,'aceitar','0000000000000000')).erro,'limite');
await assert.rejects(q("insert into auth.users(id,is_anonymous,raw_user_meta_data) values($1,true,$2)",[crypto.randomUUID(),'{"suiri_cnpj":"indevido"}']),/indisponível/);
await q("select set_config('request.jwt.claim.sub',$1,false)",[g]);
await db.exec('set role authenticated');
await assert.rejects(q("select suiri_vincular_empresa('qualquer','Pessoa','{}')"),/permission denied/);
await assert.rejects(q('select * from suiri_private.testes_play'),/permission denied/);
assert.equal((await q('select count(*) n from public.empresas'))[0].n,1);
await q("insert into tarefas(titulo,criado_por,prioridade,categoria,subitens,aguardando_aprovacao) values('Histórico do teste',$1,'1','abertura','[]',false)",[g]);
await db.exec('reset role');
await q("select set_config('request.jwt.claim.sub',$1,false)",[v]);
await db.exec('set role authenticated');
assert.equal((await q("select count(*) n from tarefas where titulo='Histórico do teste'"))[0].n,1);
await db.exec('reset role');
await q("select set_config('request.jwt.claim.sub',$1,false)",[outro]);
await db.exec('set role authenticated');
assert.equal((await q("select count(*) n from tarefas where titulo='Histórico do teste'"))[0].n,0);
await db.exec("reset role; select set_config('request.jwt.claim.sub','',false);update suiri_private.revisao_play set ultima=now()-interval '24 hours';select suiri_private.restaurar_revisao_play()");
assert.equal((await q('select ciclo from suiri_private.revisao_play'))[0].ciclo,2);
assert.equal((await q('select count(*) n from public.tarefas where empresa_id=$1',[resp.empresa]))[0].n,4);
console.log('Demonstração online OK');
}finally{await db.close()}
