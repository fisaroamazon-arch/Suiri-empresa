import assert from 'node:assert/strict';
import fs from 'node:fs';
import {setImmediate} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
import {como, criarBanco} from './test-db.mjs';

const codigo = fs.readFileSync('app-realtime.js', 'utf8');

function aparelho(usuario, empresa, painel = false) {
    const dom = new JSDOM('', {url: 'https://suiri.test', runScripts: 'outside-only', pretendToBeVisual: true});
    const win = dom.window;
    const chamadas = [];
    const canais = [];
    const removidos = [];
    const timers = new Map();
    const intervalos = new Map();
    let proximoTimer = 0;
    let online = true;
    let oculta = false;
    Object.defineProperty(win.navigator, 'onLine', {get: () => online});
    Object.defineProperty(win.document, 'hidden', {get: () => oculta});
    Object.assign(win, {
        setTimeout(fn) { timers.set(++proximoTimer, fn); return proximoTimer; },
        clearTimeout(id) { timers.delete(id); },
        setInterval(fn) { intervalos.set(++proximoTimer, fn); return proximoTimer; },
        clearInterval(id) { intervalos.delete(id); },
        usuarioAtual: {id: usuario},
        empresaAtualId: empresa,
        suiriTelaAtual: painel ? 'painel' : 'operacao',
        cacheTarefas: [],
        cliente: {
            channel(nome, opcoes) {
                const bindings = [];
                const canal = {
                    nome, opcoes, bindings,
                    on(tipo, filtro, receber) { bindings.push({tipo, filtro, receber}); return this; },
                    subscribe(informar) { this.informar = informar; return this; }
                };
                canais.push(canal);
                return canal;
            },
            async removeChannel(canal) { removidos.push(canal); }
        },
        carregarTarefas(opcoes) { chamadas.push(['tarefas', opcoes.atualizarHistorico, opcoes.atualizarPainel]); },
        carregarStatusPonto() { chamadas.push(['ponto']); },
        carregarAvisos() { chamadas.push(['mural']); },
        carregarPainelAoVivo() { chamadas.push(['painel']); },
        atualizarNotificacoesSuiri(grupos) { chamadas.push(['notificacoes', ...grupos]); }
    });
    win.eval(codigo);
    win.suiriRealtime.iniciar();
    const emitir = (tabela, nova, canal = canais[0], event = 'UPDATE') => canal.bindings
        .find(({filtro}) => filtro.table === tabela && filtro.event === event).receber({new: nova});
    const chamada = nome => chamadas.filter(([area]) => area === nome);
    return {
        win, dom, chamadas, chamada, canais, removidos, emitir,
        async flush() {
            for (const [id, fn] of [...timers]) { timers.delete(id); fn(); }
            await setImmediate();
        },
        verificar() { intervalos.forEach(fn => fn()); },
        rede(valor) { online = valor; if (valor) win.dispatchEvent(new win.Event('online')); },
        ocultar(valor) { oculta = valor; win.document.dispatchEvent(new win.Event('visibilitychange')); }
    };
}

