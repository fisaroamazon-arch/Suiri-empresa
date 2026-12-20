import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';
const w=new JSDOM(fs.readFileSync('index.html','utf8'),{url:'https://teste.invalid',runScripts:'outside-only'}).window;
w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
w.usuarioAtual={id:'admin'};w.empresaAtualId='empresa';w.perfilAtual={is_admin:true};
const calls=[];let aplicado=false,erro=false,missao=false,bloqueada=true;
const result=(dia,pessoa)=>({perfil_id:pessoa,nome:'Pessoa teste',dia,entrada:dia+'T09:00:00Z',saida:dia+'T17:00:00Z',descansos:[{inicio:dia+'T12:00:00Z',fim:dia+'T13:00:00Z'}],segundos_trabalhados:25200,segundos_missao_compativeis:5400,problemas:[],elegivel:!aplicado,conciliado:aplicado,conciliacao:{criado_em:dia+'T19:00:00Z',motivo:'Conferido'},previa:'token',missoes:[{tarefa:'t1',titulo:'<img src=x onerror=alert(1)>',segundos:5400,compativel:true,conflitos:[]}],evidencias:[]});
w.cliente={rpc:async(name,args)=>{
    calls.push([name,JSON.parse(JSON.stringify(args))]);
    if(name.includes('listar_eventos'))return {data:[]};
    if(name.includes('jornadas_offline'))return {data:[{nome:'Pessoa teste',perfil_id:'pessoa',total:4,ponto:4,pendentes:4,conciliado:aplicado}]};
    if(name.includes('previa_jornada'))return {data:result(args.p_dia,args.p_perfil)};
    if(name.includes('conciliar_jornada')){if(erro)return {error:{message:'Prévia mudou'}};aplicado=true;return {data:{conciliado:true}};}
    if(name.includes('previa_missao'))return {data:{perfil_id:args.p_perfil,dia:args.p_dia,tarefa:args.p_tarefa,inicio:args.p_dia+'T09:00:00Z',fim:args.p_dia+'T10:30:00Z',segundos_ativos:5400,problemas:bloqueada?['versao_missao']:[],elegivel:!bloqueada&&!missao,conciliada:missao,previa:'missao-token'}};
    if(name.includes('conciliar_missao')){missao=true;return {data:{conciliada:true}};}
    if(name.includes('previa_coletiva'))return {data:{dia:args.p_dia,tarefa:args.p_tarefa,responsavel:'pessoa',base:'pendente',recorrente:true,inicio:args.p_dia+'T09:00:00Z',fim:args.p_dia+'T10:30:00Z',participantes:[{id:'pessoa',nome:'Responsável',segundos:5400,confirmado:true},{id:'apoio',nome:'Colega',segundos:3600,confirmado:!bloqueada}],problemas:bloqueada?['apoio_sem_confirmacao']:[],elegivel:!bloqueada&&!missao,conciliada:missao,previa:'grupo-token'}};
    if(name.includes('conciliar_coletiva')){missao=true;return {data:{conciliada:true}};}
    throw Error(name);
}};
w.eval(fs.readFileSync('app-central.js','utf8'));
const d=w.document,dialog=d.getElementById('suiri-eventos-offline'),pause=()=>new Promise(r=>setTimeout(r,0));
const btn=txt=>[...dialog.querySelectorAll('button')].find(b=>b.textContent===txt);
const click=txt=>btn(txt).click();
d.getElementById('suiri-central-offline').click();await pause();
click('Conciliação diária');await pause();assert.ok(dialog.querySelector('input[type=date]'));
assert.equal(calls.at(-1)[1].p_equipe,false);click('Ver equipe');await pause();
assert.equal(calls.at(-1)[1].p_equipe,true);click('Analisar jornada');await pause();
assert.match(dialog.textContent,/Tempo líquido: 7h 00min/);assert.match(dialog.textContent,/1h 30min/);assert.equal(dialog.querySelector('img'),null);
click('Analisar equipe, rotina ou continuação');await pause();assert.match(dialog.textContent,/Falta confirmar o apoio/);assert.equal(btn('Lançar execução oficial'),undefined);
bloqueada=false;click('Analisar equipe, rotina ou continuação');await pause();assert.match(dialog.textContent,/Ocorrência da rotina/);assert.match(dialog.textContent,/Colega/);
click('Lançar execução oficial');assert.equal(calls.filter(([name])=>name.includes('conciliar_coletiva')).length,0);
const input=[...dialog.querySelectorAll('textarea')].find(e=>e.getAttribute('aria-label')==='Justificativa da equipe');
input.value='Conferi a execução nos aparelhos disponíveis';input.parentNode.querySelector('input[type=checkbox]').checked=true;
click('Lançar execução oficial');await pause();
assert.ok(calls.some(([name,args])=>name.includes('conciliar_coletiva')&&args.p_previa==='grupo-token'&&args.p_tarefa==='t1'));
click('Analisar equipe, rotina ou continuação');await pause();assert.match(dialog.textContent,/Execução já lançada oficialmente/);assert.equal(btn('Lançar execução oficial'),undefined);
w.suiriCentral.limpar();w.perfilAtual.is_admin=false;missao=false;
d.getElementById('suiri-central-offline').click();await pause();click('Conciliação diária');await pause();click('Analisar jornada');await pause();
assert.equal(btn('Analisar equipe, rotina ou continuação'),undefined);w.close();
console.log('Central coletiva: equipe, rotina, bloqueio, justificativa e acesso administrativo PASS');
