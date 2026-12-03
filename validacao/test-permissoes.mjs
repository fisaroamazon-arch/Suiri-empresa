import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {criarBanco, como} from './test-db.mjs';

const chaves = ['tarefas','avisos','ponto','inspecao','setores','gestao','compras','contas','fechar_caixa','financeiro','relatorios'];
const migracoes = ['02_CONSUMO_APROVACOES','04_CATEGORIAS_COMPRAS','06_PONTUACAO_TAREFAS',
    '09_CONFIGURACAO_MODULOS','10_RANKING_POR_EMPRESA','11_VINCULOS_E_ACESSO_POR_EMPRESA',
    '12_DEPENDENCIAS_MODULOS','13_MODELOS_E_SETORES_EMPRESA','15_EXECUCAO_E_EDICAO_DE_TAREFAS',
    '17_HORARIOS_DA_EMPRESA','18_PROGRESSO_DAS_TAREFAS','20_MOMENTOS_DE_DESCANSO','23_APROVACOES_E_MURAL',
    '26_LIVRE_PONTO_E_CARGOS','33_PERMISSOES_INDIVIDUAIS', '33_PERMISSOES_INDIVIDUAIS'];

for (const tipo of ['uuid', 'bigint']) {
    const db = await criarBanco(tipo);
    try {
        for (const nome of migracoes) await db.exec(readFileSync('banco/' + nome + '.sql', 'utf8'));

        async function criarPessoa(cnpj, nome) {
            const id = crypto.randomUUID();
            await db.query('insert into auth.users(id) values ($1)', [id]);
            await como(db,id,'select suiri_vincular_empresa($1,$2,$3)',
                [cnpj,nome,JSON.stringify({nome_fantasia:nome,modelo:'restaurante'})]);
            return id;
        }
        const admin = await criarPessoa('19131243000197','Admin');
        const colega = await criarPessoa('19131243000197','Colega');
        const funcionario = await criarPessoa('19131243000197','Funcionário');
        const externo = await criarPessoa('00000000000191','Externo');
        const executar = (sql, params) => como(db, funcionario, sql, params);
        const conferir = async chavesAtivas => {
            const {rows} = await executar('select chave from unnest($1::text[]) chave where suiri_private.permissao(chave)', [chaves]);
            assert.deepEqual(rows.map(r => r.chave), chavesAtivas);
        };
        const conceder = async permissao => {
            const res = await como(db, admin, 'update perfis set suiri_permissoes_individuais=$1 where id=$2 returning id',
                [JSON.stringify(permissao), funcionario]);
            assert.equal(res.rows.length, 1);
            const {rows:[r]} = await executar('select suiri_acesso_empresa_v1() as acesso');
            assert.deepEqual(r.acesso.suiri_permissoes_individuais, permissao);
        };

        await como(db,admin,"update perfis set is_gerente=true, permissoes_gerente=array['contas'] where id=$1", [funcionario]);
        await conferir(['contas']);
        await como(db,admin,'update perfis set is_gerente=false where id=$1', [funcionario]);
        await conferir([]);
        const {rows:[reg]} = await como(db,admin,`
            insert into livro_ponto(perfil_id,data_registro,status_turno,horario_entrada)
            values($1,current_date,'presente',now()) returning id`,[colega]);
        await como(db,admin,"insert into vales(perfil_id,criado_por,valor,data_vale) values($1,$2,42,current_date)",[colega,admin]);

        for (const chave of chaves) {
            await conceder([chave]);
            await conferir([chave]);
            assert.equal((await executar('select id from livro_ponto where perfil_id=$1',[colega])).rows.length,
                ['ponto','inspecao','financeiro','relatorios'].includes(chave) ? 1 : 0);
            assert.equal((await executar('select id from vales where perfil_id=$1',[colega])).rows.length,
                ['financeiro','relatorios'].includes(chave) ? 1 : 0);
            assert.equal((await executar('select salario_base from perfis where id=$1',[colega])).rows.length,
                ['financeiro','relatorios'].includes(chave) ? 1 : 0);
            assert.equal((await executar('select id from perfis where id=$1',[externo])).rows.length,0);
        }
        await conceder(['inspecao']);
        assert.equal((await executar("update livro_ponto set horario_saida=now() where id=$1 returning id",[reg.id])).rows.length,0);
        await assert.rejects(executar("update perfis set suiri_permissoes_individuais='[\"financeiro\"]' where id=$1",[funcionario]),{code:'42501'});
        await assert.rejects(executar("insert into avisos(titulo,mensagem,criado_por) values('Título','Mensagem',$1)",[funcionario]),{code:'42501'});
        await assert.rejects(executar("select suiri_transferir_setor_v1($1,'copa')",[colega]),{code:'42501'});
        await conceder(['setores']);
        const {rows:[setores]} = await executar('select suiri_setores_empresa_v1() as modelo');
        const setor = setores.modelo.setores[0].codigo;
        const {rows:[transferencia]} = await executar('select suiri_transferir_setor_v1($1,$2) as transferiu',[colega,setor]);
        assert.equal(transferencia.transferiu,true);
        const {rows:[fora]} = await executar('select suiri_transferir_setor_v1($1,$2) as transferiu',[externo,setor]);
        assert.equal(fora.transferiu,false);
        await conceder(['ponto']);
        assert.equal((await executar("update livro_ponto set horario_saida=now() where id=$1 returning id",[reg.id])).rows.length,1);
        await conceder(['avisos']);
        assert.equal((await executar("insert into avisos(titulo,mensagem,criado_por) values('Título','Mensagem',$1) returning id",[funcionario])).rows.length,1);
        await conceder(['tarefas']);
        assert.equal((await executar("insert into tarefas(titulo,categoria,status,criado_por) values('Rotina','abertura','pendente',$1) returning id",[funcionario])).rows.length,1);
        await conceder(['compras']);
        assert.equal((await executar("insert into cardapio_consumo(nome_item,valor_padrao) values('Suco',8) returning id")).rows.length,1);
        await assert.rejects(executar("insert into contas_pagar(fornecedor_descricao,valor,data_vencimento) values('Conta',13,current_date)"),{code:'42501'});
        await conceder(['contas']);
        assert.equal((await executar("insert into contas_pagar(fornecedor_descricao,valor,data_vencimento) values('Conta',13,current_date) returning id")).rows.length,1);
        await assert.rejects(executar("insert into suiri_contatos(tipo,nome) values('cliente','Cliente')"),{code:'42501'});
        await conceder(['gestao']);
        assert.equal((await executar("insert into suiri_contatos(tipo,nome) values('cliente','Cliente') returning id")).rows.length,1);
        assert.equal((await executar('select id from contas_pagar')).rows.length,0);
        await conceder(['fechar_caixa']);
        assert.equal((await executar("insert into fechamento_caixa(data_fechamento,responsavel_id) values(current_date,$1) returning id",[funcionario])).rows.length,1);
        await conceder(['financeiro']);
        assert.equal((await executar('update perfis set salario_base=1000 where id=$1 returning id',[colega])).rows.length,1);
        await assert.rejects(executar("update perfis set nome='Nome alterado' where id=$1",[colega]),{code:'42501'});
        await conceder(['relatorios']);
        assert.equal((await executar('select id from fechamento_caixa')).rows.length,1);
        assert.equal((await executar('update vales set pago=true where perfil_id=$1 returning id',[colega])).rows.length,0);
        await conceder([]);
        await conferir([]);
        assert.equal((await executar('select id from livro_ponto where perfil_id=$1',[colega])).rows.length, 0);
        console.log(`Permissões (${tipo}): 11 concessões isoladas, painel somente leitura, revogação e empresas separadas: PASS`);
    } finally {
        await db.close();
    }
}
