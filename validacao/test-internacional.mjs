import {PGlite} from '@electric-sql/pglite';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {handle} from '../supabase/functions/suiri-quiosque/handler.mjs';
const db=new PGlite();
try{
const query=async sql=>(await db.query(sql)).rows[0];
const first='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',other='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',third='cccccccc-cccc-4ccc-cccc-cccccccccccc';
await db.exec(fs.readFileSync('validacao/schema-fixture.sql','utf8').split('\n').slice(0,7).join('\n')+`
create role service_role;
create schema suiri_private;
grant usage on schema suiri_private to authenticated;
alter table auth.users add email_confirmed_at timestamptz default now();
alter table public.empresas alter column cnpj set not null;
alter table public.empresas add unique(cnpj);
create table suiri_private.vinculos_empresa(usuario_id uuid,empresa_id uuid,ativo bool);
create view suiri_private.perfil_vinculado as select p.* from public.perfis p join suiri_private.vinculos_empresa v on v.usuario_id=p.id and v.empresa_id=p.empresa_id where p.id=auth.uid() and v.ativo;
create function suiri_private.vinculo_teste() returns trigger language plpgsql as $$begin
insert into suiri_private.vinculos_empresa values(new.id,new.empresa_id,true);return new;end$$;
create trigger vincular after insert or update of empresa_id on public.perfis for each row execute function suiri_private.vinculo_teste();
create function suiri_private.aplicar_modelo_empresa(text,text) returns void language sql as $$select$$;
insert into auth.users(id,email) values ('${first}','a@example.test'),('${other}','b@example.test'),('${third}','c@example.test');
`);
const baseline=process.env.SUIRI_TEST_DDL ? fs.readFileSync(process.env.SUIRI_TEST_DDL,'utf8'):`
create function suiri_private.empresa() returns text language sql as $$ select empresa_id::text from suiri_private.perfil_vinculado $$;
create function suiri_private.admin() returns boolean language sql as $$select is_admin from suiri_private.perfil_vinculado$$;
create function suiri_private.cnpj_valido(text) returns boolean language sql as $$select $1='11222333000181'$$;
create function suiri_private.vincular_usuario(uuid,text,text,jsonb) returns void language plpgsql as $$declare eid text;c text:=$2;begin select id::text into eid from public.empresas where cnpj=c for update;end$$;
create function suiri_private.excluir_empresa(text) returns void language plpgsql as $$declare cnpj text;emp text;begin select e.cnpj into cnpj from public.empresas e where id::text=emp for update;end$$;`;
await db.exec(baseline);
for(const m of ['230000_internacional','231000_quiosque'])await db.exec(fs.readFileSync('supabase/migrations/20261226'+m+'.sql','utf8'));
const as=async id=>db.exec("reset role;set role authenticated;set request.jwt.claim.sub='"+id+"'");
const create=async p=>(await db.query('select public.suiri_criar_espaco_v1($1::jsonb) as id',[JSON.stringify({tipo:'autonomo',nome:'Alex',negocio:'Loja',moeda:'EUR',pais:'PT',fuso:'Europe/Lisbon',ramo:'later',...p})])).rows[0].id;
await as(first);
await assert.rejects(query("select public.suiri_autorizar_quiosque_v1(null,null)"),/permission denied/);
await assert.rejects(create({fuso:'Never/land'}),/Cadastro/);
await assert.rejects(create({tipo:'empresa',pais:'BR',registro:'123'}),/CNPJ/);
const a=await create({registro:'NAO_ARMAZENAR'});
assert.equal((await query('select suiri_regiao_v1() as r')).r.empresa_id,a);
await assert.rejects(create({}),/vinculada/);
await as(other);
assert.equal((await query('select suiri_regiao_v1() as r')).r,null);
const b=await create({tipo:'empresa',pais:'BR',moeda:'BRL',registro:'11.222.333/0001-81'});
assert.notEqual(a,b);
await as(third);
await assert.rejects(create({tipo:'empresa',pais:'BR',registro:'11222333000181'}),/convite/);
await db.exec('reset role');
assert.equal((await query('select count(*)::int n from empresas')).n,2);
assert.equal((await query("select registro_declarado from suiri_private.cadastro_global where empresa_id='"+a+"'")).registro_declarado,null);
await db.exec("insert into perfis(id,empresa_id) values('"+third+"','"+a+"');set role service_role");
const authorize=async id=>(await query("select suiri_autorizar_quiosque_v1('"+first+"','"+id+"') as x")).x;
assert.equal(await authorize(other),null);
for(let i=0;i<6;i++)assert.equal(await authorize(third),'c@example.test');
assert.equal(await authorize(third),null);
await db.exec("reset role;update suiri_private.vinculos_empresa set ativo=false where usuario_id='"+third+"'; set role service_role");
assert.equal(await authorize(third),null);
console.log('SQL ok');
const env={get:n=>n},body=()=>new Request('https://local.test',{method:'POST',headers:{Authorization:'Bearer x'},body:JSON.stringify({destino:third,senha:'fake'})});
for(const fail of ['user','authorize','password','membership','ok']){
 const mock=async(url,opt)=>{
   if(url.endsWith('/user'))return Response.json({id:first},{status:fail==='user'?401:200});
   if(url.endsWith('quiosque_v1'))return Response.json(fail==='authorize'?null:'c@example.test');
   if(url.includes('grant_type'))return Response.json({user:{id:third},access_token:'a',refresh_token:'b'},{status:fail==='password'?400:200});
   const origin=opt.headers.Authorization==='Bearer x';
   return Response.json({usuario_id:origin?first:third,empresa_id:origin||fail!=='membership'?a:b});
 };
 const r=await handle(body(),env,mock);
 assert.equal(r.status,fail==='ok'?200:403);
 assert.equal((await r.text()).includes('example.test'),false);
}
console.log('Edge ok');
} catch(e){console.error(e.message,e.where,e.position,e.stack?.split('\n').slice(-3));process.exitCode=1}finally{await db.close()}
const textos = JSON.parse(fs.readFileSync('android/play/textos-internacionais.json','utf8'));
assert.equal(Object.keys(textos).length,7);
for(const {titulo,breve,completa,site} of Object.values(textos)){
    assert(titulo.length>0 && titulo.length<=30);
    assert(breve.length>0 && breve.length<=80);
    assert(completa.length>0 && completa.length<=4000);
    assert(site.titulo && site.resumo && site.acao);
}
console.log('Google Play e site • sete versões validadas');
