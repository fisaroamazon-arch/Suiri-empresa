import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {como, criarBanco} from './test-db.mjs';

for (const tipo of ['uuid','bigint']) {
    const db = await criarBanco(tipo);
    try {
        for (const arquivo of ['06_PONTUACAO_TAREFAS','09_CONFIGURACAO_MODULOS','10_RANKING_POR_EMPRESA','11_VINCULOS_E_ACESSO_POR_EMPRESA',
            '37_FECHAMENTO_DE_PAGAMENTO','37_FECHAMENTO_DE_PAGAMENTO']) {
            await db.exec(readFileSync('banco/' + arquivo + '.sql','utf8'));
        }
        async function membro(cnpj, nome) {
            const id = crypto.randomUUID();
            await db.query('insert into auth.users(id) values ($1)',[id]);
            const {rows:[r]} = await como(db,id,'select suiri_vincular_empresa($1,$2,$3) as acesso',
                [cnpj,nome,JSON.stringify({nome_fantasia:'Empresa de teste'})]);
            return {id,empresa:r.acesso.empresa_id};
        }
        const admin = await membro('19131243000197','Administradora');
        const equipe = await membro('19131243000197','Pessoa mensalista');
        const fora = await membro('00000000000191','Outra empresa');
        await db.exec("set suiri.interno = 'sim'");
        await db.query('update perfis set salario_base=2000 where id=$1',[equipe.id]);
        for (const [data,valor,pago] of [['2026-10-04',10,false],['2026-10-05',100,false],
            ['2026-10-20',50,true],['2026-11-04',120,false],['2026-11-05',40,false]]) {
            await db.query('insert into vales(empresa_id,perfil_id,data_vale,valor,pago) values($1,$2,$3,$4,$5)',
                [equipe.empresa,equipe.id,data,valor,pago]);
        }
        for (const [data,valor] of [['2026-10-04',5],['2026-10-05',13.5],['2026-11-04',9],['2026-11-05',4]]) {
            await db.query(`insert into itens_comprados(empresa_id,perfil_id,data_compra,descricao_item,valor_unitario,valor_final)
                values($1,$2,$3,'Consumo de teste',$4,$4)`,[equipe.empresa,equipe.id,data,valor]);
        }
        const consulta = async (quem,inicio,fim,previa = null,lancar = false) => (
            await como(db,quem.id,'select suiri_fechar_pagamento_v1($1,$2,$3,$4,$5) as resumo',
                [equipe.id,inicio,fim,previa,lancar])
        ).rows[0].resumo;
        const de = '2026-10-05';
        const ate = '2026-11-04';
        await assert.rejects(() => consulta(fora,de,ate),{code:'42501'});
        await assert.rejects(() => consulta(equipe,de,ate),{code:'42501'});
        const previaAntiga = await consulta(admin,de,ate);
        assert.equal(previaAntiga.fechado,false);
        assert.equal(previaAntiga.total_vales,220);
        assert.equal(previaAntiga.total_consumo,22.5);
        assert.equal(previaAntiga.liquido,1757.5);
        assert.equal((await db.query('select * from contas_pagar')).rows.length,0);
        await db.query("update public.vales set valor=121 where data_vale='2026-11-04'");
        await assert.rejects(() => consulta(admin,de,ate,previaAntiga.previa,true),{code:'40001'});
        const previa = await consulta(admin,de,ate);
        const fechado = await consulta(admin,de,ate,previa.previa,true);
        assert.equal(fechado.conta_lancada,true);
        assert.deepEqual(await consulta(admin,de,ate,previa.previa,true),fechado);
        const contas = (await db.query('select status,valor from contas_pagar')).rows;
        assert.deepEqual(contas.map(c=>[c.status,Number(c.valor)]),[['pago',1756.5]]);
        assert.deepEqual((await db.query('select data_vale::text as dia from vales where not pago order by data_vale')).rows,
            [{dia:'2026-10-04'},{dia:'2026-11-05'}]);
        assert.equal((await db.query('select id from itens_comprados where suiri_fechamento_pagamento is not null')).rows.length,2);
        await assert.rejects(() => consulta(admin,'2026-11-03','2026-12-03'),{code:'23P01'});

        const outroPeriodo = await consulta(admin,'2026-11-05','2026-12-04');
        assert.equal(outroPeriodo.liquido,1956);
        const semConta = await consulta(admin,'2026-11-05','2026-12-04',outroPeriodo.previa);
        assert.equal(semConta.fechado,true);
        assert.equal(semConta.conta_lancada,false);
        assert.equal((await db.query('select * from contas_pagar')).rows.length,1);
        console.log(`Pagamento (${tipo}): intervalo entre meses, prévia, quitação seletiva, despesa opcional, isolamento e reenvio passaram.`);
    } finally {
        await db.close();
    }
}
