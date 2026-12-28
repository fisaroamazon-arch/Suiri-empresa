import fs from 'node:fs';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {como} from './test-db.mjs';
import {handle} from '../supabase/functions/suiri-quiosque/handler.mjs';

// Somente a imagem fictícia produzida por android/play/seed.mjs, carregada em memória.
const db=await PGlite.create({loadDataDir:new Blob([fs.readFileSync(process.argv[2]+'/cafe.tgz')])});
const sql=async(q,p=[])=> (await db.query(q,p)).rows[0];
const call=async(u,q,p=[])=> (await como(db,u,q,p)).rows[0]?.v;
const identities=[1,2,3,4].map(n=>'11000000-0000-4000-8000-00000000000'+n);
const [owner,staff,other,legacy]=identities;
const email=id=>id+'@example.invalid';
const googleClaims=async id=>sql("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id,email:email(id),amr:[{method:'oauth'}]})]);
const file=path=>fs.readFileSync(path,'utf8');
try{
    const old=await sql('select p.id,p.empresa_id,e.cnpj from public.perfis p join public.empresas e on e.id=p.empresa_id where p.is_admin limit 1');
    assert(old?.cnpj);
    await db.exec(`
        alter table auth.users add column if not exists email_confirmed_at timestamptz;
        alter table auth.users add column if not exists confirmation_sent_at timestamptz;
        alter table auth.users add column if not exists phone text;
        create or replace function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('request.jwt.claims',true),'')::jsonb$$;
        update auth.users set email_confirmed_at=now(),confirmation_sent_at=now()-interval '10 minutes';
    `);
    for(const path of ['banco/29_CONVITES_POR_LINK.sql','supabase/migrations/20261226230000_internacional.sql','supabase/migrations/20261226231000_quiosque.sql'])
        await db.exec(file(path));
    for(const id of identities)await sql("insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)",[id,email(id),{nome:'Pessoa de teste'}]);
    const create=(id,props={})=>call(id,'select public.suiri_criar_espaco_v1($1) v',[JSON.stringify({
        nome:'Alex',negocio:'Restaurante fictício',ramo:'restaurante',modelo:'restaurante',
        pais:'FR',moeda:'EUR',fuso:'Europe/Paris',tipo:'empresa',...props
    })]);
    const access=id=>call(id,'select public.suiri_acesso_empresa_v1() v');
    assert.equal((await access(old.id)).empresa_id,old.empresa_id);
    await assert.rejects(create(owner),/Confirme/);
    for(const id of identities)await sql("update auth.users set email_confirmed_at=now() where id=$1",[id]);
    await assert.rejects(create(legacy,{pais:'BR',registro:old.cnpj}),/convite/);
    await assert.rejects(call(legacy,'select public.suiri_vincular_empresa($1,$2,$3) v',[old.cnpj,'Alex','{}']),/convite/);
    assert.equal(await access(legacy),null);
    console.log('Vínculo antigo mantido e novo acesso restrito ao convite');
    await db.exec(file('supabase/migrations/20261228002000_entrada_equipes.sql'));
    const a=await create(owner,{registro:'SIREN fictício'});
    const b=await create(other,{tipo:'autonomo',pais:'PT',fuso:'Europe/Lisbon',modelo:null,registro:'descartar'});
    assert.notEqual(a,b);
    assert.equal((await access(owner)).is_admin,true);
    assert.equal((await access(other)).empresa_id,b);
    assert.equal((await sql('select registro_declarado from suiri_private.cadastro_global where empresa_id=$1',[b])).registro_declarado,null);
    assert.equal(await call(owner,'select count(*)::int v from public.empresas'),1);
    await assert.rejects(create(owner),/vinculada/);

    const entrada=(id,acao,ref=null)=>call(id,'select public.suiri_entrada_equipe_v1($1,$2) v',[acao,ref]);
    const codigo=(await entrada(owner,'listar')).codigo;
    assert.deepEqual(await entrada(owner,'codigo'),{codigo});
    await assert.rejects(entrada(staff,'codigo'),/administradores/);
    assert.match(codigo,/^SUI-[A-F0-9]{4}-[A-F0-9]{6}$/);
    assert.notEqual(codigo,(await entrada(old.id,'listar')).codigo);
    await assert.rejects(entrada(staff,'listar'),/administradores/);
    await assert.rejects(entrada(staff,'pedir','00000000000'),/CNPJ/);
    await entrada(legacy,'pedir',old.cnpj);
    assert.equal((await entrada(old.id,'listar')).pedidos.length,1);
    await entrada(old.id,'recusar',email(legacy));
    await entrada(staff,'pedir',codigo);
    assert.equal(await access(staff),null);
    assert.equal((await entrada(other,'listar')).pedidos.length,0);
    await assert.rejects(entrada(other,'convidar',email(staff)),/indisponível/);
    const inv=await entrada(owner,'convidar',email(staff));
    assert.equal((await entrada(owner,'listar')).pedidos.length,0);
    assert.equal(await access(staff),null);
    console.log('Códigos únicos, solicitação por CNPJ ou código e autorização por convite OK');
    assert(inv.token);
    await assert.rejects(call(other,'select public.suiri_aceitar_convite_v1($1) v',[inv.token]),/e-mail/);
    await googleClaims(staff);
    await assert.rejects(call(staff,'select public.suiri_aceitar_convite_v1($1) v',[inv.token]),/Confirme/);
    await sql("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:staff,email:email(staff),amr:[{method:'otp'}]})]);
    await call(staff,'select public.suiri_aceitar_convite_v1($1) v',[inv.token]);
    assert.equal((await access(staff)).empresa_id,a);
    assert.equal((await access(staff)).is_admin,false);
    assert.equal((await call(staff,'select public.suiri_regiao_v1() v')).fuso,'Europe/Paris');
    console.log('Empresas isoladas, ramo, convite, confirmação e papéis OK');
    const env={get:k=>k};
    let attempts=0;
    // PGlite usa uma única conexão. Cada requisição REST precisa de seu próprio papel.
    let queue=Promise.resolve();
    function accessSerial(id){
        const result=queue.then(()=>access(id));
        queue=result.catch(()=>{});
        return result;
    }
    const api=async(url,options)=>{
        const payload=options.body&&JSON.parse(options.body);
        if(url.endsWith('/user'))return Response.json({id:owner});
        if(url.endsWith('quiosque_v1')){
            await db.exec('set role service_role');
            try{return Response.json((await sql('select public.suiri_autorizar_quiosque_v1($1,$2) v',[payload.origem,payload.destino])).v)}
            finally{await db.exec('reset role')}
        }
        if(url.includes('grant_type')){
            attempts++;
            if(payload.email!==email(staff)||payload.password!=='ficticia')return Response.json({}, {status:400});
            return Response.json({user:{id:staff},access_token:'simulada',refresh_token:'simulada'});
        }
        if(url.endsWith('/suiri_acesso_empresa_v1'))return Response.json(await accessSerial(options.headers.Authorization==='Bearer origem'?owner:staff));
        throw Error('Chamada não mapeada');
    };
    async function login(destino,senha='ficticia'){
        const r=await handle(new Request('https://example.invalid',{method:'POST',headers:{Authorization:'Bearer origem'},body:JSON.stringify({destino,senha})}),env,api);
        assert.ok(!(await r.text()).includes('@'));return r.status;
    }
    assert.equal(await login(other),403);
    assert.equal(attempts,0);
    assert.equal(await login(staff,'incorreta'),403);
    assert.equal(await login(staff),200);
    await sql('update suiri_private.vinculos_empresa set ativo=false where usuario_id=$1',[staff]);
    assert.equal(await login(staff),403);assert.equal(attempts,2);
    console.log('Quiosque com o banco da demonstração OK');
    await assert.rejects(call(other,'select public.suiri_excluir_empresa($1) v',[null]),/Confirmação/);
    await assert.rejects(call(other,'select public.suiri_excluir_empresa($1) v',['EXCLUIR '+old.cnpj]),/Confirmação/);
    await call(other,'select public.suiri_excluir_empresa($1) v',['EXCLUIR SUI'+b.replaceAll('-','').toUpperCase()]);
    assert.equal((await sql('select count(*)::int v from public.empresas where id=$1',[b])).v,0);
    assert.equal((await access(owner)).empresa_id,a);
    assert.equal((await access(old.id)).empresa_id,old.empresa_id);
    console.log('Exclusão simulada limitada ao espaço do autônomo OK');
} catch(e){console.error(e.message,e.where,e.stack?.split('\n').slice(-4));process.exitCode=1}
finally{await db.close()}
