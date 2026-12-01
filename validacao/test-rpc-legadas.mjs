import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

const db = new PGlite();
try {
    const migracao = await readFile(new URL('../banco/08_PROTECAO_RPC_LEGADAS.sql', import.meta.url), 'utf8');
    await db.exec(`
        create role anon;
        create role authenticated;
        create function public.apagar_empresa_completa(uuid) returns int
            language sql security definer set search_path = '' as 'select 1';
        create function public.excluir_propria_empresa(uuid) returns int
            language sql security definer set search_path = '' as 'select 1';
        create function public.suiri_excluir_empresa(text) returns int
            language sql set search_path = '' as 'select 1';
        grant execute on function public.excluir_propria_empresa(uuid) to authenticated;
        revoke all on function public.suiri_excluir_empresa(text) from public;
        grant execute on function public.suiri_excluir_empresa(text) to authenticated;
    `);
    await db.exec(migracao);
    await db.exec(migracao);

    for (const assinatura of ['public.apagar_empresa_completa(uuid)', 'public.excluir_propria_empresa(uuid)']) {
        const {rows: [acesso]} = await db.query(`
            select has_function_privilege('anon', $1, 'EXECUTE') as anon,
                   has_function_privilege('authenticated', $1, 'EXECUTE') as autenticado
        `, [assinatura]);
        assert.deepEqual(acesso, {anon: false, autenticado: false});
    }
    const {rows: [atual]} = await db.query(`
        select has_function_privilege('anon', 'public.suiri_excluir_empresa(text)', 'EXECUTE') as anon,
               has_function_privilege('authenticated', 'public.suiri_excluir_empresa(text)', 'EXECUTE') as autenticado
    `);
    assert.deepEqual(atual, {anon: false, autenticado: true});
    console.log('RPCs legadas sem acesso público e contrato atual preservado: PASS');
} finally {
    await db.close();
}
