import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

const sql = await readFile(new URL('../banco/07_REINICIO_PROGRAMADO.sql', import.meta.url), 'utf8');
const agenda = await readFile(new URL('../banco/27_AGENDA_DE_ROTINAS.sql', import.meta.url), 'utf8');
const instante = '2024-01-02T04:00:00Z';

for (const [tipoHora, tipoAjudantes] of [['time', 'jsonb'], ['text', 'uuid[]']]) {
    const banco = new PGlite();
    try {
        // PGlite não tem o scheduler. O teste usa o corpo SQL da migração.
        await banco.exec(`
            create role anon;
            create role authenticated;
            create schema cron;
            create schema suiri_private;
            create function cron.schedule(text, text, text) returns integer language sql as 'select 1';
            create function suiri_private.empresa() returns text language sql
                as 'select nullif(current_setting(''qa.empresa'', true), '''')';
            create table public.tarefas (
                id integer primary key,
                empresa_id text,
                status text,
                assumido_por uuid,
                ajudantes ${tipoAjudantes},
                hora_inicio timestamptz,
                hora_fim timestamptz,
                ultimo_reinicio date,
                subitens jsonb,
                recorrente boolean,
                horario_reinicio ${tipoHora}
            );
            insert into public.tarefas
                (id, empresa_id, status, recorrente, horario_reinicio, hora_fim, subitens)
            values (1, 'a', 'concluida', true, '01:00:00', '2024-01-01T14:00:00Z', '[{"concluido":true}]'),
                   (2, 'b', 'concluida', true, '01:00:00', '2024-01-01T14:00:00Z', '[]'),
                   (3, 'a', 'concluida', true, '02:00:00', '2024-01-01T14:00:00Z', '[]');
        `);
        await banco.exec(sql.replace('create extension if not exists pg_cron;', ''));
        const {rows: [antes]} = await banco.query(
            'select suiri_private.reiniciar_rotinas($1, $2) as total',
            ['a', '2024-01-02T03:59:59Z']);
        assert.equal(antes.total, 0);
        const {rows: [noHorario]} = await banco.query(
            'select suiri_private.reiniciar_rotinas($1, $2) as total', ['a', instante]);
        assert.equal(noHorario.total, 1);
        const {rows: tarefas} = await banco.query(
            'select id, status, to_jsonb(ajudantes) as ajudantes, subitens from tarefas order by id');
        assert.deepEqual(tarefas.map(tarefa => tarefa.status), ['pendente', 'concluida', 'concluida']);
        assert.deepEqual(tarefas[0].ajudantes, []);
        assert.equal(tarefas[0].subitens[0].concluido, false);
        const {rows: [repeticao]} = await banco.query(
            'select suiri_private.reiniciar_rotinas($1, $2) as total', ['a', instante]);
        assert.equal(repeticao.total, 0);
        const {rows: [agendado]} = await banco.query(
            'select suiri_private.reiniciar_rotinas(null, $1) as total', [instante]);
        assert.equal(agendado.total, 1);
        await banco.exec(agenda);
        await banco.exec(agenda);
        const reabrir = async (empresa, quando) => (await banco.query(
            'select suiri_private.reiniciar_rotinas($1,$2) as total', [empresa, quando])).rows[0].total;
        await banco.exec(`
            insert into tarefas (id, empresa_id, status, recorrente, horario_reinicio, hora_fim, suiri_intervalo_reinicio_dias)
            values (4,'a','concluida',true,'01:30','2024-01-01T14:00Z',7),
                   (5,'b','concluida',true,'01:00','2024-01-01T14:00Z',2),
                   (6,'a','concluida',true,'01:00','2024-01-02T02:50Z',2),
                   (7,'a','concluida',false,'01:00','2024-01-01T14:00Z',1),
                   (8,'a','concluida',true,'06:45','2024-01-15T14:00Z',30);
        `);
        assert.equal(await reabrir('a', '2024-01-03T03:00:00Z'), 1, 'reabertura após uma falha no dia anterior');
        assert.equal(await reabrir('a', '2024-01-03T03:59:59Z'), 0, 'ainda antes da segunda data local');
        assert.equal(await reabrir('a', '2024-01-03T04:00:00Z'), 1);
        assert.equal(await reabrir('a', '2024-01-08T04:29:59Z'), 0);
        assert.equal(await reabrir('a', '2024-01-08T04:30:00Z'), 1);
        assert.equal(await reabrir('a', '2024-01-08T04:30:00Z'), 0, 'repetição do job');
        assert.equal(await reabrir(null, '2024-01-08T04:30:00Z'), 1, 'a empresa B só reabre no job global');
        assert.equal((await banco.query('select status from tarefas where id=7')).rows[0].status, 'concluida');
        assert.equal(await reabrir('a', '2024-02-14T09:44:59Z'), 0, 'ainda antes da abertura em 30 dias');
        assert.equal(await reabrir('a', '2024-02-14T09:45:00Z'), 1, 'abre no mês seguinte');
        assert.equal(await reabrir('a', '2024-02-14T09:46:00Z'), 0, 'a rotina de 30 dias só reabre uma vez');
        for (const dias of [0,31]) await assert.rejects(() => banco.query(
            'update tarefas set suiri_intervalo_reinicio_dias=$1 where id=7', [dias]), {code:'23514'});
    } finally {
        await banco.close();
    }
}
console.log('Reinício programado: 1 a 30 dias, fuso, recuperação de execução perdida, empresa e compatibilidade: PASS');
