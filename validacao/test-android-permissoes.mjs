import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setImmediate} from 'node:timers/promises';
import {JSDOM} from 'jsdom';

const html = readFileSync('index.html', 'utf8');
const ler = arquivo => readFileSync(arquivo, 'utf8');
const pagina = () => new JSDOM(html, {url: 'https://suiri.test', runScripts: 'outside-only'});
const dom = pagina();
const win = dom.window;
const el = seletor => win.document.querySelector(seletor);
const ajustes = [];
const pedidos = [];
const canceladas = [];
let avisos = 0;
const estado = {notificacoes: 'pendentes', localizacao: 'aproximada', localizacaoLigada: false, camera: false};
Object.defineProperty(win.navigator, 'onLine', {value: false});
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
    testNotification(id) {
        avisos++;
        win.suiriResultadoNativo(id, true);
    },
    clearNotifications() {},
    cancelNotificationCategory: tipo => canceladas.push(tipo)
};
win.eval(ler('android/android-web.js'));
el('#config-visual').showModal();
el('#config-visual > button:last-child').click();
const painel = el('#suiri-android-permissoes');
assert.equal(painel.open, true);
assert.equal(el('[data-estado="notificacoes"]').textContent, 'Aguardando permissão');
assert.equal(el('[data-estado="localizacao"]').textContent, 'Desligada no aparelho');
assert.equal(el('[data-teste]').disabled, true);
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
assert.equal(el('[data-teste]').disabled, false);
el('[data-teste]').click();
await setImmediate();
assert.equal(avisos, 1);
assert.match(painel.querySelector('[role="status"]').textContent, /bandeja do Android/);

estado.notificacoes = 'bloqueadas';
win.dispatchEvent(new win.Event('suiri-android-permissoes'));
assert.equal(el('[data-estado="notificacoes"]').textContent, 'Bloqueadas nos ajustes');
assert.equal(el('[data-teste]').disabled, true);
el('[data-ajustes-notificacoes]').click();
assert.deepEqual(ajustes, ['localizacao', 'notificacoes']);
painel.close();

win.document.body.insertAdjacentHTML('beforeend', '<div id="conteudo-configuracoes"></div>');
win.usuarioAtual = {id: 'pessoa'};
win.empresaAtualId = 'empresa';
win.perfilAtual = {};
win.localStorage.setItem('suiri-alertas:empresa:pessoa', JSON.stringify({preferencias: {
    mural: {ativa: true, janela: true}
}}));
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
win.close();

const navegador = pagina();
navegador.window.eval(ler('android/android-web.js'));
assert.equal(navegador.window.document.querySelector('#suiri-android-permissoes'), null);
navegador.window.close();
console.log('Android: permissões, ajustes do aparelho, aviso de teste e preferências por conta passaram.');
