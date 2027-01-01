// Executar da raiz com node validacao/test-relatorios-pdf.cjs. Apenas dados fictícios.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// Use a versão distribuída com o app sem abrir um navegador ou salvar arquivos.
const pacote = fs.readFileSync('vendor/html2pdf.bundle.min.js','utf8');
global.self=global;
vm.runInThisContext(pacote.replace('var s={};return function(){"use strict";o.r(s);var e=o("./src/worker.js")',
    'return o("./node_modules/jspdf/dist/jspdf.es.min.js");var s={};return function(){"use strict";o.r(s);var e=o("./src/worker.js")'));
const {jsPDF} = global.html2pdf;
const f = {inicio:'2026-01-01',fim:'2026-01-31',agora:0,pessoa:'p',tipo:'financeiro'};
let arquivo,gravacoes = 0;
Object.assign(global,{
    window:global, document:{createElement:()=>({style:{}})},
    html2pdf:()=>({set({jsPDF:opt}){arquivo=new jsPDF(opt);return this;},from(){return this;},toPdf(){return this;},get(){return arquivo;}}),
    suiriAndroid:{salvarArquivo:async blob=>{assert.equal(blob.type,'application/pdf');gravacoes++;return true;}},
    mostrarToast(){}, mapaPerfis:{p:{salario_base:100}}, obterNomeColaborador:()=> 'Pessoa de teste',
    podeSuiri:()=>true,formatarTempoDuracao:v=>v+' min'
});
require('../app-relatorios-dados.js');
const fonte = fs.readFileSync('app-relatorios-exportacao.js','utf8');
vm.runInThisContext(fonte.replace('window.suiriRelatoriosExportacao = {','window.suiriRelatoriosExportacao = {agruparConsumo,'));
const {pdf,agruparConsumo} = suiriRelatoriosExportacao;
const registro = (descricao_item,valor_unitario,valor_final,dia='05')=>({
    perfil_id:'p',descricao_item,valor_unitario,valor_final,data_compra:'2026-01-'+dia
});
const dados = {consumos:[registro('2x Chá',10,8),registro('  CHÁ ',5,3,'02'),registro('Chá 2',0.3,0.2)],
    vales:[{data_vale:'2026-01-01',valor:3,pago:false},{data_vale:'2026-01-01',valor:5,pago:true}],
    ponto:[],tarefas:[],pedidos:[],caixas:[{data_fechamento:'2026-01-05',total_entradas:500}],contas:[],vendas:[],recebimentos:[]};
const criar = (f,dados)=>({empresa:'Teste',contexto:'Janeiro',titulo:suiriRelatoriosDados.rotulos[f.tipo],f,
    secoes:suiriRelatoriosDados.montarRelatorio(f,dados)});
const rel = criar(f,dados);
const s = rel.secoes[0];
const resumo = agruparConsumo(s.consumo.tabela);
assert.deepEqual(resumo.total,{qtd:4,bruto:1530,final:1120});
assert.deepEqual(resumo.itens[0],{nome:'Chá',qtd:3,bruto:1500,final:1100});
assert.equal(resumo.itens.length,2);
assert.equal(resumo.dias[0].data,'2026-01-02');
assert.equal(s.acerto.liquido,85.8);
assert.equal(agruparConsumo({linhas:[['d','p','X',null,null,3]]}).total.bruto,null);
const ampla = criar({...f,tipo:'ambos',pessoa:'todos',setor:'todos'},dados);
assert(!ampla.secoes.find(s=>s.tipo==='financeiro').acerto);
const comprida = criar(f,{...dados,consumos:[registro('longo '.repeat(400),15,10),registro('Sem preço',null,null)]});
const vazio = criar(f,{...dados,consumos:[],vales:[]});
(async()=>{
    await pdf(rel,'analitico','teste',()=>false,'celular');
    assert.equal(gravacoes,0);
    for (const r of [rel,ampla,comprida,vazio]) {
        const original = JSON.stringify(r);
        for (const layout of ['celular','computador']) for (const modo of ['analitico','resumido']) {
            await pdf(r,modo,'teste',()=>true,layout);
            const w = arquivo.internal.pageSize.getWidth();
            assert(layout==='celular'? w===306 : w>590);
            assert(arquivo.getNumberOfPages()>=1);
            assert.equal(JSON.stringify(r),original);
        }
    }
    assert.equal(gravacoes,16);
    console.log('OK: agrupamentos, acerto, sessão expirada e 16 exportações.');
})().catch(e=>{console.error(e);process.exitCode=1;});
