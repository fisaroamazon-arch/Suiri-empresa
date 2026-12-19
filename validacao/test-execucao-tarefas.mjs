import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {como, criarBanco} from './test-db.mjs';

const sql = nome => readFileSync(new URL('../banco/' + nome + '.sql', import.meta.url), 'utf8');
const migracao = sql('15_EXECUCAO_E_EDICAO_DE_TAREFAS');

const regrasExecucao = readFileSync('supabase/migrations/20261219154809_execucao_missoes_por_participante.sql', 'utf8');

for (const tipo of ['uuid', 'bigint']) {
    const db = await criarBanco(tipo);
    try {
        // A versão em uso tem ajudantes JSONB. Instalações antigas usam uuid[].
        if (tipo === 'uuid') await db.exec(`
            alter table tarefas alter column ajudantes drop default,
                alter column ajudantes type jsonb using to_jsonb(ajudantes),
                alter column ajudantes set default '[]'::jsonb;
        `);
        await db.exec(sql('06_PONTUACAO_TAREFAS'));
        await db.exec("create schema cron; create function cron.schedule(text,text,text) returns integer language sql as 'select 1';");
        await db.exec(sql('07_REINICIO_PROGRAMADO').replace('create extension if not exists pg_cron;', ''));
        await db.exec(migracao);
        await db.exec(migracao);
        await db.exec(sql('27_AGENDA_DE_ROTINAS'));
        await db.exec(regrasExecucao);
        await db.exec(regrasExecucao);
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

        const unir = async (usuario, execucao, responsavel = colaborador) =>
            (await como(db, usuario, 'select suiri_unir_tarefa_v1($1,$2,$3) as ok',
                [tarefa, execucao, responsavel])).rows[0].ok;
        const rejeitar = pedido => assert.rejects(pedido, {code:'42501'});
        await rejeitar(concluir(tarefa, admin));
        await iniciar(tarefa, colaborador);
        const original = await obter();
        await rejeitar(iniciar(tarefa, admin));
        await rejeitar(concluir(tarefa, admin));
        await rejeitar(como(db, admin, "update tarefas set status='pendente',assumido_por=null,hora_inicio=null where id=$1", [tarefa]));
        await rejeitar(acao(admin, 'pausar'));
        await rejeitar(acao(admin, 'iniciar_item', 'a'));
        await rejeitar(acao(admin, 'concluir_item', 'a'));
        await rejeitar(como(db, admin, "update tarefas set subitens='[]' where id=$1", [tarefa]));
        assert.equal(await unir(externo, original.suiri_execucao_pontos), false);
        assert.equal(await unir(admin, crypto.randomUUID()), false, 'Recusa uma entrada offline desatualizada');
        assert.equal(await unir(admin, original.suiri_execucao_pontos, ajudante), false);
        assert.deepEqual((await obter()).ajudantes, []);
        await assert.rejects(concluir(tarefa, colaborador), /Conclua o checklist/);
        await assert.rejects(acao(externo, 'pausar'), {code: '42501'});
        await assert.rejects(acao(ajudante, 'iniciar_item', 'a'), {code: '42501'});
        await assert.rejects(editar(colaborador), {code: '42501'});
        await assert.rejects(editar(externo), {code: '42501'});
        await assert.rejects(editar(admin, {suiri_intervalo_reinicio_dias:31}), {code:'23514'});
        await editar(admin, {suiri_intervalo_reinicio_dias:3});
        assert.equal(await unir(ajudante, original.suiri_execucao_pontos), true);
        assert.equal(await unir(admin, original.suiri_execucao_pontos), true);
        assert.equal(await unir(admin, original.suiri_execucao_pontos), true);
        const compartilhada = await obter();
        assert.deepEqual(compartilhada.ajudantes, [ajudante, admin]);
        assert.equal(compartilhada.assumido_por, colaborador);
        assert.deepEqual(compartilhada.hora_inicio, original.hora_inicio);
        assert.equal(compartilhada.suiri_execucao_pontos, original.suiri_execucao_pontos);
        await rejeitar(acao(admin, 'pausar'));
        await rejeitar(concluir(tarefa, admin));
        await rejeitar(editar(admin, {subitens: []}));
        await rejeitar(editar(admin, {suiri_checklist_obrigatorio: false}));
        await rejeitar(como(db, admin, 'update tarefas set ajudantes=$2 where id=$1',
            [tarefa, tipo === 'uuid' ? '[]' : '{}']));
        await acao(admin, 'iniciar_item', 'b');
        await acao(admin, 'concluir_item', 'b');
        assert.equal((await obter()).subitens[1].feito_por, admin);
        await acao(admin, 'reabrir_item', 'b');

        await acao(ajudante, 'iniciar_item', 'a');
        const inicio = (await obter()).subitens[0].iniciado_em;
        await acao(colaborador, 'pausar');
        await acao(colaborador, 'pausar');
        const pausada = await obter();
        assert.ok(pausada.suiri_pausa_inicio instanceof Date);
        await rejeitar(acao(admin, 'retomar'));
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
        await rejeitar(acao(admin, 'reabrir_item', 'a'));
        await rejeitar(concluir(tarefa, admin));
        await rejeitar(concluir(outra, admin)); // Mesmo sem subtarefas.
        assert.equal((await obter()).status, 'em_andamento');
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

        await iniciar(tarefa, admin);
        await assert.rejects(concluir(tarefa, admin), /Conclua o checklist/);
        await rejeitar(editar(admin, {subitens: []}));
        await rejeitar(como(db, admin, 'update tarefas set suiri_checklist_obrigatorio=false where id=$1', [tarefa]));
        await assert.rejects(como(db, admin, `update tarefas set suiri_checklist_obrigatorio=false,
            subitens='[]',status='concluida',hora_fim=now() where id=$1`, [tarefa]), /checklist/);
        await acao(admin, 'iniciar_item', 'a');
        await acao(admin, 'concluir_item', 'a');
        await concluir(tarefa, admin);
        const finalizada = await obter();
        assert.equal(finalizada.subitens[0].feito_por, admin);
        assert.equal(finalizada.subitens[1].concluido, false);
        assert.equal(finalizada.status, 'concluida');
        await como(db, admin, "update tarefas set status='pendente',hora_inicio=null,hora_fim=null,assumido_por=null where id=$1", [tarefa]);

        // O administrador pode criar e entregar a própria autônoma. A do funcionário vai ao mural.
        const autonoma = async usuario => (await como(db, usuario, `insert into tarefas(titulo,criado_por,
            assumido_por,status,hora_inicio,autonoma,subitens) values ('Avulsa',$1,$1,'em_andamento',now(),true,
            '[{"id":"a","texto":"Verificar","concluido":false}]') returning id`, [usuario])).rows[0].id;
        const doAdmin = await autonoma(admin);
        await assert.rejects(concluir(doAdmin, admin), /checklist/);
        await como(db, admin, "select suiri_acao_tarefa_v1($1,'concluir_item','a')", [doAdmin]);
        await concluir(doAdmin, admin);
        assert.equal((await db.query('select status from tarefas where id=$1', [doAdmin])).rows[0].status, 'concluida');
        const daEquipe = await autonoma(colaborador);
        const entregar = () => como(db, colaborador, "update tarefas set status='aguardando_aprovacao',hora_fim=now() where id=$1",[daEquipe]);
        await assert.rejects(entregar(), /checklist/);
        await como(db, colaborador, "select suiri_acao_tarefa_v1($1,'concluir_item','a')", [daEquipe]);
        await assert.rejects(concluir(daEquipe, colaborador), /aprovação/);
        await entregar();
        await como(db, admin, "update tarefas set status='concluida',autonoma=false,recorrente=true,hora_fim=now() where id=$1",[daEquipe]);
        const homologada = (await db.query('select * from tarefas where id=$1', [daEquipe])).rows[0];
        assert.equal(homologada.assumido_por, colaborador);
        assert.equal(homologada.status, 'concluida');
        assert.equal(homologada.recorrente, true);
        assert.equal((await db.query(`select has_function_privilege('anon',
            'public.suiri_unir_tarefa_v1(text,uuid,uuid)','EXECUTE') as anon`)).rows[0].anon, false);
        console.log(`Missão (${tipo}): responsável, ajudantes, retomada, aprovação e autônoma do administrador passaram.`);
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
