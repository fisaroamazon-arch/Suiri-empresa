import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setImmediate} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
import {como, criarBanco} from './test-db.mjs';

const ler = caminho => readFileSync(caminho, 'utf8');
const fev = (dia, hora) => '2020-02-' + dia + 'T' + hora + ':00-03:00';
const virada = '2020-01-31T22:00:00-03:00';

let exemplo;
for (const tipo of ['uuid', 'bigint']) {
    const banco = await criarBanco(tipo);
    try {
        for (const nome of ['06_PONTUACAO_TAREFAS','09_CONFIGURACAO_MODULOS','10_RANKING_POR_EMPRESA',
            '11_VINCULOS_E_ACESSO_POR_EMPRESA','12_DEPENDENCIAS_MODULOS','15_EXECUCAO_E_EDICAO_DE_TAREFAS',
            '18_PROGRESSO_DAS_TAREFAS','19_CONFIGURACAO_RECOMPENSAS','20_MOMENTOS_DE_DESCANSO',
            '25_PONTUACAO_POR_JORNADA','30_DESEMPENHO_INDIVIDUAL',
            '32_JORNADA_E_DESCANSO_INDIVIDUAL','32_JORNADA_E_DESCANSO_INDIVIDUAL']) {
            await banco.exec(ler('banco/' + nome + '.sql'));
        }

        async function pessoa(cnpj, nome) {
            const id = crypto.randomUUID();
            await banco.query('insert into auth.users(id) values ($1)', [id]);
            const {rows: [res]} = await como(banco,id,'select suiri_vincular_empresa($1,$2,$3) as acesso',
                [cnpj,nome,JSON.stringify({nome_fantasia:'Empresa de teste'})]);
            return {id, empresa:res.acesso.empresa_id};
        }
        const admin = await pessoa('19131243000197', 'Admin');
        const eu = await pessoa('19131243000197', 'Colaboradora');
        const externo = await pessoa('00000000000191','Externo');
        await banco.exec("update suiri_private.vigencia_pontos_jornada set desde='2020-01-20T12:00:00-03:00'");
        await banco.exec("set suiri.interno = 'sim'");
        await banco.exec('alter table livro_ponto disable trigger suiri_zz_proteger_descansos');
        const ponto = (p, dia, entrada, saida, pausas, status = 'presente') => banco.query(`
            insert into livro_ponto(empresa_id,perfil_id,data_registro,status_turno,horario_entrada,horario_saida,suiri_descansos)
            values($1,$2,$3,$4,$5,$6,$7)`, [p.empresa,p.id,dia,status,entrada,saida,JSON.stringify(pausas)]);
        await ponto(eu,'2020-01-31',virada,fev('01','02:00'),[{inicio:fev('01','00:30'),fim:fev('01','01:00')}]);
        await ponto(eu,'2020-02-02',fev('02','08:00'),fev('02','12:00'),[
            {inicio:fev('02','09:00'),fim:fev('02','09:30')},{inicio:fev('02','09:20'),fim:fev('02','10:00')}
        ],'aguardando_aprovacao_diaria');
        await ponto(eu,'2020-02-03',fev('03','08:00'),null,[{inicio:fev('03','09:00'),fim:fev('03','09:20')},{inicio:fev('03','12:00'),fim:null}]);
        await ponto(admin,'2020-02-03',fev('03','08:00'),fev('03','18:00'),[]);
        await ponto(externo,'2020-02-03',fev('03','08:00'),fev('03','14:00'),[]);
        await banco.exec('alter table livro_ponto enable trigger suiri_zz_proteger_descansos');

        async function atividade(p, inicio, fim) {
            const execucao = crypto.randomUUID();
            await banco.query(`
                insert into suiri_private.atividade_pontos(empresa_id,perfil_id,execucao,inicio,fim)
                values($1,$2,$3,$4,$5)`, [p.empresa,p.id,execucao,inicio,fim]);
            return execucao;
        }
        const primeira = await atividade(eu, '2020-01-31T23:00:00-03:00', fev('01','01:30'));
        const segunda = await atividade(eu, fev('01','01:00'), fev('01','02:00'));
        await atividade(eu, fev('02','08:15'), fev('02','09:45'));
        await atividade(eu, fev('02','09:30'), fev('02','10:30'));
        await atividade(eu, fev('03','08:30'), fev('03','09:30'));
        await atividade(admin, fev('03','08:00'), fev('03','18:00'));
        async function concluir(p, titulo, momento, campos) {
            await banco.query(`
                insert into suiri_historico_tarefas(empresa_id,tarefa_id,concluida_em,registro)
                values($1,$2,$3,$4)`, [p.empresa,crypto.randomUUID(),momento,JSON.stringify({titulo, ...campos})]);
        }
        await concluir(eu, 'Preparar salão', fev('01','01:30'), {assumido_por:eu.id,suiri_execucao_pontos:primeira});
        await concluir(admin,'Apoiar fechamento',fev('01','02:00'),{assumido_por:admin.id,ajudantes:[eu.id],suiri_execucao_pontos:segunda});
        await concluir(admin,'Outra tarefa da equipe',fev('04','12:00'),{assumido_por:admin.id});
        await concluir(admin,'Concluir conferência',fev('04','09:00'),{assumido_por:admin.id,suiri_finalizado_por:eu.id});
        await concluir(externo,'Outra empresa',fev('04','12:00'),{assumido_por:eu.id});
        await concluir(eu,'Executada no sistema antigo','2020-01-06T10:00:00-03:00',{
            assumido_por:eu.id,hora_inicio:'2020-01-06T09:00:00-03:00',hora_fim:'2020-01-06T10:00:00-03:00'
        });
        await banco.exec('reset suiri.interno');
        async function desempenho(pessoa, mes) {
            return (await como(banco, pessoa.id, 'select suiri_meu_desempenho_v1($1) as desempenho',[mes])).rows[0].desempenho;
        }
        const dados = await desempenho(eu,'2020-02-01');
        assert.equal(dados.mes,'2020-02');
        assert.equal(dados.segundos_trabalhados, 16200);
        assert.equal(dados.segundos_descanso, 6600);
        assert.equal(dados.turno_em_andamento, false);
        assert.equal(dados.segundos_em_tarefas, 12300);
        assert.equal(dados.turnos_abertos,1);
        assert.equal(dados.turnos.length,2);
        assert.equal(dados.turnos[0].descanso,3600);
        assert.equal(dados.turnos[0].status,'aguardando_aprovacao_diaria');
        assert.deepEqual(dados.tarefas.map(t=>[t.titulo,t.participacao,t.segundos]), [
            ['Concluir conferência','finalizou',null],['Apoiar fechamento','ajudante',3600],['Preparar salão','responsavel',3600]
        ]);
        exemplo = dados;
        const janeiro = await desempenho(eu,'2020-01-31');
        assert.equal(janeiro.segundos_trabalhados,7200);
        assert.equal(janeiro.segundos_em_tarefas,3600);
        assert.equal(janeiro.tarefas[0].tempo_anterior.hora_inicio,'2020-01-06T09:00:00-03:00');
        assert.equal((await desempenho(eu,'2019-12-01')).segundos_em_tarefas,null);
        const dadosExternos = await desempenho(externo,'2020-02-01');
        assert.equal(dadosExternos.segundos_trabalhados,21600);
        assert.equal(dadosExternos.segundos_descanso,0);
        assert.equal((await desempenho(externo,'2020-03-01')).segundos_descanso,null);

        await banco.exec('begin');
        try {
            const {rows: [relogio]} = await banco.query(`
                select now()::text as agora, current_date::text as dia,
                    date_trunc('month', now())::date::text as mes,
                    extract(epoch from now() - greatest(date_trunc('day', now()), now() - interval '30 minutes'))::int as intervalo
            `);
            const inicio = new Date(new Date(relogio.agora).getTime() - relogio.intervalo * 1000 + 1000);
            const pausa = new Date(inicio.getTime() + 10 * 60 * 1000);
            if (relogio.intervalo > 601) {
                await banco.exec("set local suiri.interno = 'sim'");
                await banco.exec('alter table livro_ponto disable trigger suiri_zz_proteger_descansos');
                await ponto(eu,relogio.dia,inicio.toISOString(),null,[{inicio:pausa.toISOString(),fim:null}]);
                const emAndamento = await desempenho(eu,relogio.mes);
                assert.equal(emAndamento.turno_em_andamento,true);
                assert.equal(emAndamento.turnos_abertos,1);
                assert.equal(emAndamento.turnos.length,0);
                assert.equal(emAndamento.segundos_trabalhados,600);
                assert.ok(Math.abs(emAndamento.segundos_descanso - (relogio.intervalo - 601)) <= 1);
            }
        } finally {
            await banco.exec('rollback');
        }

        await banco.exec('begin');
        try {
            const {rows:[noite]} = await banco.query(`
                select (current_date - 1)::text as dia, date_trunc('month', now())::date::text as mes,
                    (current_date::timestamp - interval '20 minutes')::text as entrada,
                    (current_date::timestamp - interval '10 minutes')::text as descanso,
                    case when extract(day from current_date) = 1 then 0 else 600 end as trabalho,
                    extract(epoch from now() - greatest(date_trunc('month', now()),
                        (current_date::timestamp - interval '10 minutes')::timestamptz))::int as pausa
            `);
            await banco.exec("set local suiri.interno = 'sim'");
            await banco.exec('alter table livro_ponto disable trigger suiri_zz_proteger_descansos');
            await ponto(eu,noite.dia,noite.entrada,null,[{inicio:noite.descanso,fim:null}]);
            const atravessouMeiaNoite = await desempenho(eu,noite.mes);
            assert.equal(atravessouMeiaNoite.turno_em_andamento,true);
            assert.equal(atravessouMeiaNoite.segundos_trabalhados,noite.trabalho);
            assert.ok(Math.abs(atravessouMeiaNoite.segundos_descanso - noite.pausa) <= 1);
        } finally {
            await banco.exec('rollback');
        }
        await banco.query('update suiri_private.vinculos_empresa set ativo=false where usuario_id=$1',[eu.id]);
        assert.equal(await desempenho(eu,'2020-02-01'),null);
        await banco.exec('set role anon');
        await assert.rejects(banco.query("select suiri_meu_desempenho_v1('2020-02-01')"),{code:'42501'});
        console.log('Desempenho (' + tipo + '): jornada líquida, virada de mês, pausas, sobreposição, autoria e isolamento passaram.');
    } finally {
        await banco.close();
    }
}

