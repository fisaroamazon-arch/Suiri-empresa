import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {como, criarBanco} from './test-db.mjs';

const migracao = readFileSync('banco/26_LIVRE_PONTO_E_CARGOS.sql', 'utf8');
for (const tipo of ['uuid', 'bigint']) {
    const db = await criarBanco(tipo);
    try {
        for (const arquivo of ['02_CONSUMO_APROVACOES', '06_PONTUACAO_TAREFAS', '09_CONFIGURACAO_MODULOS',
            '10_RANKING_POR_EMPRESA', '11_VINCULOS_E_ACESSO_POR_EMPRESA']) {
            await db.exec(readFileSync('banco/' + arquivo + '.sql', 'utf8'));
        }
        const conectar = async (nome, cnpj) => {
            const id = crypto.randomUUID();
            await db.query('insert into auth.users(id) values ($1)', [id]);
            const {rows: [linha]} = await como(db, id, 'select public.suiri_vincular_empresa($1,$2,$3) as vinculo',
                [cnpj, nome, JSON.stringify({nome_fantasia: 'Empresa de teste'})]);
            return {id, empresa: linha.vinculo.empresa_id};
        };
        const cnpj = '19131243000197';
        const admin = await conectar('Administrador', cnpj);
        const membro = await conectar('Funcionário', cnpj);
        const externo = await conectar('Outra empresa', '00000000000191');
        await db.exec(migracao);
        await db.exec(migracao);
        const novo = await conectar('Novo funcionário', cnpj);
        const diretorio = async pessoa => (await como(db, pessoa.id, 'select suiri_equipe_basica() as membros')).rows[0].membros;
        assert.deepEqual((await diretorio(admin)).map(p => p.suiri_livre_ponto), [true, true, true]);
        const ponto = `insert into livro_ponto (empresa_id,perfil_id,data_registro,horario_entrada,status_turno)
            values ($1,$2,current_date,now(),'presente') returning id`;
        const turno = (await como(db, membro.id, ponto, [membro.empresa, membro.id])).rows[0];
        const mudarPonto = 'update perfis set suiri_livre_ponto=$1 where id=$2';
        await assert.rejects(() => como(db, membro.id, mudarPonto, [false, membro.id]));
        assert.equal((await como(db, externo.id, mudarPonto, [false, membro.id])).affectedRows, 0);
        await como(db, admin.id, mudarPonto, [false, membro.id]);
        assert.equal((await diretorio(novo)).find(p => p.id === membro.id).suiri_livre_ponto, false);
        await assert.rejects(() => como(db, membro.id, ponto, [membro.empresa, membro.id]),
            /dispensado de registrar ponto/);
        await como(db, membro.id, 'update livro_ponto set horario_saida=now() where id=$1', [turno.id]);
        assert.ok((await db.query('select horario_saida from livro_ponto where id=$1', [turno.id])).rows[0].horario_saida);
        await como(db, admin.id, mudarPonto, [true, membro.id]);

        const codigo = 'personalizado_' + crypto.randomUUID();
        const criar = 'insert into suiri_cargos (empresa_id,codigo,nome) values ($1,$2,$3)';
        await assert.rejects(() => como(db, membro.id, criar, [admin.empresa, codigo, 'Atendimento']));
        await como(db, admin.id, criar, [admin.empresa, 'socio', 'Sócia administradora']);
        await como(db, admin.id, criar, [admin.empresa, codigo, 'Atendimento']);
        assert.deepEqual((await como(db, externo.id, 'select * from suiri_cargos')).rows, []);
        const atribuir = 'update perfis set suiri_cargo_personalizado=$1 where id=$2';
        await assert.rejects(() => como(db, membro.id, atribuir, [codigo, membro.id]));
        await assert.rejects(() => como(db, externo.id, atribuir, [codigo, externo.id]), {code: '23503'});
        await como(db, admin.id, atribuir, [codigo, membro.id]);
        await como(db, admin.id, 'update suiri_cargos set nome=$1 where codigo=$2', ['Atendimento de salões', codigo]);
        const perfil = (await diretorio(novo)).find(p => p.id === membro.id);
        assert.equal(perfil.suiri_cargo_personalizado, codigo);
        assert.equal(perfil.is_admin, false);
        assert.equal(perfil.is_socio, false);
        assert.equal(perfil.is_gerente, false);
        console.log(`Livre ponto e cargos (${tipo}): padrão, dispensa, saída anterior, RLS e permissões preservadas.`);
    } finally {
        await db.close();
    }
}