const adm = aparelho('adm', 'empresa-a', true);
const funcionario = aparelho('funcionario', 'empresa-a');
try {
    for (const app of [adm, funcionario]) {
        const [dados, remocoes] = app.canais;
        assert.equal(dados.bindings.length, 16);
        assert.ok(dados.bindings.every(({filtro}) => filtro.filter === 'empresa_id=eq.empresa-a' && filtro.event !== 'DELETE'));
        assert.equal(remocoes.nome, 'suiri-remocoes:empresa-a');
        assert.equal(remocoes.opcoes.config.private, true);
        dados.informar('SUBSCRIBED');
        remocoes.informar('SUBSCRIBED');
        await app.flush();
        assert.equal(app.chamada('tarefas').length, 1);
        assert.equal(app.chamada('ponto').length, 1);
        app.chamadas.length = 0;
    }
    for (const [tabela, grupos] of [
        ['itens_comprados', ['compras','revisaoGestao','revisaoPessoal']],
        ['pedidos_compra', ['pedidos']], ['contas_pagar', ['vencimentos','atrasos','pagamentos']]
    ]) {
        adm.emitir(tabela,{empresa_id:'empresa-externa'});
        await adm.flush();
        assert.equal(adm.chamadas.length,0);
        adm.emitir(tabela,{empresa_id:'empresa-a'});
        await adm.flush();
        assert.deepEqual(adm.chamadas,[['notificacoes', ...grupos]]);
        adm.chamadas.length = 0;
    }
    funcionario.emitir('tarefas',{id:'nova',empresa_id:'empresa-a',status:'pendente'},undefined,'INSERT');
    await funcionario.flush();
    assert.deepEqual(funcionario.chamada('notificacoes'),[['notificacoes','novasTarefas','inicio']]);
    funcionario.chamadas.length=0;
    const tarefa = {id: '1', empresa_id: 'empresa-a', assumido_por: 'funcionario', status: 'em_andamento', hora_inicio: 'inicio', subitens: []};
    for (const app of [adm, funcionario]) {
        app.win.cacheTarefas = [tarefa];
        app.emitir('tarefas', {...tarefa, subitens: [{id: 'a', concluido: true}]});
        app.emitir('tarefas', {...tarefa, subitens: [{id: 'a', concluido: true}, {id: 'b'}]});
        await app.flush();
        assert.deepEqual(app.chamada('tarefas'), [['tarefas', false, false]]);
        assert.equal(app.chamada('mural').length, 0);
        assert.equal(app.chamada('ponto').length, 0);
        assert.equal(app.chamada('notificacoes').length, 0);
    }
    assert.equal(adm.chamada('painel').length, 1);
    assert.equal(funcionario.chamada('painel').length, 0);

    adm.chamadas.length = funcionario.chamadas.length = 0;
    const ponto = {empresa_id: 'empresa-a', perfil_id: 'funcionario'};
    adm.emitir('livro_ponto', ponto);
    funcionario.emitir('livro_ponto', ponto);
    await adm.flush();
    await funcionario.flush();
    assert.deepEqual(adm.chamadas, [['notificacoes', 'ponto'], ['painel']]);
    assert.deepEqual(funcionario.chamadas, [['ponto'], ['notificacoes', 'ponto']]);

    adm.chamadas.length = 0;
    adm.emitir('avisos', {empresa_id: 'empresa-externa'});
    await adm.flush();
    assert.deepEqual(adm.chamadas, []);
    let concluirTarefas;
    const rotina = adm.win.carregarTarefas;
    adm.win.carregarTarefas = opcoes => {
        rotina(opcoes);
        return new Promise(resolve => { concluirTarefas = resolve; });
    };
    adm.emitir('tarefas', {...tarefa, status: 'concluida', hora_fim: 'fim'});
    await adm.flush();
    adm.emitir('avisos', {empresa_id: 'empresa-a'});
    await adm.flush();
    assert.deepEqual(adm.chamadas, [['tarefas', true, false], ['notificacoes', 'fim']]);
    concluirTarefas();
    await setImmediate();
    await adm.flush();
    assert.deepEqual(adm.chamadas.slice(2), [['painel'], ['mural'], ['notificacoes', 'mural']]);
    adm.win.carregarTarefas = rotina;

    adm.chamadas.length = 0;
    adm.ocultar(true);
    adm.emitir('avisos', {empresa_id: 'empresa-a'});
    await adm.flush();
    assert.equal(adm.chamadas.length, 0);
    adm.ocultar(false);
    await adm.flush();
    assert.equal(adm.chamada('painel').length, 1);

    adm.chamadas.length = 0;
    adm.rede(false);
    adm.canais[0].informar('CHANNEL_ERROR');
    adm.verificar();
    await adm.flush();
    assert.equal(adm.chamadas.length, 0);
    adm.rede(true);
    adm.canais[0].informar('SUBSCRIBED');
    await adm.flush();
    assert.equal(adm.chamada('tarefas').length, 1);
    adm.chamadas.length = 0;
    adm.canais[1].bindings[0].receber({payload: {}});
    await adm.flush();
    assert.equal(adm.chamada('mural').length, 1);
    assert.equal(adm.chamada('painel').length, 1);
    adm.chamadas.length = 0;

    const atualizacoes=[];
    adm.win.suiriTelaAtual='gestao';
    adm.win.podeSuiri=()=>true;
    adm.win.carregarContasPagar=()=>atualizacoes.push('contas');
    adm.win.carregarFechamentoCaixaAtual=()=>atualizacoes.push('caixa');
    adm.emitir('contas_pagar',{empresa_id:'empresa-a'});
    adm.emitir('fechamento_caixa',{empresa_id:'empresa-a'});
    await adm.flush();
    assert.deepEqual(atualizacoes,['contas','caixa']);
    const campo=adm.win.document.createElement('input');
    adm.win.document.body.append(campo); campo.focus();
    adm.emitir('contas_pagar',{empresa_id:'empresa-a'});
    await adm.flush();
    assert.equal(atualizacoes.length,2);
    campo.blur();await adm.flush();
    assert.equal(atualizacoes.length,3);
    adm.win.suiriTelaAtual='perfil';
    adm.win.renderizarPainelPerfilCompleto=()=>atualizacoes.push('perfil');
    adm.emitir('vales',{empresa_id:'empresa-a'});
    await adm.flush();assert.equal(atualizacoes.at(-1),'perfil');
    adm.win.suiriTelaAtual='painel';
    adm.chamadas.length=0;
    const canaisAntigos = [...adm.canais];
    adm.win.usuarioAtual = {id: 'outra-conta'};
    adm.win.empresaAtualId = 'empresa-b';
    adm.win.suiriRealtime.iniciar();
    assert.deepEqual(adm.removidos, canaisAntigos);
    adm.emitir('avisos', {empresa_id: 'empresa-a'}, canaisAntigos[0]);
    canaisAntigos[1].bindings[0].receber({payload: {}});
    canaisAntigos[0].informar('SUBSCRIBED');
    await adm.flush();
    assert.deepEqual(adm.chamadas, []);
    adm.verificar();
    await adm.flush();
    assert.equal(adm.chamada('tarefas').length, 1);
    console.log('Realtime: dois aparelhos, atualizações por área, fila, pausa, reconexão, remoções e troca de sessão passaram.');
} finally {
    for (const app of [adm, funcionario]) {
        app.win.suiriRealtime.parar();
        app.dom.window.close();
    }
}

