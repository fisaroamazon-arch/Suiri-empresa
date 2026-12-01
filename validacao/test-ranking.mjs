import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {como, criarBanco} from './test-db.mjs';

const db = await criarBanco();
const migracao = readFileSync(new URL('../banco/06_PONTUACAO_TAREFAS.sql', import.meta.url), 'utf8');
await db.exec(migracao);
await db.exec(migracao);

const [admin, responsavel, ajudante, concorrente] = Array.from({length:4}, () => crypto.randomUUID());
for (const [i, id] of [admin, responsavel, ajudante, concorrente].entries()) {
    await db.query('insert into auth.users(id, email) values ($1, $2)', [id, `ranking-${i}@example.com`]);
    await como(db, id, 'select public.suiri_vincular_empresa($1, $2, $3)', [
        id === concorrente ? '00000000000191' : '19131243000197',
        `Pessoa ${i}`,
        JSON.stringify({nome_fantasia:'Empresa de teste'})
    ]);
}

const empresa = (await db.query('select empresa_id from perfis where id=$1', [admin])).rows[0].empresa_id;
async function criarTarefa(autonoma) {
    const {rows:[tarefa]} = await como(db, admin, `
        insert into tarefas(empresa_id, titulo, criado_por, status, autonoma)
        values($1, 'Tarefa de validação', $2, 'pendente', $3) returning id
    `, [empresa, admin, autonoma]);

    for (let i = 0; i < 3; i++) {
        const fim = new Date(Date.now() - (i + 1) * 86400000);
        const inicio = new Date(fim.getTime() - 65 * 60000);
        const registro = {status:'concluida', hora_inicio:inicio.toISOString(), hora_fim:fim.toISOString(),
            ajudantes:[], assumido_por:responsavel};
        await db.query(`
            insert into suiri_historico_tarefas(empresa_id, tarefa_id, concluida_em, registro)
            values($1, $2, $3, $4)
        `, [empresa, tarefa.id, fim.toISOString(), JSON.stringify(registro)]);
    }
    await como(db, responsavel, `
        update tarefas set status='em_andamento', assumido_por=$1, hora_inicio=now() where id=$2
    `, [responsavel, tarefa.id]);
    const {rows:[inicio]} = await db.query('select suiri_tempo_previsto_min from tarefas where id=$1', [tarefa.id]);
    assert.equal(inicio.suiri_tempo_previsto_min, 65);
    return tarefa.id;
}

async function respostaRanking(id) {
    const {rows:[resultado]} = await como(db, id, 'select suiri_campeoes_mes() as ranking');
    return resultado.ranking;
}
const ranking = async id => (await respostaRanking(id)).participantes;

const coletiva = await criarTarefa(false);
await como(db, ajudante, 'update tarefas set ajudantes=array[$1]::uuid[] where id=$2', [ajudante, coletiva]);
const concluir = (id, tarefa) => como(db, id, "update tarefas set status='concluida', hora_fim=now() where id=$1", [tarefa]);
await concluir(responsavel, coletiva);
await concluir(responsavel, coletiva);
assert.deepEqual((await ranking(responsavel)).map(p => p.pontos), [3.25, 3.25, 0]);
assert.equal((await ranking(responsavel)).find(p => p.voce).posicao, 1);
assert.deepEqual((await ranking(concorrente)).map(p => p.pontos), [0]);
await assert.rejects(() => como(db, responsavel, 'select * from suiri_private.pontos_execucao'));
await assert.rejects(() => como(db, responsavel, "update tarefas set status='em_andamento' where id=$1", [coletiva]));
await assert.rejects(() => como(db, responsavel, "update tarefas set status='pendente' where id=$1", [coletiva]));

const autonoma = await criarTarefa(true);
await como(db, admin, "select set_config('request.jwt.claim.sub',$1,false)", [admin]);
await db.exec('alter table tarefas disable trigger suiri_zz_pontuar_tarefa');
await db.query("update tarefas set suiri_prazo_execucao=now() - interval '21 min' where id=$1", [autonoma]);
await db.exec('alter table tarefas enable trigger suiri_zz_pontuar_tarefa');
await como(db, responsavel, "update tarefas set status='aguardando_aprovacao', hora_fim=now() where id=$1", [autonoma]);
const original = (await db.query('select hora_fim from tarefas where id=$1', [autonoma])).rows[0].hora_fim;
assert.deepEqual((await ranking(responsavel)).map(p => p.pontos), [3.25, 3.25, 0]);
await assert.rejects(() => concluir(responsavel, autonoma));
await concluir(admin, autonoma);
assert.deepEqual((await ranking(responsavel)).map(p => p.pontos), [8.75, 3.25, 0]);
assert.deepEqual((await db.query('select hora_fim from tarefas where id=$1', [autonoma])).rows[0].hora_fim, original);
for (const numero of ['09_CONFIGURACAO_MODULOS', '10_RANKING_POR_EMPRESA']) {
    const sql = readFileSync(new URL('../banco/' + numero + '.sql', import.meta.url), 'utf8');
    await db.exec(sql);
    await db.exec(sql);
}
assert.equal((await respostaRanking(responsavel)).habilitado, true);
const configurar = habilitado => como(db, admin, 'select suiri_configurar_modulo_v1($1,$2)', ['ranking', habilitado]);
await configurar(false);
assert.equal((await respostaRanking(responsavel)).habilitado, false);
assert.deepEqual(await ranking(responsavel), []);
const {rows: [privilegios]} = await db.query("select has_function_privilege('authenticated', 'suiri_private.calcular_campeoes_mes()', 'execute') as calculo");
assert.equal(privilegios.calculo, false);
const {rows: [respostaPrivada]} = await como(db, responsavel, 'select suiri_private.campeoes_mes() as ranking');
assert.deepEqual(respostaPrivada.ranking.participantes, []);
assert.equal((await respostaRanking(concorrente)).habilitado, true);
assert.deepEqual((await ranking(concorrente)).map(p => p.pontos), [0]);

