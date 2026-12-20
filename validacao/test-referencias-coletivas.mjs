import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';
const w = new JSDOM('<div id="abertura-suiri"></div><div id="tela-login" class="oculto"><form id="form-login"></form></div><div id="tela-app" class="oculto"></div><div id="conta"></div>', {
    url:'https://suiri.test/', runScripts:'outside-only'
}).window;
const el = id => w.document.getElementById(id);
let online = true, saved = null, clears = 0, opens = 0, closes = 0, calls = 0, active = true;
let resolveRPC, novaAPI=true, v2=true;
const hash='a'.repeat(64),gpsHash='b'.repeat(64);
Object.defineProperty(w.navigator,'onLine',{get:()=>online});
const data = {
    perfis:{id:'ana',empresa_id:'a',nome:'Ana',setor:'frente',suiri_participa_missoes:true,suiri_livre_ponto:true,salario_base:999},
    empresas:{id:'a',nome_fantasia:'Empresa A',cnpj:'secreto'},
    tarefas:[
        {id:'m1',empresa_id:'a',titulo:'Abrir salão',status:'pendente',destinado_a:'ana',subitens:[{texto:'Abrir porta',concluido:false,autor:'terceiro'}]},
        {id:'m2',empresa_id:'a',titulo:'Missão setor',status:'pendente',setor_destinado:'frente'},
        {id:'m3',empresa_id:'a',titulo:'Ajudar',status:'em_andamento',assumido_por:'bia',ajudantes:['ana']},
        {empresa_id:'a',titulo:'Missão de outro',status:'pendente',destinado_a:'bia'},
        {empresa_id:'a',titulo:'Outro setor',status:'pendente',setor_destinado:'cozinha'},
        {empresa_id:'b',titulo:'Outra empresa',status:'pendente',destinado_a:'ana'},
        {empresa_id:'a',titulo:'Encerrada',status:'concluida',destinado_a:'ana'}
    ],
    livro_ponto:[{horario_entrada:'2026-12-20T11:00:00Z',data_registro:'2026-12-20'}]
};
w.SuiriAndroidNative = {
    palette(){},ready(){}, offlinePending:()=>'[]',offlineAck:()=>true,
    offlineEnabled:(u,e)=>saved?.usuario===u&&saved?.empresa===e,
    offlineSave:(payload,inscrever)=>{const p=JSON.parse(payload); if(!inscrever&&!saved)return false; saved=p;return true;},
    offlineRetain:(u,e)=>{if(saved&&(saved.usuario!==u||saved.empresa!==e))saved=null;},
    offlineOpen:()=>opens++,offlineClear:()=>{clears++;saved=null;},offlineClose:()=>closes++
};
w.usuarioAtual={id:'ana',email:'privado@example.test',access_token:'token'};
w.perfilAtual={is_admin:true};
w.empresaAtualId='a';w.confirm=()=>true;
w.cliente={
    rpc:async (name,args)=>{
        if(name==='suiri_bloqueios_offline_v1')return {data:{habilitado:true,tarefas:[],ponto:false}};
        if(name==='suiri_referencias_missoes_offline_v2'){
            assert.deepEqual(Array.from(args.p_tarefas),['m1','m2','m3']);
            return v2?{data:{m1:{hash,fluxo:2,recorrente:true,dados:{...data.tarefas[0],titulo:'Versão canônica',subitens:[{id:'x',texto:'Obrigatória'}]}},m2:{hash,fluxo:2,dados:{...data.tarefas[1]}},m3:{hash,fluxo:2,dados:{...data.tarefas[2]}}}}:{error:{code:'PGRST202'}};
        }
        if(name==='suiri_referencias_missoes_offline_v1'){
            assert.deepEqual(Array.from(args.p_tarefas),['m1','m2']);assert.equal(args.p_empresa,'a');
            return novaAPI?{data:{m1:{hash,dados:{...data.tarefas[0],titulo:'Versão canônica',subitens:[{id:'x',texto:'Obrigatória'}]}},m2:{hash,dados:{...data.tarefas[1],empresa_id:'b'}}}}:{error:{code:'PGRST202'}};
        }
        if(name==='suiri_politica_gps_offline_v1')return novaAPI?{data:{exigir:true,regra:gpsHash}}:{error:{code:'PGRST202'}};
        assert.equal(name,'suiri_acesso_empresa_v1');calls++;if(resolveRPC)await new Promise(r=>{resolveRPC=r;});return {data:active?{usuario_id:'ana',empresa_id:'a'}:null,error:null};},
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
assert.equal(saved.gps_exigido,true);assert.equal(saved.gps_regra,gpsHash);
assert.equal(saved.missoes[0].titulo,'Versão canônica');assert.equal(saved.missoes[0].ref_missao,hash);
assert.equal(saved.missoes[0].recorrente,true);assert.equal(saved.missoes[0].pode_apoiar,false);
assert.equal(saved.missoes[1].pode_apoiar,true);assert.equal(saved.missoes[2].fluxo_missao,2);
assert.equal(saved.missoes[2].pode_apoiar,false);v2=false;assert.equal(await api.preparar(true),true);
assert.equal(saved.missoes[0].fluxo_missao,undefined);assert.equal(saved.missoes[1].ref_missao,undefined);assert.equal(saved.missoes[2].ref_missao,undefined);
novaAPI=false;assert.equal(await api.preparar(true),true);assert.equal(saved.gps_exigido,undefined);assert.ok(saved.missoes.every(m=>!m.ref_missao));
w.close();console.log('Cópia coletiva: rotina, continuação, apoio e compatibilidade v1 PASS');
