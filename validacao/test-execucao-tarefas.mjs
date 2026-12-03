import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {como, criarBanco} from './test-db.mjs';

const sql = nome => readFileSync(new URL('../banco/' + nome + '.sql', import.meta.url), 'utf8');
const migracao = sql('15_EXECUCAO_E_EDICAO_DE_TAREFAS');

for (const tipo of ['uuid', 'bigint']) {
    const db = await criarBanco(tipo);
    try {
        await db.exec(sql('06_PONTUACAO_TAREFAS'));
        await db.exec("create schema cron; create function cron.schedule(text,text,text) returns integer language sql as 'select 1';");
        await db.exec(sql('07_REINICIO_PROGRAMADO').replace('create extension if not exists pg_cron;', ''));
        await db.exec(migracao);
        await db.exec(migracao);
        await db.exec(sql('27_AGENDA_DE_ROTINAS'));
        const [admin, colaborador, ajudante, externo] = Array.from({length: 4}, () => crypto.randomUUID());
        for (const [index, id] of [admin, colaborador, ajudante, externo].entries()) {
            await db.query('insert into auth.users(id) values ($1)', [id]);
            await como(db, id, 'select suiri_vincular_empresa($1,$2,$3)', [
                id === externo ? '00000000000191' : '19131243000197', 'Usuário de teste ' + index, '{"nome_fantasia":"Empresa QA"}'
            ]);
        }
        const registros = await como(db, admin, `
            insert into tarefas (titulo, criado_por, recorrente, subitens) values
            ('Rotina', $1, true, '[{"id":"a","texto":"Limpar","concluido":false},{"id":"b","texto":"Conferir","opcional":true,"concluido":false}]'),
            ('Outra rotina', $1, false, '[]') returning id
        `, [admin]);
        const [tarefa, outra] = registros.rows.map(t => t.id);
        const iniciar = (id, usuario) => como(db, usuario, `update tarefas set status = 'em_andamento',
            hora_inicio = now(), assumido_por = $2 where id = $1`, [id, usuario]);
        const concluir = (id, usuario) => como(db, usuario,
            "update tarefas set status = 'concluida', hora_fim = now() where id = $1", [id]);
        const acao = (usuario, evento, item = null) => como(db, usuario,
            'select suiri_acao_tarefa_v1($1,$2,$3)', [tarefa, evento, item]);
        const obter = async () => (await db.query('select * from tarefas where id = $1', [tarefa])).rows[0];
        const editar = (usuario, dados = {}) => como(db, usuario, 'select suiri_editar_tarefa_v1($1,$2)', [tarefa, JSON.stringify({
            titulo: 'Rotina editada', categoria: 'bonus', prioridade: '2', setor_destinado: 'todos',
            destinado_a: colaborador, instrucao: 'Instrução editada', recorrente: true,
            suiri_inicio_previsto: '08:30', horario_limite_alerta: '11:30', horario_reinicio: '06:30',
            suiri_checklist_obrigatorio: true,
            subitens: [{id: 'a', texto: 'Limpar mesas'}, {id: 'b', texto: 'Conferir', opcional: true}], ...dados
        })]);

        await iniciar(tarefa, colaborador);
        await assert.rejects(concluir(tarefa, colaborador), /Conclua o checklist/);
        await assert.rejects(acao(externo, 'pausar'), {code: '42501'});
        await assert.rejects(acao(ajudante, 'iniciar_item', 'a'), {code: '42501'});
        await assert.rejects(editar(colaborador), {code: '42501'});
        await assert.rejects(editar(externo), {code: '42501'});
        await assert.rejects(editar(admin, {suiri_intervalo_reinicio_dias:31}), {code:'23514'});
        await editar(admin, {suiri_intervalo_reinicio_dias:3});
        await como(db, ajudante, 'update tarefas set ajudantes = array[$2::uuid] where id = $1', [tarefa, ajudante]);

        await acao(ajudante, 'iniciar_item', 'a');
        const inicio = (await obter()).subitens[0].iniciado_em;
        await acao(colaborador, 'pausar');
        await acao(colaborador, 'pausar');
        const pausada = await obter();
        assert.ok(pausada.suiri_pausa_inicio instanceof Date);
        assert.equal(Number(pausada.suiri_pausa_total_ms), 0);
        await assert.rejects(acao(ajudante, 'concluir_item', 'a'), /Retome/);
        await assert.rejects(concluir(tarefa, colaborador), /Retome/);
        await iniciar(outra, colaborador);
        await editar(admin);
        assert.equal((await obter()).subitens[0].iniciado_em, inicio);
        assert.equal((await obter()).suiri_intervalo_reinicio_dias, 3);
        // Avança o relógio da pausa no banco de teste sem aguardar um intervalo real.
        await db.exec(`begin; set local suiri.interno = 'sim';
            update tarefas set suiri_pausa_inicio = suiri_pausa_inicio - interval '10 seconds'
            where suiri_pausa_inicio is not null; commit;`);
        await acao(colaborador, 'retomar');
        const retomada = await obter();
        assert.equal(retomada.suiri_pausa_inicio, null);
        assert.ok(Number(retomada.suiri_pausa_total_ms) >= 10000);
        assert.equal(retomada.suiri_inicio_previsto, '08:30:00');
        assert.equal(retomada.horario_limite_alerta, '11:30:00');
        assert.equal(retomada.titulo, 'Rotina editada');

        await acao(ajudante, 'concluir_item', 'a');
        const item = (await obter()).subitens[0];
        assert.equal(item.feito_por, ajudante);
        assert.ok(Date.parse(item.concluido_em) >= Date.parse(inicio));
        assert.ok(item.duracao_segundos >= 0);
        await assert.rejects(acao(colaborador, 'reabrir_item', 'a'), {code: '42501'});
        await concluir(tarefa, colaborador);
        await db.query(`select suiri_private.reiniciar_rotinas(null,
            (date_trunc('day', now() at time zone 'America/Sao_Paulo') + interval '2 days 12 hours') at time zone 'America/Sao_Paulo')`);
        assert.equal((await obter()).status, 'concluida');
        await db.query(`select suiri_private.reiniciar_rotinas(null,
            (date_trunc('day', now() at time zone 'America/Sao_Paulo') + interval '3 days 12 hours') at time zone 'America/Sao_Paulo')`);
        const reaberta = await obter();
        assert.equal(reaberta.status, 'pendente');
        assert.equal(Number(reaberta.suiri_pausa_total_ms), 0);
        assert.equal(reaberta.subitens[0].iniciado_em, undefined);
        assert.equal(reaberta.subitens[0].concluido_em, undefined);
        assert.equal(reaberta.subitens[1].opcional, true);
        const {rows: [arquivo]} = await db.query('select registro from suiri_historico_tarefas where tarefa_id=$1', [tarefa]);
        assert.equal(arquivo.registro.subitens[0].concluido_em, item.concluido_em);
        assert.equal(arquivo.registro.subitens[1].concluido, false);
        assert.equal((await db.query(`select has_function_privilege('anon',
            'public.suiri_acao_tarefa_v1(text,text,text)','EXECUTE') as anon`)).rows[0].anon, false);

        await como(db, admin, "update tarefas set suiri_checklist_obrigatorio=false, assumido_por=null where id=$1", [tarefa]);
        await iniciar(tarefa, colaborador);
        await acao(colaborador, 'concluir_item', 'b');
        assert.equal((await obter()).subitens[1].duracao_segundos, null);
        await concluir(tarefa, colaborador);
        console.log(`Execução (${tipo}): edição, pausa, cronômetro, checklist, permissões e histórico passaram.`);
    } finally {
        await db.close();
    }
}
