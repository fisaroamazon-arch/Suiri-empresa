import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {criarServico} from '../supabase/functions/suiri-familia/index.ts';

const pedido='a'.repeat(64),chave='c'.repeat(64);
const desafio=createHash('sha256').update(chave).digest('hex');
const auth='Bearer token-de-teste';
let alvo='M***',antigo=false;
const chamadas=[];
const backend=criarServico('https://empresa.test','servidor','publica-do-ambiente',async(url,op)=>{
    const b=op.body && JSON.parse(op.body);
    if (url.endsWith('/auth/v1/user')) {
        assert.equal(op.headers.Authorization,auth);
        assert.equal(op.headers.apikey,'publica-do-ambiente');
        return Response.json({id:'conta-teste',last_sign_in_at:new Date(Date.now()-(antigo?900000:0)).toISOString()});
    }
    if(url.endsWith('/functions/v1/suiri-empresa')){
        assert.deepEqual(b,{acao:'consultar_pedido',pedido});
        assert.equal(op.headers.Authorization,undefined);
        return Response.json({cnpj:'19131243000197',destino:alvo,desafio,expira_em:new Date(Date.now()+60000).toISOString()});
    }
    assert.equal(op.headers.Authorization,'Bearer servidor');
    assert.equal(b.p_hash,desafio);
    chamadas.push(b);
    if (b.p_acao==='conferir') return Response.json({estado:'disponivel',empresa:'Exemplo',permitido:['xp','financeiro'],preferencia:['xp']});
    return Response.json({estado:'vinculado'});
},createHash('sha256').update('publica').digest('hex'));
const post=(body,headers={})=>backend(new Request('https://empresa.test',{method:'POST',
    headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)}));
assert.equal((await post({acao:'conferir',pedido})).status,401);
assert.equal((await post({acao:'sincronizar'})).status,401);
assert.equal((await post({acao:'sincronizar',chave},{Origin:'https://qualquer.test'})).status,403);
antigo=true;
assert.equal((await post({acao:'conferir',pedido},{Authorization:auth})).status,401);
antigo=false;
const conf=await (await post({acao:'conferir',pedido},{Authorization:auth})).json();
assert.equal(conf.desafio,undefined);
alvo='Outro';
assert.equal((await post({acao:'autorizar',pedido,revisao:conf.revisao,campos:['xp']},{Authorization:auth})).status,409);
alvo='M***';
const permissoes=['missoes','tempo','xp','financeiro','folgas','retroativo','estatisticas','contribuicoes'];
const autorizar=campos=>post({acao:'autorizar',pedido,revisao:conf.revisao,campos},{Authorization:auth});
assert.equal((await autorizar(permissoes)).status,200);
assert.equal((await autorizar([...permissoes,'indevida'])).status,409);
assert.equal((await post({acao:'sincronizar',chave})).status,401);
assert.equal((await post({acao:'sincronizar',chave},{Authorization:auth})).status,401);
// A chave de ambiente serve ao Auth. A troca exige o JWT do contrato e a chave do vínculo.
for(const acao of ['sincronizar','desvincular']){
    const antes=chamadas.length;
    const headers={Authorization:'Bearer publica'};
    assert.equal((await post({acao,chave},{Authorization:'Bearer publica-do-ambiente'})).status,401);
    assert.equal((await post({acao,chave},{Authorization:'Bearer publica-alterada'})).status,401);
    assert.equal((await post({acao,chave},{Authorization:'Basic publica'})).status,401);
    assert.equal((await post({acao,chave},{...headers,Origin:'https://fisaroamazon-arch.github.io'})).status,401);
    assert.equal((await post({acao,chave:'curta'},headers)).status,401);
    assert.equal(chamadas.length,antes);
    assert.equal((await post({acao,chave},headers)).status,200);
    assert.equal(chamadas.at(-1).p_acao,acao);
    assert.equal(chamadas.length,antes+1);
}
assert.deepEqual(chamadas.at(-1).p_dados,{});
const js=nome=>readFileSync(nome,'utf8');
const dom=new JSDOM(js('vincular-familia.html'),{
    runScripts:'outside-only',url:'https://suiri.test/vincular-familia.html#pedido='+pedido});
const w=dom.window;
w.matchMedia=()=>({matches:false});
let saiu=false;
w.supabase={createClient:(url,key,opts)=>{
    assert.equal(opts.auth.persistSession,false);
    return {auth:{
        signInWithPassword:async()=>({data:{session:{}}}),
        getSession:async()=>({data:{session:{access_token:'token-de-teste'}}}),
        signOut:async op=>{assert.equal(op.scope,'local');saiu=true;}
    }};
}};
w.suiriConfig={supabaseUrl:'https://xmtgkqecouemctfzstvg.supabase.co',supabaseKey:'publica'};
w.fetch=async (url,op)=>post(JSON.parse(op.body),op.headers);
w.eval(js('app-familia.js'));
assert.equal(w.suiriFamilia.temDados(['contribuicoes']),true);
assert.equal(w.suiriFamilia.temDados(['retroativo','estatisticas']),false);
assert.equal(w.suiriFamilia.opcoes(permissoes,[]).querySelector('[value="contribuicoes"]').checked,false);
w.eval(js('vincular-familia.js'));
const el=id=>w.document.getElementById(id);
assert.equal(w.location.hash,'');assert.equal(el('acesso-familia').hidden,false);
el('email').value='pessoa@example.test';el('senha').value='apenas-teste';
const aguarde=async fn=>{
    for(let i=0;i<100&&!fn();i++)await new Promise(r=>setTimeout(r,10));
    assert.ok(fn());
};
el('acesso-familia').requestSubmit();
await aguarde(()=>!el('consentimento').hidden);
assert.equal(el('senha').value,'');
assert.equal(el('escolhas').querySelectorAll('input').length,2);
assert.equal(el('escolhas').querySelectorAll('input:checked').length,1);
el('consentimento').requestSubmit();
await aguarde(()=>saiu);
assert.equal(chamadas.at(-1).p_acao,'autorizar');
assert.deepEqual(chamadas.at(-1).p_dados.campos,['xp']);
assert.equal(chamadas.at(-1).p_dados.usuario,'conta-teste');
assert.equal(el('consentimento').hidden,true);
assert.equal(w.localStorage.length,0);
w.close();
console.log('Vinculação em um aparelho, revisão do destino e autenticação das duas rotas passaram.');
