import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';

const dom = new JSDOM('<main id="tela-app"><button id="suiri-trocar-usuario"><span id="suiri-foto-usuario"></span></button></main>', {
    url: 'https://suiri.test/',
    runScripts: 'outside-only'
});
const win = dom.window;
const el = id => win.document.getElementById(id);
const dialogo = () => el('suiri-quiosque');
const lista = () => [...el('suiri-contas-aparelho').children];
const submit = () => el('suiri-quiosque-form').onsubmit({preventDefault(){}, submitter:el('suiri-quiosque-form').querySelector('[type="submit"]')});
const atual = {id:'atual', email:'atual@example.test'};
const lembrada = {id:'lembrada', email:'lembrada@example.test'};
const nova = {id:'nova', email:'nova@example.test'};
const equipe = [
    {id:'atual', nome:'Ana'},
    {id:'lembrada', nome:'Bruno', setor:'Produção', avatar_url:'https://suiri.test/bruno.png'},
    {id:'nova', nome:'Carla', setor:'Caixa'}
];
let trocas = 0;
let recargas = 0;
let trocasFalham = true;
let eventoAuth;
let inicializacoes = 0;
let empresaVerificada = 'empresa';
let vinculoAtivo = true;
let autenticacaoFalha = false;
let verificarEquipe = async () => ({data:equipe, error:null});
let tentativas = [];

win.HTMLDialogElement.prototype.showModal = function() { this.setAttribute('open', ''); };
win.HTMLDialogElement.prototype.close = function() {
    this.removeAttribute('open');
    this.dispatchEvent(new win.Event('close'));
};
Object.assign(win, {
    usuarioAtual: atual,
    perfilAtual: {nome:'Ana'},
    empresaAtualId: 'empresa',
    inicializacaoSuiri: null,
    cliente: {
        rpc: name => {
            assert.equal(name, 'suiri_equipe_basica');
            return verificarEquipe();
        },
        auth: {
            onAuthStateChange: fn => { eventoAuth = fn; },
            getSession: async () => ({data:{session:{user:atual}}, error:null}),
            setSession: async () => {
                trocas++;
                assert.equal(win.document.body.classList.contains('suiri-sessao-transicao'), true);
                assert.equal(win.suiriConfirmandoTroca, true);
                if (trocasFalham) return {error:{message:'Falha ao persistir sessão'}};
                eventoAuth('SIGNED_IN', {user:nova});
                return {data:{user:nova},error:null};
            }
        }
    },
    SUPABASE_URL: 'https://suiri.test',
    SUPABASE_KEY: 'mock',
    iniciarAppSeguro: async () => {},
    iniciarApp: async () => { inicializacoes++; },
    recarregarTeste: () => { recargas++; },
    suiriExecutar: async (_, fn) => fn(),
    supabase: {
        createClient: (_, __, options) => {
            assert.equal(options.auth.persistSession, false);
            let vinculo;
            return {
                auth: {
                    signInWithPassword: async ({email, password}) => {
                        tentativas.push(email);
                        if (autenticacaoFalha) throw new Error('Conexão interrompida');
                        if (password !== 'correta') return {error:{message:'Credenciais inválidas'}};
                        const user = email === nova.email ? nova : lembrada;
                        vinculo = {empresa_id:empresaVerificada, usuario_id:user.id};
                        return {data:{user,session:{access_token:'a',refresh_token:'b'}},error:null};
                    }
                },
                rpc: async nome => {
                    assert.equal(nome, 'suiri_acesso_empresa_v1');
                    return {data:vinculoAtivo ? vinculo : null, error:null};
                }
            };
        }
    }
});
win.localStorage.setItem('suiri-quiosque:empresa', JSON.stringify([
    lembrada, {id:'excluida', email:'excluida@example.test', nome:'Demitida'}
]));
win.localStorage.setItem('suiri-quiosque:outra', JSON.stringify([{id:'externa', email:'fora@example.test'}]));