const enquantoOculto = await criarTarefa(false);
await concluir(responsavel, enquantoOculto);
assert.deepEqual(await ranking(responsavel), []);
await configurar(true);
assert.deepEqual((await ranking(responsavel)).map(p => p.pontos), [15.25, 3.25, 0]);

for (const arquivo of ['11_VINCULOS_E_ACESSO_POR_EMPRESA', '12_DEPENDENCIAS_MODULOS', '18_PROGRESSO_DAS_TAREFAS']) {
    const sql = readFileSync(new URL('../banco/' + arquivo + '.sql', import.meta.url), 'utf8');
    await db.exec(sql);
    await db.exec(sql);
}
await db.query(`
    insert into suiri_private.pontos_execucao (empresa_id, perfil_id, execucao, fim, pontos_centavos)
    values ($1, $2, gen_random_uuid(), '2020-01-15T12:00:00Z', 1000)
`, [empresa, responsavel]);
assert.equal((await respostaRanking(responsavel)).xp_acumulado, 25.25);
assert.equal((await respostaRanking(ajudante)).xp_acumulado, 3.25);
assert.equal((await respostaRanking(concorrente)).xp_acumulado, 0);
assert.deepEqual((await ranking(responsavel)).map(p => p.pontos), [15.25, 3.25, 0]);
assert.ok((await ranking(responsavel)).every(pessoa => !Object.hasOwn(pessoa, 'xp_acumulado')));
await configurar(false);
assert.equal((await respostaRanking(responsavel)).xp_acumulado, undefined);
await configurar(true);
assert.equal((await respostaRanking(responsavel)).xp_acumulado, 25.25);
await db.query('update suiri_private.vinculos_empresa set ativo = false where usuario_id = $1', [responsavel]);
assert.equal((await respostaRanking(responsavel)).xp_acumulado, undefined);
assert.equal((await db.query(
    "select has_function_privilege('anon', 'public.suiri_campeoes_mes()', 'execute') as permitido"
)).rows[0].permitido, false);

const configuracaoRecompensas = readFileSync(new URL('../banco/19_CONFIGURACAO_RECOMPENSAS.sql', import.meta.url), 'utf8');
await db.exec(configuracaoRecompensas);
await db.exec(configuracaoRecompensas);
const lerRecompensas = async id => (await como(db, id, 'select suiri_recompensas_v1() as regras')).rows[0].regras;
const gravarRecompensas = async (id, versao, configuracao) => (await como(
    db, id, 'select suiri_salvar_recompensas_v1($1,$2) as regras', [versao, JSON.stringify(configuracao)]
)).rows[0].regras;
const regras = {
    modo: 'recompensas', dinheiro: 'solicitacao', centavos_por_100: 500,
    catalogo: [{nome: 'Folga de um turno', tipo: 'folga', pontos: 800}]
};
assert.equal((await lerRecompensas(admin)).versao, 0);
assert.equal(await lerRecompensas(ajudante), null);
await assert.rejects(() => gravarRecompensas(ajudante, 0, regras), {code: '42501'});
await assert.rejects(() => gravarRecompensas(admin, 0, {...regras, centavos_por_100: 0}), {code: '22023'});
await assert.rejects(() => gravarRecompensas(admin, 0, {
    ...regras, catalogo: [{nome: 'Refeição', tipo: 'consumo', pontos: -1}]
}), {code: '22023'});
assert.deepEqual((await gravarRecompensas(admin, 0, regras)).configuracao, regras);
assert.equal((await lerRecompensas(concorrente)).configuracao, null);
await assert.rejects(() => gravarRecompensas(admin, 0, regras), {code: '40001'});
const antesRanking = await respostaRanking(ajudante);
const soRanking = {...regras, modo: 'ranking'};
assert.equal((await gravarRecompensas(admin, 1, soRanking)).versao, 2);
assert.equal((await respostaRanking(ajudante)).xp_acumulado, undefined);
assert.equal((await respostaRanking(ajudante)).somente_ranking, true);
assert.equal((await respostaRanking(concorrente)).xp_acumulado, 0);
assert.deepEqual(await ranking(ajudante), antesRanking.participantes);
assert.deepEqual((await lerRecompensas(admin)).configuracao.catalogo, regras.catalogo);
await gravarRecompensas(admin, 2, {...regras, dinheiro: 'desligado', catalogo: []});
assert.equal((await respostaRanking(ajudante)).xp_acumulado, 3.25);
assert.deepEqual((await lerRecompensas(admin)).configuracao.catalogo, []);
console.log('Recompensas: configuração por empresa, catálogo, permissões, concorrência e modo só ranking passaram.');

await db.close();
console.log('Ranking por empresa: consulta isolada, pontuação preservada e reativação passaram.');
console.log('Ranking: previsão congelada, rateio, conclusão repetida, atraso, aprovação, isolamento e permissões passaram.');
console.log('XP: histórico entre meses, isolamento individual e por empresa, módulo e vínculo ativo passaram.');