const dom = new JSDOM(ler('index.html'),{url:'https://suiri.test',runScripts:'outside-only',pretendToBeVisual:true});
const win = dom.window;
const doc = win.document;
const el = id => doc.getElementById(id);
doc.body.insertAdjacentHTML('beforeend',`<div id="suiri-ranking-ajustes"><input type="checkbox" id="suiri-ranking-habilitado">
    <p id="suiri-ranking-config-status"></p></div>`);
win.HTMLDialogElement.prototype.showModal = function() { this.open = true; };
win.HTMLDialogElement.prototype.close = function() { this.open = false; this.dispatchEvent(new win.Event('close')); };
win.perfilAtual = {is_admin:false};
win.empresaAtualId = 'empresa-qa';
win.usuarioAtual = {id:'pessoa-qa'};
const agora = new Date();
const mesAtual = new Intl.DateTimeFormat('sv-SE', {year:'numeric',month:'2-digit',timeZone:'America/Sao_Paulo'}).format(agora);
const consultasMes = [];
win.cliente = {rpc: async (nome, args) => {
    if (nome === 'suiri_modulos_v2') return {data:[{modulo:'ranking', habilitado:false}]};
    const mes = args.p_mes.slice(0, 7);
    consultasMes.push(mes);
    return {data:{...exemplo, mes, turno_em_andamento:mes === mesAtual,
        tarefas:mes === mesAtual ? [
            {titulo:'Conferir estoque hoje', concluida_em:agora.toISOString(), participacao:'responsavel', segundos:1200},
            ...exemplo.tarefas
        ] : exemplo.tarefas}};
}};
win.eval(ler('app-ranking.js'));
await win.suiriAtualizarRanking();
assert.equal(el('suiri-menu-ranking').lastElementChild.textContent,'Meu desempenho');
win.suiriAbrirRanking();
await setImmediate();
assert.equal(el('suiri-desempenho').open,true);
assert.equal(el('suiri-ranking').hidden,true);
assert.equal(el('suiri-desempenho-jornada').textContent,'4 h 30 min');
assert.equal(el('suiri-desempenho-atividade').textContent,'3 h 25 min');
assert.equal(el('suiri-desempenho-descanso').textContent,'1 h 50 min');
assert.match(el('suiri-desempenho-nota').textContent,/turno em andamento/);
assert.match(el('suiri-desempenho-periodo').textContent,/^De 01\//);
assert.match(el('suiri-desempenho-tarefas').textContent,/Conferir estoque hoje/);
assert.doesNotMatch(el('suiri-desempenho-tarefas').textContent,/Preparar salão/);
doc.querySelector('[data-periodo-tarefas="mes"]').click();
assert.match(el('suiri-desempenho-tarefas').textContent,/Preparar salão/);
assert.equal(consultasMes.length,1);
assert.match(el('suiri-desempenho-turnos').textContent,/Aprovação pendente/);
const antes = el('suiri-desempenho-mes').value;
el('suiri-desempenho-anterior').click();
await setImmediate();
assert.ok(el('suiri-desempenho-mes').value < antes);
assert.equal(el('suiri-desempenho-filtro').hidden,true);
assert.match(el('suiri-desempenho-tarefas').textContent,/Preparar salão/);
assert.doesNotMatch(el('suiri-desempenho-tarefas').textContent,/Conferir estoque hoje/);
el('suiri-desempenho-fechar').click();
assert.equal(el('suiri-desempenho').open,false);
win.close();
console.log('Desempenho no navegador: janela, jornada, tarefas, mês anterior e modo sem ranking passaram.');
