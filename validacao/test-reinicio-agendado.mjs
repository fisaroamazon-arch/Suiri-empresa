import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

const sql = await readFile(new URL('../banco/07_REINICIO_PROGRAMADO.sql', import.meta.url), 'utf8');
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
    } finally {
        await banco.close();
    }
}
console.log('Reinício programado: horário exato, separação por empresa e compatibilidade de tipos: PASS');