try {
    const core = fs.readFileSync(new URL('../app-core.js', import.meta.url), 'utf8');
    // Carrega o tratamento real das sessões e substitui apenas a navegação do navegador.
    const trechoSessao = core.slice(core.indexOf('let sessaoSuiriRecarregando'), core.indexOf('// ------------------ EVENTOS DE INICIALIZAÇÃO'));
    win.eval(trechoSessao.replace('window.location.reload();', 'window.recarregarTeste();'));
    win.eval(fs.readFileSync(new URL('../app-interface.js', import.meta.url), 'utf8'));
    await el('suiri-trocar-usuario').onclick();
    assert.deepEqual(lista().map(botao => botao.querySelector('strong').textContent), ['Bruno','Carla']);
    assert.match(el('suiri-quiosque-atual').textContent, /AnaConta atual/);
    assert.equal(el('suiri-quiosque-atual').querySelector('button'), null);
    assert.equal(lista()[0].querySelector('img').getAttribute('loading'), 'lazy');
    lista()[0].querySelector('img').dispatchEvent(new win.Event('error'));
    assert.equal(lista()[0].querySelector('.suiri-quiosque-avatar').textContent, 'B');
    assert.doesNotMatch(dialogo().textContent, /excluida|Demitida|example\.test/);
    assert.deepEqual(JSON.parse(win.localStorage.getItem('suiri-quiosque:empresa')), [lembrada]);

    const busca = el('suiri-quiosque-busca');
    const buscar = texto => { busca.value = texto; busca.dispatchEvent(new win.Event('input')); };
    buscar('bruno producao');
    assert.deepEqual(lista().map(botao => botao.hidden), [false, true]);
    buscar('desconhecido');
    assert.equal(el('suiri-quiosque-sem-resultados').hidden, false);
    buscar('');
    assert.equal(el('suiri-quiosque-sem-resultados').hidden, true);

    lista()[0].click();
    assert.equal(el('suiri-quiosque-equipe').hidden, true);
    assert.equal(el('suiri-quiosque-form').hidden, false);
    assert.equal(el('suiri-quiosque-email-grupo').hidden, true);
    assert.equal(win.document.activeElement, el('suiri-quiosque-senha'));
    el('suiri-quiosque-senha').value = 'temporária';
    el('suiri-quiosque-mostrar-senha').click();
    assert.equal(el('suiri-quiosque-senha').type, 'text');
    el('suiri-quiosque-voltar').click();
    assert.equal(el('suiri-quiosque-senha').type, 'password');
    assert.equal(el('suiri-quiosque-senha').value, '');
    assert.equal(win.document.activeElement, lista()[0]);
    lista()[0].click();
    el('suiri-quiosque-senha').value = 'errada';
    await submit();
    assert.equal(tentativas.at(-1), lembrada.email);
    assert.equal(win.usuarioAtual, atual);
    assert.equal(trocas, 0);
    assert.equal(el('tela-app').classList.contains('oculto'), false);

    el('suiri-quiosque-voltar').click();
    lista()[1].click();
    assert.equal(el('suiri-quiosque-email-grupo').hidden, false);
    assert.equal(win.document.activeElement, el('suiri-quiosque-email'));
    el('suiri-quiosque-email').value = lembrada.email;
    el('suiri-quiosque-senha').value = 'correta';
    await submit();
    assert.equal(trocas, 0);
    assert.equal(win.usuarioAtual, atual);

    el('suiri-quiosque-email').value = nova.email;
    el('suiri-quiosque-senha').value = 'correta';
    empresaVerificada = 'outra';
    await submit();
    assert.equal(trocas, 0);

    el('suiri-quiosque-senha').value = 'correta';
    empresaVerificada = 'empresa';
    vinculoAtivo = false;
    await submit();
    assert.equal(trocas, 0);
    assert.match(el('suiri-quiosque-status').textContent, /vínculo ativo/);
    vinculoAtivo = true;
    autenticacaoFalha = true;
    el('suiri-quiosque-senha').value = 'correta';
    await submit();
    assert.equal(trocas, 0);
    assert.match(el('suiri-quiosque-status').textContent, /conexão/);
    autenticacaoFalha = false;
    el('suiri-quiosque-senha').value = 'correta';
    await submit();
    assert.equal(trocas, 1);
    assert.equal(recargas, 0);
    assert.equal(win.usuarioAtual, atual);
    assert.equal(win.suiriConfirmandoTroca, false);
    assert.equal(win.document.body.classList.contains('suiri-sessao-transicao'), false);

    el('suiri-quiosque-senha').value = 'correta';
    trocasFalham = false;
    await submit();
    assert.equal(trocas, 2);
    assert.equal(inicializacoes, 0);
    assert.equal(recargas, 1);
    assert.equal(win.usuarioAtual, null);
    assert.equal(win.empresaAtualId, null);
    assert.equal(dialogo().open, false);
    assert.equal(win.document.body.classList.contains('suiri-sessao-transicao'), true);
    assert.deepEqual(JSON.parse(win.localStorage.getItem('suiri-quiosque:empresa')), [lembrada,nova]);

    // Refaz a inicialização para verificar a lista na conta que entrou após o recarregamento.
    win.usuarioAtual = nova;
    win.perfilAtual = {nome:'Carla'};
    win.empresaAtualId = 'empresa';
    win.document.body.classList.remove('suiri-sessao-transicao');
    verificarEquipe = async () => ({data:[equipe[2]],error:null});
    await el('suiri-trocar-usuario').onclick();
    assert.equal(lista().length, 0);
    assert.match(el('suiri-quiosque-status').textContent, /Nenhuma outra conta/);
    assert.deepEqual(JSON.parse(win.localStorage.getItem('suiri-quiosque:empresa')), [nova]);
    dialogo().close();
    verificarEquipe = async () => ({error:{message:'Falha na consulta'}});
    await el('suiri-trocar-usuario').onclick();
    assert.equal(el('suiri-quiosque-repetir').hidden, false);
    verificarEquipe = async () => ({data:equipe,error:null});
    await el('suiri-quiosque-repetir').onclick();
    assert.equal(el('suiri-quiosque-repetir').hidden, true);
    assert.equal(lista().length, 2);
    dialogo().close();
    Object.defineProperty(win.navigator, 'onLine', {value:false});
    await el('suiri-trocar-usuario').onclick();
    assert.equal(lista().length, 0);
    assert.match(el('suiri-quiosque-status').textContent, /internet/);
    console.log('Quiosque: fotos, busca, navegação, conexão, vínculo ativo e troca segura de sessão passaram.');
} finally {
    win.close();
}

