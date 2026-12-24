import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readFileSync} from 'node:fs';
const {window:w}=new JSDOM(readFileSync('index.html','utf8'),{runScripts:'outside-only',url:'https://teste.invalid'});
w.eval(readFileSync('app-central.js','utf8'));
const {intervalo,concluidas,tempoFechado}=w.suiriCentral;
const json=v=>JSON.parse(JSON.stringify(v));
assert.deepEqual(json(intervalo('semana','2026-12-19')),{inicio:'2026-12-14',fim:'2026-12-19'});
assert.deepEqual(json(intervalo('mes','2026-12-19')),{inicio:'2026-12-01',fim:'2026-12-19'});
const f={inicio:'2026-12-19',fim:'2026-12-19'};
const t={id:'m1',titulo:'Missão teste',assumido_por:'a',ajudantes:['b'],hora_fim:'2026-12-19T20:00:00Z'};
assert.equal(concluidas([t],[{registro:t,concluida_em:t.hora_fim}],f,'b').length,1);
assert.equal(concluidas([t],[],f,'c').length,0);
assert.equal(concluidas([{...t,hora_fim:'2026-12-20T02:59:59Z'}],[],f).length,1);
assert.equal(concluidas([{...t,hora_fim:'2026-12-20T03:00:00Z'}],[],f).length,0);
assert.equal(tempoFechado({horario_entrada:'2026-12-19T01:00:00Z',horario_saida:'2026-12-19T10:00:00Z',suiri_descansos:[{inicio:'2026-12-19T04:00:00Z',fim:'2026-12-19T05:00:00Z'},{inicio:'2026-12-19T04:30:00Z',fim:'2026-12-19T05:30:00Z'}]},f),5.5*3600000);
assert.equal(tempoFechado({horario_entrada:'2026-12-19T10:00:00Z'},f),0);
w.usuarioAtual={id:'a'};w.empresaAtualId='empresa-a';w.perfilAtual={suiri_participa_missoes:true};w.podeSuiri=()=>false;
const consultas=[];
w.cliente={from(t){const q={t,filters:[]};for(const k of ['select','eq','gte','lt','lte','in','order'])q[k]=(...args)=>{q.filters.push([k,...args]);return q;};return q;}};
w.todosRegistrosSuiri=async q=>{consultas.push(q);return {data:[],error:null};};
w.suiriCentral.carregar(true);
await new Promise(r=>setTimeout(r,250));
assert.equal(consultas.length,0,'Missões não consulta os indicadores da Central');
w.document.querySelector('#conteudo-central').classList.remove('oculto');
w.suiriCentral.abrirSecao('resumo');
await new Promise(r=>setTimeout(r,250));
assert.equal(w.document.querySelector('#suiri-central-visoes').hidden,true);
assert.equal(consultas.some(q=>q.t==='contas_pagar'),false);
assert.ok(consultas.every(q=>q.filters.some(f=>f[0]==='eq'&&f[1]==='empresa_id'&&f[2]==='empresa-a')));
assert.ok(consultas.filter(q=>q.t==='livro_ponto').every(q=>q.filters.some(f=>f[0]==='eq'&&f[1]==='perfil_id'&&f[2]==='a')));
assert.match(w.document.querySelector('#suiri-central-dados').textContent,/Missões concluídas/);
const rotas=[];w.alternarTelas=(...a)=>rotas.push(a);
[...w.document.querySelectorAll('#suiri-central-dados button')].find(b=>b.textContent.includes('Pendentes')).click();
assert.deepEqual(rotas[0],['operacao']);
w.suiriCentral.abrirSecao('avisos');
assert.equal(w.document.querySelector('#central-secao-avisos').hidden,false);
assert.equal(w.document.querySelector('#central-secao-resumo').hidden,true);
w.suiriCentral.abrirSecao('solicitacoes');
assert.equal(w.document.querySelector('#central-secao-solicitacoes').hidden,false);
w.suiriCentral.limpar();
assert.equal(w.document.querySelector('#suiri-central-dados').textContent,'');
assert.equal(w.document.querySelector('#suiri-central').hidden,true);

// Um prazo com pausa e um turno que passa da meia-noite não vencem antecipadamente.
const agora=Date.parse('2026-12-24T00:40:00-03:00');
w.Date.now=()=>agora;
w.perfilAtual={is_admin:true};
w.podeSuiri=()=>true;
const emCurso={status:'em_andamento',assumido_por:'b',hora_inicio:'2026-12-23T23:15:00-03:00'};
const tarefas=[
  {...emCurso,id:'1',suiri_prazo_execucao:new Date(agora-1000).toISOString()},
  {...emCurso,id:'2',suiri_prazo_execucao:new Date(agora-1000).toISOString(),suiri_pausa_total_ms:9000},
  {...emCurso,id:'3',suiri_prazo_execucao:new Date(agora-1000).toISOString(),suiri_pausa_inicio:'2026-12-24T00:30:00-03:00'},
  {...emCurso,id:'4',suiri_inicio_previsto:'23:00:00',horario_limite_alerta:'01:30:00'},
  {...emCurso,id:'5',suiri_inicio_previsto:'23:00:00',horario_limite_alerta:'00:05:00'},
  {id:'6',status:'pendente',horario_limite_alerta:'00:01:00'}
];
w.todosRegistrosSuiri=async q=>({data:q.t==='tarefas'&&q.filters.some(f=>f[0]==='in')?tarefas:[],error:null});
w.suiriCentral.abrirSecao('resumo');
await new Promise(r=>setTimeout(r,250));
const indicador=nome=>[...w.document.querySelectorAll('.central-vivo button')].find(b=>b.textContent.includes(nome));
assert.equal(indicador('Atrasadas').querySelector('strong').textContent,'2');
let selecao;
w.filtroTurno={porSituacao:(nome,aceita)=>{selecao=tarefas.filter(aceita).map(t=>t.id);}};
indicador('Atrasadas').click();assert.deepEqual(selecao,['1','5']);
indicador('Pendentes').click();assert.deepEqual(selecao,['6']);
indicador('Em execução').click();assert.equal(selecao.length,5);
let filtrou=0;
w.filtrarContasHojeGestao=()=>filtrou++;
indicador('Contas vencidas').click();assert.equal(filtrou,1);assert.deepEqual(rotas.at(-1),['gestao','pagar']);
w.podeSuiri=()=>false;
indicador('Contas vencidas').click();assert.equal(filtrou,1);
w.suiriCentral.limpar();
console.log('Central: prazo, virada do dia, pausas, atalhos e perda de acesso passaram.');
w.close();
console.log('Central: calendário, deduplicação, pausas, limites, escopo e limpeza de sessão passaram.');
