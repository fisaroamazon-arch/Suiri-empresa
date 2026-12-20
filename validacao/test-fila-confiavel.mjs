import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {JSDOM} from 'jsdom';
import {randomUUID} from 'node:crypto';

const dom = new JSDOM(fs.readFileSync('index.html','utf8'), {url:'https://suiri.test/',runScripts:'outside-only'});
const w=dom.window, ctx=dom.getInternalVMContext(), el=id=>w.document.getElementById(id), dialog=el('suiri-fila-dialogo');
w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
w.suiriUID=randomUUID;
w.suiriEl=el;
w.usuarioAtual={id:'ana'};w.empresaAtualId='a';w.CHAVE_STORAGE_OFFLINE='fila';
const chamadas=[],toasts=[];let atualizar=0, operacao=async()=>({data:{id:1},error:null});
w.mostrarToast=(...args)=>toasts.push(args);w.atualizarConsumoSuiri=()=>atualizar++;
w.cliente={from(t){return {insert(p){chamadas.push([t,p,w.usuarioAtual.id]);return operacao(t,p);},select(){chamadas.push(['select',t,w.usuarioAtual.id]);return {eq(){return {maybeSingle:()=>Promise.resolve({data:{},error:null})};}};}};}};
const online=valor=>Object.defineProperty(w.navigator,'onLine',{value:valor,configurable:true});
const chave=(u='ana',e='a')=>`fila:${u}:${e}`;
const obter=(u,e)=>JSON.parse(w.localStorage.getItem(chave(u,e))||'[]');
const codigo=fs.readFileSync('app-empresa.js','utf8'), inicio=codigo.indexOf('const suiriChaveFila ='),fim=codigo.indexOf('const suiriTelas =',inicio);
new vm.Script(codigo.slice(inicio,fim)).runInContext(ctx);
const fila=()=>w.obterFilaOffline();
const enfileirar=async(tipo,payload)=>w.executarOuOffline(tipo,payload,()=>{throw new Error('Não consultar offline');});

online(false);assert.equal((await enfileirar('vale_insert',{valor:12,privado:'Não exibir'})).offline,true);
assert.equal((await enfileirar('ponto',{horario_entrada:'2026-12-20T08:00:00Z'})).offline,true);
el('suiri-fila-abrir').click();assert.equal(dialog.open,true);
assert.match(el('suiri-fila-resumo').textContent,/2 pendente/);assert.equal(el('suiri-fila-tentar').disabled,true);
assert.match(el('suiri-fila-lista').textContent,/Registro de vale · 1/);assert.doesNotMatch(dialog.textContent,/Não exibir/);
online(true);w.atualizarIndicadorOffline();assert.equal(el('suiri-fila-tentar').disabled,false);
operacao=async()=>({error:{code:'42501',message:'Informação privada do servidor'}});
await w.processarFilaOffline();assert.equal(fila().length,2);assert.equal(chamadas.length,1);
assert.match(el('suiri-fila-resumo').textContent,/envio interrompido/);assert.doesNotMatch(dialog.textContent,/Informação privada/);
assert.equal(el('suiri-fila-tentar').disabled,false);
operacao=async()=>({data:{id:1},error:null});el('suiri-fila-tentar').click();
for(let i=0;i<20&&fila().length;i++)await new Promise(r=>setTimeout(r,5));assert.equal(fila().length,0);
assert.match(el('suiri-fila-resumo').textContent,/Tudo sincronizado/);assert.equal(el('suiri-fila-tentar').disabled,true);
assert.ok(el('banner-offline-status').classList.contains('oculto'));
console.log('Fila: indicação real, contagem, erro do servidor, repetição ordenada, sem expor dados PASS');

online(false);await enfileirar('vale_insert',{valor:13});online(true);
operacao=async()=>({error:{message:'Failed to fetch'}});await w.processarFilaOffline();
assert.equal(fila().length,1);assert.match(el('suiri-fila-resumo').textContent,/conexão instável/);
operacao=async()=>({data:{},error:null});await w.processarFilaOffline();assert.equal(fila().length,0);
console.log('Fila: falha de conexão com navegador online e recuperação PASS');

w.localStorage.setItem(chave(),'dados-corrompidos');w.atualizarIndicadorOffline();
assert.match(el('suiri-fila-resumo').textContent,/indisponível/);assert.equal(w.suiriFilaComPendencias(),true);
online(false);const falha=await enfileirar('vale_insert',{valor:99});assert.ok(falha.error);assert.equal(w.localStorage.getItem(chave()),'dados-corrompidos');
online(true);await w.processarFilaOffline();assert.equal(w.localStorage.getItem(chave()),'dados-corrompidos');w.localStorage.removeItem(chave());
console.log('Fila: armazenamento ilegível preservado e sem falso sucesso PASS');

