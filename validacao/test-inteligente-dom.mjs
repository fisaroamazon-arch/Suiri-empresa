import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
const {window:w}=new JSDOM(readFileSync('index.html','utf8'),{runScripts:'outside-only',url:'https://qa.invalid'});
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let online=true;Object.defineProperty(w.navigator,'onLine',{get:()=>online});
w.usuarioAtual={id:'u-a'};w.empresaAtualId='a';w.perfilAtual={is_admin:true};
w.permissoesSuiri=()=>[];w.podeSuiri=()=>true;
const reqs=[],rotas=[];
const alert={id:'intel-qa',nivel:'critico',area:'missoes',titulo:'Prazo excedido',motivo:'Teste QA',sugestao:'Revisar',evidencia:{quantidade:1},rota:'missoes'};
let acao=null;
w.cliente={rpc:async(nome,p)=>{reqs.push({nome,p,usuario:w.usuarioAtual.id});if(nome==='suiri_inteligente_listar_v1')return {data:{habilitado:true,pode_configurar:true,analisado_em:new Date().toISOString(),desatualizado:false,alertas:w.usuarioAtual.id==='u-a'?[{...alert,acao}]:[]}};if(nome==='suiri_inteligente_decidir_v1'){acao=p.p_acao;return {data:true};}if(nome==='suiri_inteligente_historico_v1')return {data:[]};return {error:'inesperado'};}};
w.alternarTelas=(...a)=>rotas.push(a);
w.eval(readFileSync('app-inteligente.js','utf8'));
w.suiriInteligente.carregar('empresa',true);await wait(220);
assert.equal(w.document.querySelector('#suiri-inteligente').hidden,false);
assert.match(w.document.querySelector('#intel-lista').textContent,/Prazo excedido/);
assert.equal(reqs[0].p.p_visao,'empresa');
const btn=()=>[...w.document.querySelectorAll('#intel-lista button')].find(b=>b.textContent==='Revisar');
btn().click();await wait(60);
assert.equal(acao,'revisar');assert.deepEqual(rotas[0],['operacao']);
online=false;w.dispatchEvent(new w.Event('offline'));await wait(50);
assert.match(w.document.querySelector('#intel-estado').textContent,/Offline/);
assert.equal(btn().disabled,true);assert.match(w.document.querySelector('#intel-lista').textContent,/Prazo excedido/);
w.usuarioAtual={id:'u-b'};w.empresaAtualId='b';w.perfilAtual={is_admin:false,is_gerente:true};w.podeSuiri=()=>true;
w.suiriInteligente.carregar('empresa',true);await wait(220);
assert.doesNotMatch(w.document.querySelector('#intel-lista').textContent,/Prazo excedido/);
assert.match(w.document.querySelector('#intel-estado').textContent,/sem recomendações/);
online=true;w.dispatchEvent(new w.Event('online'));await wait(50);
assert.equal(reqs.at(-1).p.p_visao,'pessoal');
w.suiriInteligente.limpar();assert.equal(w.document.querySelector('#suiri-inteligente').hidden,true);
assert.equal(w.document.querySelector('#intel-lista').textContent,'');

w.usuarioAtual={id:'u-a'};w.empresaAtualId='a';w.perfilAtual={is_admin:true};w.podeSuiri=()=>true;
const id=n=>w.document.getElementById(n), primeiro=()=>id('intel-lista').querySelector('h5')?.textContent;
const pendencias=[
    {...alert,id:'m',nivel:'melhoria',titulo:'Organização'},
    {...alert,id:'a',nivel:'atencao',titulo:'Conta'},
    {...alert,id:'d',titulo:'Dispensada',acao:'dispensar'},
    {...alert,id:'b',titulo:'Recente',evidencia:{prazo:'2026-12-24T10:45:00Z'}},
    {...alert,id:'c',titulo:'Mais antiga',evidencia:{prazo:'2026-12-24T08:30:00Z'}},
    {...alert,id:'e',titulo:'Adiada',acao:'adiar',adiado_ate:new Date(Date.now()+3600000).toISOString()}
];
let vencida=false,operacoes=0;
w.cliente.rpc=async(nome,p)=>{
    if(nome==='suiri_inteligente_listar_v1')return {data:{habilitado:true,pode_configurar:true,analisado_em:new Date().toISOString(),desatualizado:vencida,alertas:pendencias.map(a=>({...a}))}};
    if(nome==='suiri_inteligente_decidir_v1'){
        ++operacoes;
        pendencias.find(a=>a.id===p.p_alerta).acao=p.p_acao;
        return {data:true};
    }
    return {error:'inesperado'};
};
w.suiriInteligente.carregar('empresa',true);await wait(230);
assert.equal(primeiro(),'Mais antiga');
assert.equal(id('intel-criticos').textContent,'2 críticos');
assert.equal(id('intel-lista').querySelectorAll('article').length,1);
id('intel-dados').querySelector('.intel-atencao').click();assert.equal(primeiro(),'Conta');
w.suiriInteligente.priorizar();assert.equal(primeiro(),'Mais antiga');
id('intel-lista').querySelector('.intel-paginas button').click();
assert.equal(id('intel-lista').querySelectorAll('article').length,4);
assert.doesNotMatch(id('intel-lista').textContent,/Dispensada|Adiada/);
id('intel-lista').querySelector('.intel-opcoes button:last-child').click();await wait(30);
assert.equal(primeiro(),'Recente');
id('intel-lista').querySelector('.intel-retorno button').click();await wait(30);
assert.equal(primeiro(),'Mais antiga');assert.equal(operacoes,2);
vencida=true;w.suiriInteligente.carregar('empresa',true);await wait(230);
assert.ok(btn().disabled && id('intel-criticos').hidden);
btn().click();assert.equal(operacoes,2);
w.suiriInteligente.limpar();
assert.equal(id('intel-criticos').textContent,'');
console.log('Assistente: urgência, prazo, preferências, desfazer, dados desatualizados e sessão passaram.');
w.close();
console.log('Inteligente DOM: visão autorizada, decisão assistida, offline sem ações e troca de sessão passaram.');
