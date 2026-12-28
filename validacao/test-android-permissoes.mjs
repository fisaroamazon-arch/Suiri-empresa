import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setImmediate} from 'node:timers/promises';
import {JSDOM} from 'jsdom';

const html = readFileSync('index.html', 'utf8');
const ler = arquivo => readFileSync(arquivo, 'utf8');
const pagina = () => new JSDOM(html, {url: 'https://suiri.test', runScripts: 'outside-only', pretendToBeVisual: true});
const dom = pagina();
const win = dom.window;
const el = seletor => win.document.querySelector(seletor);
const ajustes = [];
const pedidos = [];
const canceladas = [];
const notificacoes = [];
const compartilhamentos = [];
let avisos = 0;
let online = false;
const estado = {
    notificacoes: 'pendentes', localizacao: 'aproximada', localizacaoLigada: false, camera: false,
    som: 'sistema', podeAtivarSom: true
};
Object.defineProperty(win.navigator, 'onLine', {get: () => online});
win.HTMLDialogElement.prototype.showModal = function() { this.open = true; };
win.HTMLDialogElement.prototype.close = function() { this.open = false; this.dispatchEvent(new win.Event('close')); };
win.SuiriAndroidNative = {
    palette() {},
    ready() {},
    permissionState: () => JSON.stringify(estado),
    requestNotifications: () => assert.fail('O APK atualizado abre o painel nativo.'),
    requestDevicePermission(id, tipo) {
        pedidos.push(tipo);
        if (tipo === 'notificacoes') estado.notificacoes = 'permitidas';
        if (tipo === 'camera') estado.camera = true;
        win.suiriResultadoNativo(id, tipo !== 'localizacao');
    },
    openPermissionSettings: tipo => ajustes.push(tipo),
    useSuiriSound() {
        estado.som = 'suiri';
        estado.podeAtivarSom = false;
        win.dispatchEvent(new win.Event('suiri-android-permissoes'));
    },
    testNotification(id) {
        avisos++;
        win.suiriResultadoNativo(id, true);
    },
    clearNotifications() {},
    shareWhatsApp(id, text) {
        compartilhamentos.push(text);
        win.suiriResultadoNativo(id, true);
    },
    notifyDetails: dados => notificacoes.push(...JSON.parse(dados)),
    cancelNotificationCategory: tipo => canceladas.push(tipo)
};
win.eval(ler('android/android-web.js'));
assert.equal(await win.suiriAndroid.compartilharWhatsApp('Consumo · Água de coco'), true);
assert.deepEqual(compartilhamentos, ['Consumo · Água de coco']);
el('#config-visual').showModal();
el('#config-visual > button:last-child').click();
const painel = el('#suiri-android-permissoes');
assert.equal(painel.open, true);
assert.equal(el('[data-estado="notificacoes"]').textContent, 'Aguardando permissão');
assert.equal(el('[data-estado="localizacao"]').textContent, 'Desligada no aparelho');
assert.equal(el('[data-estado="som"]').textContent, 'Som do sistema');
el('[data-ativar-som]').click();
assert.equal(el('[data-estado="som"]').textContent, 'Som do Suíri');
assert.equal(el('[data-ativar-som]').hidden, true);
assert.equal(el('[data-teste]'), null);
assert.equal(avisos, 0);
el('[data-ajustes-localizacao]').click();
assert.deepEqual(ajustes, ['localizacao']);

estado.localizacaoLigada = true;
win.dispatchEvent(new win.Event('suiri-android-permissoes'));
assert.equal(el('[data-estado="localizacao"]').textContent, 'Aproximada');
assert.equal(el('[data-ajustes-localizacao]').hidden, true);
el('[data-permitir="localizacao"]').click();
await setImmediate();
assert.match(painel.querySelector('[role="status"]').textContent, /ajustes/);
el('[data-permitir="camera"]').click();
await setImmediate();
assert.equal(el('[data-estado="camera"]').textContent, 'Permitida');
el('[data-permitir="notificacoes"]').click();
await setImmediate();
assert.deepEqual(pedidos, ['localizacao', 'camera', 'notificacoes']);
assert.equal(el('[data-estado="notificacoes"]').textContent, 'Permitidas');
assert.equal(el('[data-permitir="notificacoes"]').hidden, true);
assert.match(painel.querySelector('[role="status"]').textContent, /Permissão concedida/);
assert.equal(avisos, 0);

estado.notificacoes = 'bloqueadas';
win.dispatchEvent(new win.Event('suiri-android-permissoes'));
assert.equal(el('[data-estado="notificacoes"]').textContent, 'Bloqueadas nos ajustes');
assert.equal(el('[data-teste]'), null);
assert.equal(avisos, 0);
el('[data-ajustes-notificacoes]').click();
assert.deepEqual(ajustes, ['localizacao', 'notificacoes']);
painel.close();

