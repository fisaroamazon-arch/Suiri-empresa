// Banco descartável da demonstração. Nenhuma chamada a serviços externos.
import {readFileSync} from 'node:fs';
import {documentosTeste} from './dados-ficticios.mjs';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
const db=await PGlite.create({loadDataDir:new Blob([readFileSync(process.argv[2]+'/cafe.tgz')])});
const [admin,b,c]=JSON.parse(readFileSync(process.argv[2]+'/pessoas.json')).map(p=>p.id);
const q=async (sql,args=[])=>(await db.query(sql,args)).rows;
const run=async (uid,s,params=[])=>{
    await q("select set_config('request.jwt.claim.sub',$1,false)",[uid]);
    await db.exec('set role authenticated');
    try{return await q(s,params);}finally{await db.exec('reset role');}
};
const nova=async (destino=null,setor='todos')=>(await run(admin,`insert into public.tarefas
    (titulo,criado_por,prioridade,categoria,subitens,aguardando_aprovacao,destinado_a,setor_destinado)
    values ('Missão fictícia',$1,'1','abertura','[]',false,$2,$3) returning id`,[admin,destino,setor]))[0].id;
const fila=async (id,esperado)=>{
    const rows=await q(`select a.perfil_id as perfil from suiri_private.push_eventos e
        join suiri_private.push_entregas d on d.evento=e.id
        join suiri_private.push_aparelhos a on a.instalacao=d.instalacao
        where e.categoria='tarefaNova' and e.referencia=$1`,[id]);
    assert.deepEqual(rows.map(l=>l.perfil).sort(),[...esperado].sort());
};
try{
    const sql=readFileSync('supabase/migrations/20261225230000_push_tarefa_nova.sql','utf8');
    await db.exec(sql);await db.exec(sql);
    const outro=randomUUID();
    await q("insert into auth.users(id,email) values($1,'outro@example.invalid')",[outro]);
    await run(outro,"select suiri_vincular_empresa($1,'Outra equipe',$2)",[documentosTeste.outraEmpresa,JSON.stringify({nome_fantasia:'Outra equipe'})]);
    const registrar=(uid,t)=>run(uid,'select public.suiri_push_registrar_v1($1,$2,$3,$4)',[randomUUID(),randomUUID(),randomUUID(),t]);
    for(const uid of [admin,b,c,outro]) await registrar(uid,['tarefaNova','tarefaInicio','mural']);
    await registrar(c,['mural']);
    await assert.rejects(registrar(b,['inexistente']),/inválida/);
    const geral=await nova();await fila(geral,[b,c]);
    const direta=await nova(b,'frente');await fila(direta,[b]);
    await q("update public.perfis set setor='cozinha' where id=$1",[c]);
    const setor=await nova(null,'cozinha');await fila(setor,[c]);
    await fila(await nova(null,'frente'),[b]);
    await q('update public.tarefas set destinado_a=$1 where id=$2',[c,direta]);
    await q('update public.perfis set suiri_participa_missoes=false where id=$1',[c]);
    await fila(await nova(),[b]);
    await q('delete from public.tarefas where id=$1',[geral]);
    const lote=await q("select conteudo from public.suiri_push_reservar_v1() where categoria='tarefaNova'");
    assert.equal(lote.length,2);
    for (const {conteudo} of lote) {
        assert.ok(conteudo.referencia && ![direta,geral,setor].includes(conteudo.referencia));
        assert.deepEqual(Object.keys(conteudo),['referencia']);
    }
    assert.equal((await q('select * from public.suiri_push_reservar_v1()')).length,0);
    console.log('Novas tarefas • equipe, destino, setor, autor, preferência, isolamento, revalidação e reserva passaram.');
} finally {await db.close();}
