import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {como, criarBanco} from './test-db.mjs';

const ler = nome => readFileSync(new URL('../banco/' + nome + '.sql', import.meta.url), 'utf8');
const migracao = ler('11_VINCULOS_E_ACESSO_POR_EMPRESA');
const cnpjA = '19131243000197';
const cnpjB = '00000000000191';

for (const tipo of ['uuid', 'bigint']) {
    const db = await criarBanco(tipo);
    const [adminA, membro, adminB, novo, semEmpresa] = Array.from({length: 5}, () => crypto.randomUUID());
    const vincular = (usuario, cnpj) => como(db, usuario, 'select public.suiri_vincular_empresa($1,$2,$3)', [
        cnpj, 'Usuário de teste', '{"nome_fantasia":"Empresa de teste"}'
    ]);
    const acesso = async usuario => (await como(db, usuario, 'select public.suiri_acesso_empresa_v1() as acesso')).rows[0].acesso;
    const permissoes = async usuario => (await como(db, usuario, `select
        suiri_private.empresa() as empresa, suiri_private.admin() as admin,
        suiri_private.permissao('financeiro') as financeiro, suiri_private.permissao('ponto') as ponto,
        suiri_private.permissao('fechar_caixa') as caixa`
    )).rows[0];
    const listaModulos = usuario => como(db, usuario, 'select * from public.suiri_modulos_v1()');

    try {
        for (const arquivo of ['02_CONSUMO_APROVACOES', '06_PONTUACAO_TAREFAS', '09_CONFIGURACAO_MODULOS', '10_RANKING_POR_EMPRESA']) {
            await db.exec(ler(arquivo));
        }
        for (const usuario of [adminA, membro, adminB, novo, semEmpresa]) {
            await db.query('insert into auth.users(id) values ($1)', [usuario]);
        }
        await vincular(adminA, cnpjA);
        await vincular(membro, cnpjA);
        await vincular(adminB, cnpjB);
        await como(db, adminA, `update public.perfis set is_gerente = true, permissoes_gerente = array['financeiro'],
            is_socio = true, permissoes_socio = array['ponto'], pode_fechar_caixa = true where id = $1`, [membro]);
        const antigo = await permissoes(membro);
        assert.ok(antigo.empresa);
        assert.deepEqual(antigo, {empresa: antigo.empresa, admin: false, financeiro: true, ponto: true, caixa: true});

        await db.exec(migracao);
        assert.equal((await acesso(membro)).empresa_id, antigo.empresa);
        assert.deepEqual(await permissoes(membro), antigo);
        assert.equal((await como(db, membro, 'select public.suiri_listar_consumos(true) as lista')).rows[0].lista.total, 0);
        assert.equal(await acesso(semEmpresa), null);
        assert.equal((await acesso(adminA)).is_admin, true);
        const empresaB = (await acesso(adminB)).empresa_id;
        assert.notEqual(empresaB, antigo.empresa);

        await vincular(novo, cnpjB);
        assert.equal((await acesso(novo)).empresa_id, empresaB);
        assert.equal((await acesso(novo)).is_admin, false);
        await como(db, adminA, 'update public.perfis set is_gerente = false where id = $1', [membro]);
        assert.deepEqual(await permissoes(membro), {...antigo, financeiro: false});
        await assert.rejects(como(db, membro, 'select * from suiri_private.vinculos_empresa'), {code: '42501'});
        assert.equal((await como(db, membro, 'select id::text as id from public.empresas')).rows[0].id, antigo.empresa);

        // Um segundo vínculo cadastrado pelo servidor não muda a empresa em uso no perfil.
        await db.query(`insert into suiri_private.vinculos_empresa (usuario_id, empresa_id)
            select $1, id from public.empresas where id::text = $2`, [membro, empresaB]);
        assert.equal((await acesso(membro)).empresa_id, antigo.empresa);
        await db.query('update suiri_private.vinculos_empresa set ativo = false where usuario_id = $1 and empresa_id::text = $2', [membro, antigo.empresa]);
        await db.exec(migracao);
        assert.equal(await acesso(membro), null);
        assert.deepEqual(await permissoes(membro), {empresa: null, admin: false, financeiro: false, ponto: false, caixa: false});
        assert.equal((await listaModulos(membro)).rows.length, 0);
        await assert.rejects(como(db, membro, 'select public.suiri_listar_consumos(true)'));
        assert.equal((await como(db, membro, 'select id from public.empresas')).rows.length, 0);
        assert.equal((await como(db, membro, 'select public.suiri_campeoes_mes() as ranking')).rows[0].ranking.habilitado, false);
        assert.equal((await listaModulos(adminB)).rows.length, 1);

        const {rows: [grants]} = await db.query(`select
            has_function_privilege('anon', 'public.suiri_acesso_empresa_v1()', 'execute') as anonimo,
            has_function_privilege('authenticated', 'suiri_private.registrar_vinculo_perfil()', 'execute') as trigger`);
        assert.deepEqual(grants, {anonimo: false, trigger: false});
        await como(db, adminA, 'select public.suiri_excluir_membro($1)', [membro]);
        const {rows: [vinculos]} = await db.query('select count(*)::integer as total from suiri_private.vinculos_empresa where usuario_id = $1', [membro]);
        assert.equal(vinculos.total, 0);
        console.log(`Vínculos (${tipo}): migração, cadastro, permissões, inativação e isolamento: PASS`);
    } finally {
        await db.close();
    }
}
