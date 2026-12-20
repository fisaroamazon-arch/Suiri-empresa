import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';
const w=new JSDOM('<div id="abertura-suiri"></div><div id="tela-login"><form id="form-login"></form></div><div id="tela-app"></div><div id="banner-offline-status"></div>',{url:'https://suiri.test/',runScripts:'outside-only'}).window;
let online=true, revoked=false, response='erro', acked=[], received=[], resolveUpload, opens=0, retained=[];
Object.defineProperty(w.navigator,'onLine',{get:()=>online});
const evento={id:'evento1',tipo:'missao_inicio',ocorrido_ms:123};
let pending=[evento];
w.usuarioAtual={id:'ana'};w.empresaAtualId='empresa';
w.SuiriAndroidNative={palette(){},ready(){},offlineEnabled:()=>true,offlineSave:()=>true,
    offlineOpen:()=>opens++,offlineClear(){},offlineClose(){},offlineRetain:(u,e)=>retained.push([u,e]),
    offlinePending:(u,e)=>{assert.equal(u,'ana');assert.equal(e,'empresa');return JSON.stringify(pending);},
    offlineAck:(u,e,id)=>{acked.push(id);pending=pending.filter(p=>p.id!==id);return true;}};
w.cliente={rpc:async(name,args)=>{
    if(name==='suiri_acesso_empresa_v1')return {data:revoked?null:{usuario_id:'ana',empresa_id:'empresa'}};
    assert.equal(name,'suiri_receber_evento_offline_v1');assert.equal(args.p_empresa,'empresa');
    received.push(args.p_evento);
    if(response==='espera')await new Promise(r=>resolveUpload=r);
    if(response==='erro')return {error:{message:'conexão interrompida'}};
    return {data:{id:response==='id-incorreto'?'outro':args.p_evento.id,estado:'pendente',recebido_em:new Date().toISOString()}};
},auth:{getSession:async()=>({data:{session:null},error:null}),onAuthStateChange(){}}};
w.eval(fs.readFileSync('android/android-web.js','utf8'));
const api=w.suiriOfflineLocal;
assert.equal(await api.sincronizar(),false);assert.equal(acked.length,0);assert.equal(pending.length,1);
response='id-incorreto';assert.equal(await api.sincronizar(),false);assert.equal(acked.length,0);
response='ok';assert.equal(await api.sincronizar(),true);assert.deepEqual(acked,['evento1']);
assert.deepEqual(JSON.parse(JSON.stringify(received)),[evento,evento,evento]);
pending=[{...evento,id:'evento2'}];response='espera';
const sending=api.sincronizar();while(!resolveUpload)await new Promise(r=>setTimeout(r,0));
w.usuarioAtual={id:'outro'};api.validarConta('outro','empresa');resolveUpload();
assert.equal(await sending,false);assert.equal(pending.length,1);assert.equal(acked.length,1);
w.usuarioAtual={id:'ana'};api.validarConta('ana','empresa');revoked=true;
const antes=received.length;assert.equal(await api.sincronizar(),false);assert.equal(received.length,antes);
online=false;w.dispatchEvent(new w.Event('offline'));
const btn=w.document.getElementById('suiri-offline-trabalhar');assert.equal(btn.hidden,false);btn.click();assert.equal(opens,1);api.redeRestaurada();assert.equal(btn.hidden,true);
w.close();
console.log('Sincronização nativa: perdas de resposta, recibos inválidos, repetição, troca de conta, revogação e entrada offline PASS');
