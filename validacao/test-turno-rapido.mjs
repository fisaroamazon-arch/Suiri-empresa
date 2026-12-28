import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import {como} from './test-db.mjs';
const db=await PGlite.create({loadDataDir:new Blob([fs.readFileSync(process.argv[2]+'/cafe.tgz')])});
const sql=async(q,p=[])=>(await db.query(q,p)).rows;
try {
 await db.exec(`
 create table if not exists auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz);
 create or replace function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('request.jwt.claims',true),'')::jsonb$$;
 `);
 await db.exec(fs.readFileSync('supabase/migrations/20261228001000_quiosque_turno.sql','utf8'));
 const [a,b]=await sql('select id,empresa_id from public.perfis where not is_admin and not is_socio and suiri_livre_ponto is not false limit 2');
 const [adm]=await sql('select id,empresa_id from public.perfis where is_admin limit 1');
 assert(a && adm);
 const origem=b || adm, empresa=a.empresa_id;
 assert.equal(origem.empresa_id,empresa);
 const sessoes=new Map();
 for(const u of new Set([a,origem,adm])){
    const sid=crypto.randomUUID();
    sessoes.set(u.id,sid);
    await sql('insert into auth.sessions(id,user_id) values($1,$2)',[sid,u.id]);
 }
 await sql("select set_config('request.jwt.claim.sub',$1,false)",[a.id]);
 await sql("delete from livro_ponto where perfil_id=$1",[a.id]);
 const [ponto]=await sql("insert into livro_ponto(perfil_id,empresa_id,horario_entrada,data_registro,status_turno) values($1,$2,now()-interval '1 hour',current_date,'presente') returning id",[a.id,empresa]);
 const rpc=async (u,acao,ticket=null,method='password',emp=empresa,turno=ponto.id,dest=a.id)=>{
   await sql("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({session_id:sessoes.get(u.id),amr:[{method}]})]);
   return (await como(db,u.id,'select public.suiri_troca_turno_v1($1,$2,$3,$4,$5,$6) v',[acao,dest,emp,turno,ticket,'z'.repeat(50)])).rows[0].v;
 };
 assert.equal(await rpc(a,'guardar',null,'oauth'),null);
 assert.equal(await rpc(origem,'guardar'),null);
 const t=(await rpc(a,'guardar')).bilhete;
 assert.equal(await rpc(origem,'consultar',crypto.randomUUID()),null);
 assert.equal(await rpc(origem,'usar',t,'password',crypto.randomUUID()),null);
 assert.equal(await rpc(origem,'usar',t,'password',empresa,crypto.randomUUID()),null);
 assert.equal((await rpc(origem,'consultar',t)).ativo,true);
 assert.equal((await rpc(origem,'usar',t)).pacote,'z'.repeat(50));
 assert.equal(await rpc(origem,'usar',t),null);
 assert.equal((await rpc(a,'confirmar')).ativo,true);
 const t2=(await rpc(a,'guardar')).bilhete;
 await sql('update suiri_private.vinculos_empresa set ativo=false where usuario_id=$1',[a.id]);
 assert.equal(await rpc(origem,'usar',t2),null);
 await sql('update suiri_private.vinculos_empresa set ativo=true where usuario_id=$1',[a.id]);
 await sql('update auth.sessions set not_after=now() where user_id=$1',[a.id]);
 assert.equal(await rpc(origem,'usar',t2),null);
 await sql('update auth.sessions set not_after=null where user_id=$1',[a.id]);
 const t3=(await rpc(a,'guardar')).bilhete;
 assert.equal(await rpc(origem,'usar',t2),null);
 await sql("select set_config('request.jwt.claim.sub',$1,false)",[a.id]);
 await sql('update livro_ponto set horario_saida=now() where id=$1',[ponto.id]);
 assert.equal(await rpc(origem,'usar',t3),null);
 assert.equal(await rpc(a,'confirmar'),null);
 assert.equal(await rpc(a,'guardar'),null);
 assert.equal((await sql('select * from suiri_private.trocas_turno')).length,0);
 await assert.rejects(como(db,a.id,'select * from suiri_private.trocas_turno'));
 console.log('OK · senha, empresa e ponto, uso único, vínculo revogado, sessão expirada, encerramento remoto e isolamento');
} catch(e){console.error(e.message,e.detail,e.where,e.stack.slice(0,430));process.exitCode=1}
finally {await db.close()}
