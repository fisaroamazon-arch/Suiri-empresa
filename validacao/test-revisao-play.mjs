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
assert.equal((await q('select ciclo from suiri_private.revisao_play'))[0].ciclo,1);
await db.exec("update suiri_private.revisao_play set ultima=now()-interval '24 hours'; select suiri_private.restaurar_revisao_play()");
assert.equal((await q('select ciclo from suiri_private.revisao_play'))[0].ciclo,2);
assert.deepEqual((await q('select id from auth.users')).map(x=>x.id).sort(),[a,b].sort());
assert.equal((await q('select count(*) n from public.tarefas'))[0].n,3);
assert.equal((await q('select count(*) n from public.vales'))[0].n,1);
await db.exec('set role authenticated');
await assert.rejects(db.exec('select suiri_private.restaurar_revisao_play()'),/permission denied/);
console.log('Reset e isolamento OK');
}finally{await db.close()}
