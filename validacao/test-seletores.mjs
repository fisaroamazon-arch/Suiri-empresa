import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const html = `<form id="form">
<label for="select-inspecionar-colab">Funcionário</label>
<select id="select-inspecionar-colab" name="func" required><option value="">Selecione…</option><optgroup label="Salão"><option value="ana">Ana (Gerente · Salão)</option><option value="joao">João (Funcionário · Salão)</option><option value="bloq" disabled>Bloqueado</option><option value="oculto" hidden>Oculto</option></optgroup></select>
<label>Setores<select id="setores" name="setor" multiple required><option value="a" selected>A</option><option value="b">B</option><option value="c" disabled selected>C</option><option value="d" hidden selected>D</option></select></label>
<details id="filtros"><summary>Período e exportação</summary><select id="periodo"><option value="hoje">Hoje</option><option value="mes">Mês atual</option></select></details>
<button type="submit">Salvar</button></form><dialog id="outra"><select id="interno"><option value="a">A</option><option value="b">B</option></select></dialog><div id="dinamico"></div>`;
const dom=new JSDOM(html,{runScripts:'outside-only',pretendToBeVisual:true});
const w=dom.window,d=w.document;
w.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
w.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new w.Event('close'));};
w.usuarioAtual={id:'u1'};w.empresaAtualId='e1';
w.eval(fs.readFileSync('app-seletores.js','utf8'));
const id=x=>d.getElementById(x),s=id('select-inspecionar-colab'),m=id('setores'),modal=id('suiri-seletor-modal');
const proxy=x=>x.nextElementSibling, q=x=>modal.querySelector(x), qa=x=>[...modal.querySelectorAll(x)],click=x=>x.click(),tick=(ms=30)=>new Promise(r=>setTimeout(r,ms));
let changes=0,inputs=0;s.addEventListener('change',()=>changes++);s.addEventListener('input',()=>inputs++);
try {
    assert.equal(s.tabIndex,-1);
    assert.equal(proxy(s).type,'button');
    assert.equal(proxy(s).getAttribute('aria-haspopup'),'dialog');
    assert.equal(id('form').checkValidity(),false);
    assert.ok(modal.open,'required validation opens custom dialog');
    assert.equal(proxy(s).getAttribute('aria-invalid'),'true');
    assert.equal(qa('button.suiri-seletor-opcao').length,4);
    assert.equal(qa('button.suiri-seletor-opcao:disabled').length,1);
    assert.equal(qa('.suiri-seletor-descricao')[0].textContent,'Gerente · Salão');
    const search=q('input[type=search]');search.value='joao';search.dispatchEvent(new w.Event('input',{bubbles:true}));
    assert.equal(qa('.suiri-seletor-opcao').length,1);
    click(q('.suiri-seletor-opcao'));
    assert.equal(s.value,'joao');assert.equal(modal.open,false);assert.equal(changes,1);assert.equal(inputs,1);
    assert.equal(new w.FormData(id('form')).get('func'),'joao');
    assert.equal(proxy(s).getAttribute('aria-invalid'),null);
    click(proxy(s));click(q('[aria-pressed=true]'));assert.equal(changes,1);
    click(proxy(s));click(q('.suiri-seletor-cancelar'));assert.equal(s.value,'joao');
    click(proxy(s));modal.dispatchEvent(new w.Event('cancel',{cancelable:true}));assert.equal(modal.open,false);
    click(proxy(m));assert.equal(qa('input[type=checkbox]').length,3);
    click(qa('input[type=checkbox]')[1]);assert.deepEqual([...m.selectedOptions].map(o=>o.value),['a','c','d']);
    click(q('.suiri-seletor-cancelar'));
    assert.deepEqual([...m.selectedOptions].map(o=>o.value),['a','c','d']);
    click(proxy(m));click(qa('input[type=checkbox]')[1]);click(qa('input[type=checkbox]')[0]);
    click(q('.suiri-seletor-aplicar'));assert.deepEqual(new w.FormData(id('form')).getAll('setor'),['b','c','d']);
    assert.equal(modal.open,false);
    click(proxy(id('periodo')));assert.equal(modal.open,false);
    id('filtros').open=true;await tick();assert.equal(id('filtros').querySelector('summary').getAttribute('aria-expanded'),'true');
    click(proxy(id('periodo')));assert.ok(modal.open);id('filtros').open=false;await tick();assert.equal(modal.open,false);
    id('outra').showModal();click(proxy(id('interno')));assert.ok(modal.open);
    click(qa('.suiri-seletor-opcao')[1]);assert.ok(id('outra').open);
    id('outra').close();
    id('dinamico').innerHTML='<select id="novo"><option value="x">X</option></select>';await tick();
    const novo=id('novo');assert.equal(proxy(novo).className,'suiri-select-trigger');
    novo.add(new w.Option('Y','y'));novo.value='y';await tick(600);assert.equal(proxy(novo).textContent,'Y');
    click(proxy(novo));assert.ok(modal.open);novo.disabled=true;await tick();assert.equal(modal.open,false);assert.ok(proxy(novo).disabled);
    novo.disabled=false;await tick();click(proxy(novo));novo.remove();await tick();assert.equal(modal.open,false);assert.equal(id('dinamico').children.length,0);
    click(proxy(s));w.usuarioAtual={id:'u2'};await tick(600);assert.equal(modal.open,false);
    s.value='ana';await tick(600);assert.match(proxy(s).textContent,/Ana/);
    click(proxy(s));s.value='joao';await tick(600);assert.equal(modal.open,false);
    id('form').reset();await tick(600);assert.equal(s.value,'');assert.match(proxy(s).textContent,/Selecione/);
    console.log('Seletores: seleção única/múltipla, busca, campos obrigatórios, FormData, eventos, opções ocultas/desativadas, expansão, cancelamento, modais aninhados, criação dinâmica, troca de sessão e reset PASS');
} finally {w.close();}
