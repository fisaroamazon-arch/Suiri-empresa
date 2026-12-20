import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';
const w=new JSDOM('<div id="form-login"></div>',{url:'https://suiri.test/',runScripts:'outside-only'}).window;
let tasks=new Map(),seq=0,active=true,online=true,mode='network',sent=0,acked=0,events=[{id:'e1'}];
Object.defineProperty(w.navigator,'onLine',{get:()=>online});
const nativeSet=w.setTimeout.bind(w),nativeClear=w.clearTimeout.bind(w);
w.setTimeout=(cb,ms,...a)=>{if(ms>=15000){const id=++seq;tasks.set(id,{cb,ms});return id;}return nativeSet(cb,ms,...a);};
w.clearTimeout=id=>{if(tasks.delete(id))return;nativeClear(id);};
w.usuarioAtual={id:'ana'};w.empresaAtualId='empresa';
w.SuiriAndroidNative={palette(){},ready(){},offlineEnabled:()=>false,offlineSave:()=>true,offlineOpen(){},offlineClear(){},offlineClose(){},offlineRetain(){},
    offlinePending:()=>JSON.stringify(events),offlineAck:()=>{acked++;events=[];return true;}};
w.cliente={rpc:async(name,args)=>{
    if(name==='suiri_acesso_empresa_v1')return {data:active?{usuario_id:'ana',empresa_id:'empresa'}:null};
    sent++;
    if(mode==='network')return {error:{message:'Failed to fetch'}};
    if(mode==='denied')return {error:{code:'42501',message:'Acesso não autorizado'}};
    return {data:{id:args.p_evento.id,recebido_em:new Date().toISOString(),estado:'pendente'}};
},auth:{getSession:async()=>({data:{session:null},error:null}),onAuthStateChange(){}}};
w.eval(fs.readFileSync('android/android-web.js','utf8'));
const api=w.suiriOfflineLocal;
const fire=async()=>{const [id,t]=tasks.entries().next().value;tasks.delete(id);t.cb();await new Promise(r=>setTimeout(r,10));};
assert.equal(await api.sincronizar(),false);assert.equal([...tasks.values()][0].ms,15000);
await fire();assert.equal([...tasks.values()][0].ms,30000);
mode='ok';await fire();assert.equal(acked,1);assert.equal(tasks.size,0);assert.equal(sent,3);
events=[{id:'e2'}];mode='denied';await api.sincronizar();assert.equal(tasks.size,0);
mode='network';await api.sincronizar();assert.equal(tasks.size,1);api.validarConta('outro','empresa');assert.equal(tasks.size,0);
await api.sincronizar();assert.equal(tasks.size,1);online=false;w.dispatchEvent(new w.Event('offline'));assert.equal(tasks.size,0);
w.close();console.log('Retry: backoff limitado, recibo válido, não insiste em permissão negada, cancela na troca/offline PASS');
