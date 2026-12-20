import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';
const w = new JSDOM('<div id="abertura-suiri"></div><div id="tela-login" class="oculto"><form id="form-login"></form></div><div id="tela-app" class="oculto"></div><div id="conta"></div>', {
    url:'https://suiri.test/', runScripts:'outside-only'
}).window;
const el = id => w.document.getElementById(id);
let online = true, saved = null, clears = 0, opens = 0, closes = 0, calls = 0, active = true;
let resolveRPC;
Object.defineProperty(w.navigator,'onLine',{get:()=>online});
const data = {
    perfis:{id:'ana',empresa_id:'a',nome:'Ana',setor:'frente',suiri_participa_missoes:true,suiri_livre_ponto:true,salario_base:999},
    empresas:{id:'a',nome_fantasia:'Empresa A',cnpj:'secreto'},
    tarefas:[
        {empresa_id:'a',titulo:'Abrir salão',status:'pendente',destinado_a:'ana',subitens:[{texto:'Abrir porta',concluido:false,autor:'terceiro'}]},
        {empresa_id:'a',titulo:'Missão setor',status:'pendente',setor_destinado:'frente'},
        {empresa_id:'a',titulo:'Ajudar',status:'em_andamento',assumido_por:'bia',ajudantes:['ana']},
        {empresa_id:'a',titulo:'Missão de outro',status:'pendente',destinado_a:'bia'},
        {empresa_id:'a',titulo:'Outro setor',status:'pendente',setor_destinado:'cozinha'},
        {empresa_id:'b',titulo:'Outra empresa',status:'pendente',destinado_a:'ana'},
        {empresa_id:'a',titulo:'Encerrada',status:'concluida',destinado_a:'ana'}
    ],
    livro_ponto:[{horario_entrada:'2026-12-20T11:00:00Z',data_registro:'2026-12-20'}]
};
w.SuiriAndroidNative = {
    palette(){},ready(){},
    offlineEnabled:(u,e)=>saved?.usuario===u&&saved?.empresa===e,
    offlineSave:(payload,inscrever)=>{const p=JSON.parse(payload); if(!inscrever&&!saved)return false; saved=p;return true;},
    offlineRetain:(u,e)=>{if(saved&&(saved.usuario!==u||saved.empresa!==e))saved=null;},
    offlineOpen:()=>opens++,offlineClear:()=>{clears++;saved=null;},offlineClose:()=>closes++
};
w.usuarioAtual={id:'ana',email:'privado@example.test',access_token:'token'};
w.perfilAtual={is_admin:true};
w.empresaAtualId='a';w.confirm=()=>true;
w.cliente={
    rpc:async name=>{assert.equal(name,'suiri_acesso_empresa_v1');calls++;if(resolveRPC)await new Promise(r=>{resolveRPC=r;});return {data:active?{usuario_id:'ana',empresa_id:'a'}:null,error:null};},
    from:name=>{
        const q={select:()=>q,eq:()=>q,order:()=>q,in:()=>q,limit:()=>q,maybeSingle:()=>q,
            then:(ok,fail)=>Promise.resolve({data:data[name],error:null}).then(ok,fail)};
        return q;
    },
    auth:{getSession:async()=>{calls++;return {data:{session:null},error:null};},onAuthStateChange(){}}
};
w.eval(fs.readFileSync('android/android-web.js','utf8'));
const api=w.suiriOfflineLocal;
api.montarAjustes(el('conta'));
assert.equal(await api.preparar(),false,'Sem consentimento, nenhuma consulta ou gravação');
assert.equal(calls,0);
assert.equal(await api.preparar(true),true);
assert.deepEqual(saved.missoes.map(m=>m.titulo),['Abrir salão','Missão setor','Ajudar']);
assert.deepEqual(saved.missoes[0].itens,[{texto:'Abrir porta',concluido:false}]);
assert.match(saved.ponto,/Entrada registrada/);
assert.doesNotMatch(JSON.stringify(saved),/salario|cnpj|access_token|email|privado|terceiro|Outra empresa|Missão de outro/);
assert.equal(await api.preparar(),true);
assert.equal(el('suiri-acesso-offline').hidden,true);
console.log('Acesso: consentimento, isolamento por empresa/conta e minimização PASS');

// Native consultation never sets the Auth session or operational state.
online=false;w.usuarioAtual=null;w.empresaAtualId=null;
api.loginDisponivel(true); assert.equal(el('suiri-acesso-offline').hidden,false);
el('suiri-acesso-offline').click();assert.equal(opens,1);
assert.equal(w.usuarioAtual,null);assert.equal(w.empresaAtualId,null);
assert.equal(await api.preparar(true),false);
assert.equal(api.redeRestaurada(),true);assert.equal(el('suiri-acesso-offline').hidden,true);assert.ok(closes);
console.log('Acesso: abertura sem fabricar sessão; fechamento na reconexão PASS');

// Stale async response must never write the former user's data after switching.
online=true;w.usuarioAtual={id:'ana'};w.empresaAtualId='a';
resolveRPC=true;const pending=api.preparar(true);
await Promise.resolve();const liberar=resolveRPC;
api.limpar();w.usuarioAtual={id:'bia'};w.empresaAtualId='b';liberar();
assert.equal(await pending,false);assert.equal(saved,null);
resolveRPC=null;w.usuarioAtual={id:'ana'};w.empresaAtualId='a';
active=false;assert.equal(await api.preparar(true),false);assert.equal(saved,null);
active=true;data.perfis.suiri_participa_missoes=false;
assert.equal(await api.preparar(true),true);assert.deepEqual(saved.missoes,[]);
api.validarConta('nova','b');assert.equal(saved,null);
api.limpar();assert.equal(saved,null);assert.ok(clears>=3);
console.log('Acesso: revogação, troca durante consulta, opt-out e exclusão da cópia PASS');

const core=fs.readFileSync('app-core.js','utf8');
const trecho=core.slice(core.indexOf('let sessaoSuiriRecarregando'),core.indexOf('// ------------------ EVENTOS DE INICIALIZAÇÃO'));
w.eval(trecho.replace('window.location.reload();','void 0;'));
online=false;w.usuarioAtual=null;w.empresaAtualId=null;const before=calls;
await w.verificarSessao();assert.equal(calls,before);
assert.equal(el('tela-login').classList.contains('oculto'),false);
assert.equal(el('tela-app').classList.contains('oculto'),true);
online=true;w.dispatchEvent(new w.Event('online'));await new Promise(r=>setTimeout(r,10));
assert.equal(calls,before+1);
console.log('Acesso: início offline sem consulta de rede; revalidação quando reconecta PASS');
w.close();