for (const [evento, sessao] of [['SIGNED_IN', {user:nova}], ['SIGNED_OUT', null]]) {
    const outraAba = new JSDOM('<main id="tela-app">Dados da conta anterior</main>', {
        url:'https://suiri.test/', runScripts:'outside-only'
    }).window;
    let notificar;
    let recarregou = false;
    try {
        Object.assign(outraAba, {
            usuarioAtual:atual,
            perfilAtual:{is_admin:true},
            empresaAtualId:'empresa',
            cliente:{auth:{onAuthStateChange: fn => { notificar = fn; }}},
            recarregarTeste:() => { recarregou = true; }
        });
        const core = fs.readFileSync(new URL('../app-core.js', import.meta.url), 'utf8');
        const trecho = core.slice(core.indexOf('let sessaoSuiriRecarregando'),
            core.indexOf('// ------------------ EVENTOS DE INICIALIZAÇÃO'));
        outraAba.eval(trecho.replace('window.location.reload();', 'window.recarregarTeste();'));
        notificar(evento, sessao);
        assert.equal(recarregou, true);
        assert.equal(outraAba.usuarioAtual, null);
        assert.equal(outraAba.document.body.classList.contains('suiri-sessao-transicao'), true);
    } finally {
        outraAba.close();
    }
}
console.log('Sessão em outra aba: mudança de conta e saída cobrem a interface antes da recarga: OK');
