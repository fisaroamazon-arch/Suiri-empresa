const vm=require('node:vm'),fs=require('fs'),assert=require('node:assert/strict');
const from=name=>fs.readFileSync(name,'utf8');
global.self=global;
vm.runInThisContext(from('vendor/html2pdf.bundle.min.js').replace('var s={};return function(){"use strict";o.r(s);var e=o("./src/worker.js")','return o("./node_modules/jspdf/dist/jspdf.es.min.js");var s={};return function(){"use strict";o.r(s);var e=o("./src/worker.js")'));
const {jsPDF} = global.html2pdf;
const day='2026-12-08', ts=h=>day+'T'+h+':00:00Z';
const data={
 itens_comprados:[{perfil_id:'p',data_compra:day,descricao_item:'Água',valor_unitario:10,porcentagem_desconto:30,valor_final:7}],
 vales:[{perfil_id:'p',data_vale:day,pago:false,valor:'1.29'},{perfil_id:'p',data_vale:day,pago:true,valor:500}],
 livro_ponto:[{perfil_id:'p',data_registro:day,horario_entrada:ts('09'),horario_saida:ts('17'),suiri_descansos:[{inicio:ts('12'),fim:ts('13')}]}],
 tarefas:[{id:'t',assumido_por:'p',titulo:'Limpar salão',hora_inicio:ts('10'),hora_fim:ts('11')}],suiri_historico_tarefas:[],
 fechamento_caixa:[{responsavel_id:'p',data_fechamento:day,total_entradas:'152.00'}],
 contas_pagar:[{data_vencimento:day,valor:87.2,status:'pendente',fornecedor_descricao:'Distribuidora'}],
 suiri_vendas:[{id:'v',data_venda:day,total_centavos:2546},{id:'v2',data_venda:day,cancelada_em:day,total_centavos:888}],
 suiri_recebimentos:[]
};
let arquivo,saves=0,grant=true;
let els={},tables=[];
Object.assign(global,{window:global,document:{readyState:'loading',addEventListener(){},getElementById:id=>els[id]??={open:true,value:''},createElement:()=>({style:{}})},
 html2pdf:()=>({set({jsPDF:opt}){arquivo=new jsPDF(opt);return this;},from(){return this;},toPdf(){return this;},get(){return arquivo;}}),
 suiriAndroid:{salvarArquivo:async blob=>{assert.equal(blob.type,'application/pdf');assert.ok(blob.size>2000);saves++;return true;}},
 mostrarToast(){},mapaPerfis:{p:{salario_base:2000}},obterNomeColaborador:()=> 'Ana Teste',
 podeSuiri:()=>true,formatarTempoDuracao:v=>v+' min',dataInstanteLocal:v=>v?.slice(0,10),tempoAtivoTarefa:()=>3600000,
 dadosEmpresaAtual:{nome_empresa:'Empresa Exemplo'},usuarioAtual:{id:'p'},empresaAtualId:'e',perfilAtual:{id:'p',empresa_id:'e',is_admin:true},dataLocal:()=>'2027-01-02',
 cliente:{rpc:async name=>({data:name==='suiri_equipe_basica'?[{id:'p',nome:'Ana Teste'}]:{usuario_id:'p',empresa_id:'e',is_admin:grant,areas:['chat','point','tasks','cash','bills','photo']}}),auth:{getUser:async()=>({data:{user:usuarioAtual}})},
 from(table){return {table,select(){return this},order(){return this},gt(){return this},gte(){return this},lte(){return this},lt(){return this},eq(k,v){this[k]=v;return this}}}},
 todosRegistrosSuiri:q=>{tables.push(q.table);assert.equal(q.empresa_id,'e');assert.ok(data[q.table]);return{data:data[q.table]}}
});
Object.defineProperty(global,'navigator',{value:{onLine:true},configurable:true});
global.suiriIaConsultas=require('../app-ia-consultas.js');
require('../app-relatorios-dados.js');require('../app-relatorios-exportacao.js');
vm.runInThisContext(from('app-liquid.js').replace('if(document.readyState===','root.test={report,session,parse,billFields,pdf:()=>reportAction()};if(document.readyState==='));
(async()=>{
 for (let [question,exp] of [['Consumo da Ana','7,00'],['Vales da Ana','1,29'],['Acerto da Ana','1.991,71'],['Horas trabalhadas da Ana','420 min'],['Missões concluídas da Ana','1'],['Caixa','152,00'],['Contas','87,20'],['Vendas','25,46']]){
   tables=[];const q=test.parse(question+' em dezembro');
   assert.equal(q.type,'report',JSON.stringify(q));
   const ans=await test.report(q,test.session(),0);
   console.log(q.kind,ans.split('\n')[1]);assert.ok(ans.includes(exp),ans);
   if(q.kind==='vales')assert.deepEqual(tables,['vales']);
   for(const layout of ['celular','computador'])for(const mode of ['resumido','analitico']){
    els['lia-format'].value=mode;els['lia-layout'].value=layout;await test.pdf();
   }
 }
 const item=test.parse('Consumo da Ana em dezembro por item');assert.match(await test.report(item,test.session(),0),/Água × 1.*3,00/);assert.equal(saves,32);grant=false;await assert.rejects(test.pdf,/permiss/);assert.equal(saves,32);
 assert.equal(test.billFields('Fornecedor: Filial\nTotal: 1.781,14\nVencimento: 31/02/2026').due,'');
 assert.equal(test.billFields('Fornecedor: Filial\nTotal: 12,00\nTotal: 178,14'),null);
 console.log('32 exportações, bloqueio de permissão e revisão de documento OK')
})().catch(e=>{console.error(e);process.exit(1)})