const sql = fs.readFileSync('banco/24_REALTIME_OPERACIONAL.sql', 'utf8');
for (const tipo of ['uuid', 'bigint']) {
    const db = await criarBanco(tipo);
    try {
        await db.exec(`
            create schema realtime;
            create table realtime.messages (topic text, event text, payload jsonb, private boolean, extension text default 'broadcast');
            alter table realtime.messages enable row level security;
            grant usage on schema realtime to authenticated;
            grant select, insert on realtime.messages to authenticated;
            create function realtime.topic() returns text language sql stable as $$
                select current_setting('realtime.topic', true)
            $$;
            create function realtime.send(jsonb,text,text,boolean) returns void language sql as $$
                insert into realtime.messages(payload,event,topic,private) values ($1,$2,$3,$4)
            $$;
        `);
        await db.exec(sql);
        await db.exec(sql);
        async function cadastrar(cnpj) {
            const uid = crypto.randomUUID();
            await db.query('insert into auth.users(id) values($1)', [uid]);
            await como(db, uid, 'select suiri_vincular_empresa($1,$2,$3)', [cnpj, 'Usuário', JSON.stringify({nome_fantasia:'Empresa'})]);
            const {rows: [perfil]} = await db.query('select empresa_id from perfis where id=$1', [uid]);
            return {uid, empresa: perfil.empresa_id};
        }
        const dono = await cadastrar('19131243000197');
        const externo = await cadastrar('00000000000191');
        const {rows: [aviso]} = await como(db, dono.uid,
            "insert into avisos(empresa_id,titulo,criado_por) values($1,'Mensagem',$2) returning id",
            [dono.empresa,dono.uid]);
        await como(db, dono.uid,'delete from avisos where id=$1',[aviso.id]);
        const topico = 'suiri-remocoes:' + dono.empresa;
        await db.query("select set_config('realtime.topic',$1,false)", [topico]);
        const {rows} = await como(db, dono.uid, 'select topic,event,payload,private from realtime.messages');
        assert.deepEqual(rows, [{topic:topico,event:'remocao',payload:{},private:true}]);
        assert.equal((await como(db, externo.uid,'select * from realtime.messages')).rows.length, 0);
        await assert.rejects(() => como(db, dono.uid,
            "insert into realtime.messages(topic,event,payload,private) values($1,'remocao','{}',true)",[topico]),
            {code:'42501'});
        console.log(`Realtime no banco (${tipo}): sinal sem dados, acesso por empresa e bloqueio de envio pelo cliente passaram.`);
    } finally {
        await db.close();
    }
}
