// Executar sobre a demonstração gerada pelo Play, nunca sobre a produção.
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
const db=await PGlite.create({loadDataDir:new Blob([readFileSync(process.argv[2]+'/cafe.tgz')])});
const sql=readFileSync('supabase/migrations/20261225220000_convivencia.sql','utf8');
const [admin,b,c]=JSON.parse(readFileSync(process.argv[2]+'/pessoas.json')).map(p=>p.id);
const run=async (uid,s,params=[])=>{
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);
    await db.exec('set role authenticated');
    try{return (await db.query(s,params)).rows;}finally{await db.exec('reset role');}
};
const call=async (id,op,target=null,item=null,reason=null,ref=null)=>
    (await run(id,"select public.suiri_convivencia_v1($1,$2,$3,$4,'',$5,1) r",[op,target,item,reason,ref]))[0].r;
const send=async (from,to=null)=>(await run(from,"insert into public.avisos(titulo,mensagem,criado_por,destinado_a) values('Aviso','Teste',$1,$2) returning id",[from,to]))[0].id;
const visible=async (id,item)=>(await run(id,"select id from public.suiri_avisos_operacionais_v1(null,false) where id=$1",[item])).length;
try{
    await db.exec(sql);await db.exec(sql);
    assert.equal((await call(admin,'estado')).aceito,false);
    await assert.rejects(send(admin,b),/row-level security/);
    await assert.rejects(run(admin,"select public.suiri_convivencia_v1('aceitar',p_versao=>0)"),/indisponível/);
    for(const id of [admin,b,c])assert.equal((await call(id,'aceitar')).aceito,true);
    const contexto={window:{}};
    const codigo=readFileSync('filtro-mural.js','utf8');
    runInNewContext(codigo,contexto);
    const {ofensivo}=contexto.window.suiriFiltroMural;
    // Verifica cada entrada da lista e exemplos de redação comum no trabalho.
    const regras=codigo.split('const expressoes = [')[1].split('];')[0];
    const termos=Array.from(regras.matchAll(/'([a-z ]+)'/g),m=>m[1]);
    assert.ok(termos.length>50);
    assert.equal(regras.trim(),sql.split('regras constant text[] := array[')[1].split('];')[0].trim());
    const impedir=[...termos,'seu IDIÓTA!','i.d.i.o.t.a','ＩＤＩＯＴＡ','id\u200biota','Seu 1d10t4',
        'IDIOTAAAAA','Você é um lixo','vou TE\nBATER','sua V4G4BUND4','v.o.u t.e m.a.t.a.r',
        'F D P!', 'm@nda nudes','a sua atitude foi uma m3rd4','seu bUUUUUrro'];
    const permitir=['Vamos retirar o lixo antes das 18h.','Limpar o banheiro, o balcão e a cozinha.',
        'A disputa de horários foi resolvida.','Pergunte à equipe sobre a computação.',
        'Repor porções e limpar a porca do equipamento.','Revisar a máquina de café preto.',
        'A funcionária relatou assédio. Vamos apurar.','Tratar com respeito.','Vamos matar a fome?',
        'Comprar 4 porções de peixe, 1 arroz e 3 sucos.','Conferir 100 pratos no salão.',
        'Tirar foto da nota fiscal','Cor nude e tecido preto','Ameixa e limão','',
        'Conferência de estoque e inventário.','O lixo está cheio.','Troca de turno às 12:30.'];
    for(const [casos,esperado] of [[impedir,true],[permitir,false]]){
        for(const texto of casos){
            assert.equal(ofensivo(texto),esperado,'Filtro local • '+texto);
            const resposta=await db.query('select suiri_private.texto_ofensivo($1) detectado',[texto]);
            assert.equal(resposta.rows[0].detectado,esperado,'Banco • '+texto);
        }
    }
    const inserir=(titulo,mensagem,destino)=>run(admin,'insert into public.avisos(titulo,mensagem,criado_por,destinado_a) values($1,$2,$3,$4)',[titulo,mensagem,admin,destino]);
    const total=async()=>(await db.query('select count(*) from public.avisos')).rows[0].count;
    const antes=await total();
    await assert.rejects(inserir('IDIOTA','Aviso',null),{code:'SU401'});
    await assert.rejects(inserir('Aviso','vou te matar',null),{code:'SU402'});
    await assert.rejects(inserir('Mensagem direta','i d i o t a',b),{code:'SU402'});
    assert.equal(await total(),antes);
    await inserir('Abertura','Organizar mesas e retirar o lixo.',null);
    assert.equal(await total(),antes+1);
    console.log('Filtro • '+impedir.length+' bloqueios e '+permitir.length+' textos permitidos no app e no banco. Gravação verificada.');
    const priv=await send(admin,b), geral=await send(admin);
    assert.equal(await visible(b,priv),1);
    assert.equal(await visible(c,priv),0);
    await assert.rejects(call(c,'denunciar',admin,priv,'spam'),/indisponível/);
    await call(b,'denunciar',admin,priv,'spam');
    assert.deepEqual(await call(admin,'fila'),[]);
    await assert.rejects(call(b,'fila'),/indisponível/);
    await assert.rejects(call(b,'bloquear',b),/indisponível/);
    assert.deepEqual((await call(b,'bloquear',admin)).bloqueados,[admin]);
    assert.equal((await call(admin,'contato',b)).permitido,false);
    assert.equal(await visible(b,priv),0);
    await assert.rejects(run(admin,"update public.avisos set destinado_a=$1 where id=$2",[b,geral]),/retire-a/);
    assert.equal(await visible(b,geral),1);
    await assert.rejects(send(admin,b),/row-level security/);
    await assert.rejects(send(b,admin),/row-level security/);
    await call(b,'desbloquear',admin);
    assert.equal(await visible(b,priv),1);
    assert.equal((await call(admin,'contato',b)).permitido,true);
    const msg=await send(b,c);
    await call(c,'denunciar',b,msg,'assedio');
    await call(c,'denunciar',b,msg,'assedio');
    const fila=await call(admin,'fila');
    assert.equal(fila.length,1);
    assert.equal(fila[0].pessoa,undefined);
    await call(admin,'ocultar',null,null,null,fila[0].id);
    assert.equal(await visible(c,msg),0);
    await call(c,'denunciar',b,null,'violencia');
    const caso=(await call(admin,'fila'))[0].id;
    await call(admin,'suspender',null,null,null,caso);
    await assert.rejects(send(b,c),/row-level security/);
    await call(admin,'reativar',b);
    await send(b,c);
    await assert.rejects(run(b,'select * from suiri_private.denuncias_mural'),/permission denied/);
    await db.exec("reset role; select set_config('request.jwt.claim.sub','',false)");
    const outro=crypto.randomUUID();
    await db.query("insert into auth.users(id,email) values($1,'outra@example.invalid')",[outro]);
    await run(outro,'select suiri_vincular_empresa($1,$2,$3)',['11444777000161','Fictício',JSON.stringify({nome_fantasia:'Outra empresa'})]);
    await assert.rejects(call(b,'denunciar',outro,null,'spam'),/indisponível/);
    await assert.rejects(call(outro,'bloquear',b),/indisponível/);
    await assert.rejects(send(admin,outro),/row-level security|não pertence à empresa/);
    assert.equal(await visible(outro,geral),0);
    console.log('Convivência • regras, privacidade, bloqueios e moderação validados');
}finally{await db.close()}
