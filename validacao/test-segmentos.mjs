import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {como, criarBanco} from './test-db.mjs';

const ler = nome => readFileSync(new URL('../banco/' + nome + '.sql', import.meta.url), 'utf8');
const migracao = ler('13_MODELOS_E_SETORES_EMPRESA');
const migracaoNavegacao = ler('16_NAVEGACAO_POR_EMPRESA');
const cnpjA = '19131243000197';
const cnpjB = '00000000000191';

for (const tipo of ['uuid', 'bigint']) {
    const db = await criarBanco(tipo);
    const [adminA, membroA, adminB, membroB] = Array.from({length: 4}, () => crypto.randomUUID());
    const rpc = async (uid, sql, args = []) => (await como(db, uid, 'select ' + sql + ' as resposta', args)).rows[0].resposta;
    const vincular = (uid, cnpj, modelo = null) => rpc(uid, 'public.suiri_vincular_empresa($1,$2,$3)', [
        cnpj, 'Pessoa de teste', JSON.stringify({nome_fantasia: 'Empresa de teste', modelo})
    ]);
    const salvar = (uid, codigo, nome) => rpc(uid, 'public.suiri_salvar_setor_empresa_v1($1,$2)', [codigo, nome]);
    const lerSetores = uid => rpc(uid, 'public.suiri_setores_empresa_v1()');
    const setor = (dados, codigo) => dados.setores.find(s => s.codigo === codigo)?.nome;
    const aplicar = (uid, modelo) => rpc(uid, 'public.suiri_aplicar_modelo_empresa_v1($1)', [modelo]);

    try {
        for (const arquivo of ['02_CONSUMO_APROVACOES', '06_PONTUACAO_TAREFAS', '09_CONFIGURACAO_MODULOS',
                               '10_RANKING_POR_EMPRESA', '11_VINCULOS_E_ACESSO_POR_EMPRESA', '12_DEPENDENCIAS_MODULOS']) {
            await db.exec(ler(arquivo));
        }
        for (const uid of [adminA, membroA]) await db.query('insert into auth.users(id) values ($1)', [uid]);
        await vincular(adminA, cnpjA);
        await vincular(membroA, cnpjA);
        await como(db, adminA, "update public.perfis set setor = 'cozinha' where id = $1", [membroA]);
        const {rows: [tarefa]} = await como(db, adminA, `
            insert into public.tarefas (titulo, criado_por, setor_destinado) values ('Rotina antiga', $1, 'lavagem') returning id
        `, [adminA]);

        await db.exec(migracao);
        const antigo = await lerSetores(membroA);
        assert.equal(antigo.modelo, null);
        assert.equal(setor(antigo, 'cozinha'), 'Cozinha');
        assert.equal(setor(antigo, 'lavagem'), 'Lavagem');
        assert.equal((await db.query('select count(*)::integer as total from public.suiri_modelos_segmento')).rows[0].total, 10);
        const {rows: [acesso]} = await db.query(`select
            has_table_privilege('anon', 'public.suiri_modelos_segmento', 'select') as catalogo,
            has_table_privilege('authenticated', 'suiri_private.setores_empresa', 'select') as setores,
            has_function_privilege('authenticated', 'suiri_private.aplicar_modelo_empresa(text,text)', 'EXECUTE') as aplicar`);
        assert.deepEqual(acesso, {catalogo: true, setores: false, aplicar: false});

        // Confirma o mesmo caminho de cadastro do Auth e o cadastro de uma conta preexistente.
        await db.query('insert into auth.users(id, raw_user_meta_data) values ($1,$2)', [adminB, JSON.stringify({
            nome: 'Admin de teste', suiri_cnpj: cnpjB, suiri_empresa: {nome_fantasia: 'Empresa B', modelo: 'mercado'}
        })]);
        await db.query('insert into auth.users(id) values ($1)', [membroB]);
        await vincular(membroB, cnpjB, 'beleza');
        const mercado = await lerSetores(membroB);
        assert.equal(mercado.modelo, 'mercado');
        assert.equal(setor(mercado, 'frente'), 'Caixa e atendimento');
        assert.equal(setor(mercado, 'cozinha'), undefined);
        assert.deepEqual(mercado.ordem_telas, ['operacao', 'gestao', 'relatorios']);

        await assert.rejects(salvar(membroA, 'cozinha', 'Setor indevido'), {code: '42501'});
        await assert.rejects(aplicar(membroB, 'restaurante'), {code: '42501'});
        assert.equal(setor(await salvar(adminA, 'cozinha', 'Produção'), 'cozinha'), 'Produção');
        const ampliado = await salvar(adminA, null, 'Eventos');
        const codigo = ampliado.setores.find(s => s.nome === 'Eventos').codigo;
        await assert.rejects(salvar(adminB, codigo, 'Outro setor'), {code: '22023'});
        await assert.rejects(salvar(adminA, null, 'EVENTOS'), {code: '23505'});
        await como(db, adminA, 'update public.perfis set setor = $1 where id = $2', [codigo, membroA]);

        const restaurante = await aplicar(adminA, 'restaurante');
        assert.equal(restaurante.modelo, 'restaurante');
        assert.equal(setor(restaurante, 'cozinha'), 'Produção');
        assert.equal(setor(restaurante, codigo), 'Eventos');
        assert.equal((await lerSetores(adminB)).modelo, 'mercado');
        await db.exec(migracao);
        assert.equal(setor(await lerSetores(adminA), 'cozinha'), 'Produção');
        assert.equal(setor(await lerSetores(adminA), codigo), 'Eventos');
        assert.equal((await db.query('select setor_destinado from public.tarefas where id = $1', [tarefa.id])).rows[0].setor_destinado, 'lavagem');
        assert.equal((await db.query('select setor from public.perfis where id = $1', [membroA])).rows[0].setor, codigo);
        await db.exec(migracaoNavegacao);
        const navegacao = uid => rpc(uid, 'public.suiri_navegacao_empresa_v1()');
        const salvarAtalhos = (uid, atalhos) =>
            rpc(uid, 'public.suiri_salvar_navegacao_empresa_v1($1)', [JSON.stringify(atalhos)]);
        const ordemA = ['gestao', 'perfil', 'operacao'];
        const ordemB = ['painel', 'operacao', 'perfil'];
        assert.equal((await navegacao(membroA)).atalhos, null);
        assert.equal((await navegacao(membroB)).atalhos, null);
        assert.notEqual((await navegacao(membroA)).empresa_id, (await navegacao(membroB)).empresa_id);
        await assert.rejects(salvarAtalhos(membroA, ordemA), {code: '42501'});
        assert.deepEqual((await salvarAtalhos(adminA, ordemA)).atalhos, ordemA);
        assert.deepEqual((await salvarAtalhos(adminB, ordemB)).atalhos, ordemB);
        assert.deepEqual((await navegacao(membroA)).atalhos, ordemA);
        assert.deepEqual((await navegacao(membroB)).atalhos, ordemB);
        for (const invalida of [[], ['operacao'], ['gestao','perfil'], ['operacao','perfil','admin','admin'],
            ['operacao','perfil',null], ['operacao','perfil','configuracoes'], {atalhos: ordemA}]) {
            await assert.rejects(salvarAtalhos(adminA, invalida), {code: '22023'});
        }
        await aplicar(adminA, 'administrativo');
        await db.exec(migracaoNavegacao);
        assert.deepEqual((await navegacao(adminA)).atalhos, ordemA);
        assert.equal((await salvarAtalhos(adminA, null)).atalhos, null);
        assert.deepEqual((await lerSetores(adminA)).ordem_telas, ['operacao', 'relatorios', 'gestao']);
        assert.deepEqual((await navegacao(adminB)).atalhos, ordemB);
        await db.query('update suiri_private.vinculos_empresa set ativo=false where usuario_id=$1', [adminA]);
        assert.equal(await navegacao(adminA), null);
        await assert.rejects(salvarAtalhos(adminA, ordemA), {code: '42501'});
        const {rows: [acessoNav]} = await db.query(`select
            has_table_privilege('authenticated', 'suiri_private.navegacao_empresa', 'select') as tabela,
            has_function_privilege('anon', 'public.suiri_navegacao_empresa_v1()', 'execute') as ler,
            has_function_privilege('anon', 'public.suiri_salvar_navegacao_empresa_v1(jsonb)', 'execute') as salvar`);
        assert.deepEqual(acessoNav, {tabela: false, ler: false, salvar: false});
        console.log(`Segmentos (${tipo}): catálogo, cadastro, isolamento, setores históricos e atalhos por empresa passaram.`);
    } finally {
        await db.close();
    }
}