online(false);await enfileirar('vale_insert',{valor:21});online(true);
let liberar;operacao=()=>new Promise(resolve=>{liberar=resolve;});
const antes=chamadas.length, antesAtualizar=atualizar, antesToasts=toasts.length;
const p=w.processarFilaOffline();assert.equal(el('suiri-fila-tentar').disabled,true);
w.usuarioAtual={id:'bia'};w.empresaAtualId='b';liberar({error:{code:'23505',message:'duplicata'}});await p;
assert.equal(chamadas.length,antes+1);assert.equal(atualizar,antesAtualizar);assert.equal(toasts.length,antesToasts);
assert.equal(obter().length,1);assert.equal(fila().length,0);assert.equal(dialog.open,false);
w.usuarioAtual={id:'ana'};w.empresaAtualId='a';operacao=async()=>({error:{code:'23505'}});await w.processarFilaOffline();assert.equal(fila().length,0);
assert.equal(chamadas.at(-1)[0],'select');assert.equal(chamadas.at(-1)[2],'ana');
console.log('Fila: troca de conta durante resposta duplicada não consulta, exibe ou atualiza conta errada PASS');

online(false);await enfileirar('vale_insert',{valor:31});online(true);
operacao=()=>new Promise(resolve=>{liberar=resolve;});const q=w.processarFilaOffline();
w.adicionarFilaOffline('vale_insert',{valor:32,suiri_operacao_id:randomUUID()});
liberar({data:{},error:null});await q;assert.equal(fila().length,1);assert.equal(fila()[0].payload.valor,32);
operacao=async()=>({error:null});await w.processarFilaOffline();assert.equal(fila().length,0);
console.log('Fila: nova ação gravada durante envio não se perde PASS');

w.enviarAlteracaoTarefaSuiri=p=>{chamadas.push(['missao',p.id]);return Promise.resolve({data:p.id==='m2' ? {id:p.id} : null,error:null});};
w.enviarConclusaoTarefaSuiri=p=>{chamadas.push(['concluir',p.id]);return Promise.resolve({data:{id:p.id},error:null});};
w.celebrarConclusaoSuiri=()=>{throw new Error('Não celebrar missão que aguarda revisão');};
online(false);
await enfileirar('tarefa_update',{id:'m1',dados:{status:'em_andamento',hora_inicio:'2026-12-20T08:00:00Z'}});
await enfileirar('tarefa_concluir',{id:'m1',dados:{status:'concluida',hora_fim:'2026-12-20T08:20:00Z'}});
await enfileirar('tarefa_update',{id:'m2',dados:{status:'em_andamento'}});
await enfileirar('vale_insert',{valor:45});
const originais=obter().slice(0,2);
online(true);operacao=async()=>({error:null});const aAntes=chamadas.length;
await w.processarFilaOffline();
assert.deepEqual(chamadas.slice(aAntes).map(c=>c[0]),['missao','missao','vales']);
assert.equal(fila().length,2);
assert.equal(fila()[0].revisao_missao.motivo,'servidor_nao_confirmou');
assert.equal(fila()[1].revisao_missao.motivo,'acao_relacionada');
for(let i=0;i<2;i++){
    assert.equal(obter()[i].timestamp,originais[i].timestamp);
    assert.deepEqual(obter()[i].payload,originais[i].payload);
}
assert.match(el('texto-offline-status').textContent,/2 ação\(ões\) de missão em revisão/);
el('suiri-fila-abrir').click();
assert.match(el('suiri-fila-lista').textContent,/Alteração de missão \(em revisão\)/);
assert.equal(el('suiri-fila-tentar').disabled,true);
const aRepetir=chamadas.length;await w.processarFilaOffline();assert.equal(chamadas.length,aRepetir);
assert.equal(fila().length,2);
w.usuarioAtual={id:'bia'};w.empresaAtualId='b';w.atualizarIndicadorOffline();assert.equal(fila().length,0);
w.usuarioAtual={id:'ana'};w.empresaAtualId='a';w.atualizarIndicadorOffline();assert.equal(fila().length,2);
assert.match(el('texto-offline-status').textContent,/em revisão/);
w.localStorage.removeItem(chave());
console.log('Fila: conflito não confirmado preserva horas e dependências; vale independente sincroniza, sem XP nem nova tentativa automática PASS');

w.adicionarFilaOffline('tipo_desconhecido',{});const antesDesconhecido=chamadas.length;await w.processarFilaOffline();assert.equal(chamadas.length,antesDesconhecido);assert.equal(fila().length,1);
assert.match(el('texto-offline-status').textContent,/envio interrompido/);w.close();
console.log('Fila: operação desconhecida mantida em vez de descartar PASS');
