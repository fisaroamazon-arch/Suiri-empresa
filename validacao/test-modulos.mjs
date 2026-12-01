import assert from 'node:assert/strict';
import fs from 'node:fs';
import {criarBanco, como} from './test-db.mjs';

const migracao = fs.readFileSync('banco/09_CONFIGURACAO_MODULOS.sql', 'utf8');
const vincular = (db, id, cnpj) => como(db, id, 'select public.suiri_vincular_empresa($1,$2,$3)', [
    cnpj, 'Pessoa de teste', '{"nome_fantasia":"Empresa de teste"}'
]);
const listar = async (db, pessoa) => (await como(db, pessoa, 'select * from public.suiri_modulos_v1()')).rows;
const configurar = (db, pessoa, modulo, habilitado) => como(db, pessoa,
    'select public.suiri_configurar_modulo_v1($1,$2)', [modulo, habilitado]);

for (const tipo of ['uuid', 'bigint']) {
    const db = await criarBanco(tipo);
    try {
        const [adminA, funcionarioA, adminB, semEmpresa] = Array.from({length: 4}, () => crypto.randomUUID());
        for (const id of [adminA, funcionarioA, adminB, semEmpresa]) {
            await db.query('insert into auth.users(id) values ($1)', [id]);
        }
        await vincular(db, adminA, '19131243000197');
        await vincular(db, funcionarioA, '19131243000197');
        await vincular(db, adminB, '00000000000191');
        await db.exec(migracao);

        assert.deepEqual(await listar(db, semEmpresa), []);
        assert.deepEqual(await listar(db, funcionarioA), [{modulo: 'ranking', habilitado: true}]);
        await assert.rejects(configurar(db, semEmpresa, 'ranking', false), {code: '42501'});
        await assert.rejects(configurar(db, funcionarioA, 'ranking', false), {code: '42501'});
        await assert.rejects(configurar(db, adminA, 'ponto', false), {code: '22023'});
        await assert.rejects(configurar(db, adminA, 'ranking', null), {code: '22023'});
        await assert.rejects(como(db, adminA, 'select * from suiri_private.configuracao_modulos'), {code: '42501'});

        await configurar(db, adminA, 'ranking', false);
        const configuracoes = () => db.query('select * from suiri_private.configuracao_modulos');
        const original = (await configuracoes()).rows;
        assert.equal(original.length, 1);
        assert.equal(original[0].alterado_por, adminA);
        await configurar(db, adminA, 'ranking', false);
        await db.exec(migracao);
        assert.deepEqual((await configuracoes()).rows, original);
        assert.deepEqual(await listar(db, funcionarioA), [{modulo: 'ranking', habilitado: false}]);
        assert.deepEqual(await listar(db, adminB), [{modulo: 'ranking', habilitado: true}]);
        await configurar(db, adminA, 'ranking', true);
        assert.deepEqual(await listar(db, funcionarioA), [{modulo: 'ranking', habilitado: true}]);

        const {rows: [acessoAnon]} = await db.query(`select
            has_function_privilege('anon', 'public.suiri_modulos_v1()', 'execute') as leitura,
            has_function_privilege('anon', 'public.suiri_configurar_modulo_v1(text,boolean)', 'execute') as escrita`);
        assert.deepEqual(acessoAnon, {leitura: false, escrita: false});

        await como(db, adminA, 'update public.perfis set is_admin = true where id = $1', [funcionarioA]);
        await como(db, funcionarioA, 'select public.suiri_excluir_membro($1)', [adminA]);
        assert.equal((await configuracoes()).rows[0].alterado_por, null);
        assert.deepEqual(await listar(db, funcionarioA), [{modulo: 'ranking', habilitado: true}]);

        await configurar(db, adminB, 'ranking', false);
        await como(db, funcionarioA, 'select public.suiri_excluir_empresa($1)', ['EXCLUIR 19131243000197']);
        assert.equal((await configuracoes()).rows.length, 1);
        assert.deepEqual(await listar(db, adminB), [{modulo: 'ranking', habilitado: false}]);
        console.log(`Configuração de módulos (${tipo}): padrão, administração, isolamento e reenvio: PASS`);
    } finally {
        await db.close();
    }
}