win.document.body.insertAdjacentHTML('beforeend', '<div id="conteudo-configuracoes"></div>');
el('#tela-app').classList.remove('oculto');
win.usuarioAtual = {id: 'pessoa'};
win.empresaAtualId = 'empresa';
win.perfilAtual = {};
win.localStorage.setItem('suiri-alertas:empresa:pessoa', JSON.stringify({preferencias: {
    mural: {ativa: true, janela: true}
}}));
let contaAtiva;
win.SuiriAndroidNative.bindAlerts = id => contaAtiva = id;
const intervalos = [];
const agendar = win.setInterval.bind(win);
win.setInterval = (f,ms) => { intervalos.push(ms); return agendar(f,ms); };
win.eval(ler('app-notificacoes.js'));
win.iniciarNotificacoesSuiri();
const bandejaMural = el('[data-alerta="mural"] [data-opcao="bandeja"]');
assert.equal(bandejaMural.checked, true, 'As preferências antigas mantêm os avisos na bandeja.');
bandejaMural.click();
assert.deepEqual(canceladas, ['mural']);
assert.equal(el('[data-alerta="mural"] [data-opcao="janela"]').checked, true);
assert.equal(el('[data-alerta="mensagem"] [data-opcao="bandeja"]').checked, true);
win.usuarioAtual = {id: 'outra-pessoa'};
win.iniciarNotificacoesSuiri();
assert.equal(el('[data-alerta="mural"] [data-opcao="bandeja"]').checked, true);
el('#ativar-alertas-android').click();
assert.equal(painel.open, true);
painel.close();

const registros = {};
const consultasAlertas = [];
win.cliente = {
    from(tabela) {
        consultasAlertas.push(tabela);
        return {
            select() { return this; },
            eq() { return this; },
            gte() { return this; },
            order() { return this; },
            then(resolve) { resolve({data: registros[tabela] || []}); }
        };
    },
    async rpc(nome) {
        if (nome === 'suiri_push_registrar_v1') return {data:true};
        if (nome === 'suiri_inteligente_listar_v1') return {data:registros.intel};
        return {data:{itens:[]}};
    }
};
win.todosRegistrosSuiri = consulta => Promise.resolve(consulta);
win.buscarAvisosSuiri = async () => ({data: registros.avisos || [], error: null});
win.podeSuiri = () => false;
win.obterNomeColaborador = () => 'Pessoa de teste';
online = true;
assert.equal(contaAtiva, 'suiri-alertas:empresa:outra-pessoa');
assert.deepEqual(intervalos,[300000,300000]);
estado.notificacoes = "permitidas";
win.SuiriAndroidNative.requestPush = id => win.suiriResultadoNativo(id,{token:'qa', sessao:'qa',instalacao:'qa'});
win.dispatchEvent(new win.Event('online'));
await setImmediate();
assert.ok(win.suiriPushAtivo('tarefaInicio'));
el('#abrir-preferencias-alertas').click();
assert.equal(el('#preferencias-alertas-suiri').open, true);
assert.match(el('[data-alerta="tarefaInicio"] legend').textContent, /minhas tarefas/);
el('[data-alerta="tarefaInicio"] [data-opcao="janela"]').click();
el('#fechar-preferencias-alertas').click();
await win.atualizarNotificacoesSuiri();
registros.tarefas = [{
    id: 'tarefa', titulo: 'Montar a varanda', assumido_por: 'outra-pessoa',
    hora_inicio: '2026-12-02T15:47:00Z'
}, {
    id: 'tarefa-outra', titulo: 'Começo de colega', assumido_por: 'colega', destinado_a: 'outra-pessoa',
    hora_inicio: '2026-12-02T16:47:00Z'
}];
registros.suiri_historico_tarefas = [{
    id: 'fim-proprio', concluida_em: '2026-12-02T17:47:00Z',
    registro: {titulo: 'Conclusão própria', assumido_por: 'colega', suiri_finalizado_por: 'outra-pessoa'}
}, {
    id: 'fim-outro', concluida_em: '2026-12-02T18:47:00Z',
    registro: {titulo: 'Conclusão de colega', assumido_por: 'outra-pessoa', suiri_finalizado_por: 'colega'}
}];
registros.itens_comprados = [{
    id: 'compra', descricao_item: 'Água', perfil_id: 'outra-pessoa',
    data_compra: '2026-12-02', valor_final: 4.5
}];
await win.atualizarNotificacoesSuiri();
const tarefa = notificacoes.find(item => item.id.startsWith('tarefaInicio:'));
assert.equal(tarefa.categoria, 'Tarefas iniciadas');
assert.equal(tarefa.instante, Date.parse('2026-12-02T15:47:00Z'));
assert.equal(tarefa.titulo, 'Pessoa de teste iniciou uma tarefa');
assert.equal(tarefa.detalhe, 'Montar a varanda');
const consumo = notificacoes.find(item => item.id.startsWith('consumo:'));
assert.equal(consumo.instante, 0);
assert.doesNotMatch(consumo.detalhe, /R\$|4,50/);
assert.equal(tarefa.identidade,contaAtiva);
assert.equal(tarefa.chave,'tarefaInicio:tarefa:' + tarefa.instante);
assert.equal(el('#notificacoes-suiri').open, true);
assert.equal(el('#notificacoes-titulo').textContent, 'Novos avisos');
assert.doesNotMatch(el('#alertas-lista').textContent, /Conclusão própria|Água/);
el('#ver-central-alertas').click();
assert.match(el('#alertas-lista').textContent, /Conclusão própria/);
assert.doesNotMatch(el('#alertas-lista').textContent, /Começo de colega|Conclusão de colega/);
assert.ok(notificacoes.some(item => item.id === 'tarefaFim:fim-proprio'));
assert.ok(!notificacoes.some(item => /tarefa-outra|fim-outro/.test(item.id)));
el('#fechar-alertas').click();
assert.match(el('#alertas-lista').textContent, /02\/12\/2026.*12:47/s);
consultasAlertas.length = 0;
registros.tarefas = [];
await win.atualizarNotificacoesSuiri(['inicio']);
assert.deepEqual(consultasAlertas, ['tarefas']);
assert.doesNotMatch(el('#alertas-lista').textContent, /Montar a varanda/);
assert.match(el('#alertas-lista').textContent, /Água/);
assert.match(el('#alertas-lista').textContent, /R\$\s*4,50/);
el('#abrir-alertas').click();
await win.atualizarNotificacoesSuiri();
el('#buscar-alertas').click();
el('#termo-alertas').value='agua';
el('#termo-alertas').dispatchEvent(new win.Event('input'));
assert.equal(win.document.querySelectorAll('.alerta-linha').length,1);
el('#ler-alertas').click();
el('#buscar-alertas').click();
el('[data-filtro-alertas="novas"]').click();
assert.doesNotMatch(el('#alertas-lista').textContent,/Água/);
assert.match(el('#alertas-lista').textContent,/Conclusão própria/);
el('[data-filtro-alertas="acao"]').click();
registros.intel={habilitado:true,alertas:[{id:'ativo',titulo:'Atenção à jornada',nivel:'critico'},
    {id:'fora',titulo:'Fora da lista',nivel:'critico',acao:'dispensar'}]};
await win.atualizarNotificacoesSuiri(['intel-pessoal']);
assert.match(el('#alertas-lista').textContent,/Atenção à jornada/);
assert.doesNotMatch(el('#alertas-lista').textContent,/Fora da lista/);
el('.alerta-leitura').click();
assert.ok(el('.alerta-linha'));
assert.equal(el('.suiri-alerta-novo'),null);
registros.intel.alertas[0].acao='adiar';
registros.intel.alertas[0].adiado_ate=new Date(Date.now()+50000).toISOString();
await win.atualizarNotificacoesSuiri(['intel-pessoal']);
assert.equal(el('.alerta-linha'),null);
assert.equal(notificacoes.filter(i=>i.id===tarefa.id).length,1);
win.close();

const primeiraAbertura = pagina();
const androidNovo = primeiraAbertura.window;
const permissoesIniciais = [];
const consultasVersao = [];
let iniciouPermissoes = false;
androidNovo.HTMLDialogElement.prototype.showModal = function() { this.open = true; };
androidNovo.HTMLDialogElement.prototype.close = function() { this.open = false; };
androidNovo.document.body.insertAdjacentHTML('beforeend', '<details id="suiri-config-conta"><div class="suiri-config-corpo"></div></details>');
androidNovo.SuiriAndroidNative = {
    palette() {},
    ready() {},
    permissionState: () => JSON.stringify({notificacoes:'pendentes', localizacao:'pendente', camera:false}),
    iniciarPermissoes: () => !iniciouPermissoes,
    registrarPermissoesIniciais() { iniciouPermissoes = true; },
    requestDevicePermission(id, tipo) {
        permissoesIniciais.push(tipo);
        androidNovo.suiriResultadoNativo(id, true);
    },
    possuiAtualizacaoOficial: () => true,
    consultarAtualizacao(id, instalar) {
        consultasVersao.push(instalar);
        androidNovo.suiriResultadoNativo(id, {
            estado: instalar ? 'instalador' : 'disponivel', instalada: '4.4.16', disponivel: '4.4.17'
        });
    }
};
androidNovo.eval(ler('android/android-web.js'));
await setImmediate();
assert.deepEqual(permissoesIniciais, ['notificacoes','localizacao','camera']);
assert.equal(iniciouPermissoes, true);
const atualizacaoAndroid = androidNovo.document.querySelector('#suiri-config-conta .suiri-ajuste');
const [buscarAtualizacao, instalarAtualizacao] = atualizacaoAndroid.querySelectorAll('button');
assert.equal(instalarAtualizacao.hidden, true);
buscarAtualizacao.click();
await setImmediate();
assert.equal(instalarAtualizacao.hidden, false);
assert.match(atualizacaoAndroid.textContent, /4\.4\.17 disponível/);
instalarAtualizacao.click();
await setImmediate();
assert.match(atualizacaoAndroid.textContent, /Confirme a atualização na tela do Android/);
assert.deepEqual(consultasVersao, [false,true]);
androidNovo.close();

const navegador = pagina();
navegador.window.eval(ler('android/android-web.js'));
assert.equal(navegador.window.document.querySelector('#suiri-android-permissoes'), null);
navegador.window.close();
console.log('Android: permissões, ajustes do aparelho, ausência do antigo disparo de teste e preferências por conta passaram.');
