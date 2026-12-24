import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {como, criarBanco} from './test-db.mjs';

const banco = await criarBanco();
try {
    await banco.exec('create role service_role');
    for (const arquivo of ['02_CONSUMO_APROVACOES', '06_PONTUACAO_TAREFAS', '09_CONFIGURACAO_MODULOS',
        '10_RANKING_POR_EMPRESA', '11_VINCULOS_E_ACESSO_POR_EMPRESA', '15_EXECUCAO_E_EDICAO_DE_TAREFAS',
        '20_MOMENTOS_DE_DESCANSO', '21_NOTIFICACOES_PUSH', '21_NOTIFICACOES_PUSH',
        '22_NOTIFICACOES_DETALHADAS', '22_NOTIFICACOES_DETALHADAS',
        '28_PRIVACIDADE_DE_ALERTAS', '28_PRIVACIDADE_DE_ALERTAS',
        '35_RECUPERAR_FILA_PUSH', '35_RECUPERAR_FILA_PUSH', '38_TESTE_DE_PUSH', '38_TESTE_DE_PUSH']) {
        await banco.exec(readFileSync('banco/' + arquivo + '.sql', 'utf8'));
    }

    // Simula o catálogo do pg_cron sem envio de mensagens nem acesso à rede.
    await banco.exec(`create schema cron;
        create table cron.job(jobid bigint, jobname text, schedule text, command text, active boolean);
        insert into cron.job values (2,'suiri-push-enviar','* * * * *','select 1;',true),
            (3,'suiri-push-lembretes','0 11 * * *','select 1;',true),
            (4,'suiri-push-testes','5 seconds',$cmd$select 1 from suiri_private.push_eventos e where e.categoria = 'teste';$cmd$,false);
        create function cron.alter_job(job_id bigint,schedule text default null,command text default null,active boolean default null)
            returns void language sql as $$update cron.job j set schedule=coalesce($2,j.schedule),
                command=coalesce($3,j.command),active=coalesce($4,j.active) where j.jobid=$1$$;`);
    const migracao = readFileSync('supabase/migrations/20261224182000_notificacoes_empresa.sql', 'utf8');
    await banco.exec(migracao);
    await banco.exec(migracao);
    const testeCron = async () => (await banco.query('select active,command from cron.job where jobid=4')).rows[0];
    assert.equal((await testeCron()).active,false);
    assert.deepEqual((await banco.query('select schedule from cron.job order by jobid')).rows.map(r=>r.schedule),
        ['*/5 * * * *','0 11 * * *','5 seconds']);
    const categorias = ['mural','mensagem','vencimento','atraso','pagamento','tarefaInicio','tarefaFim',
        'pontoEntrada','pontoSaida','pontoPausa','pontoRetorno','consumo','revisao','pedido','aprovacao'];
    async function membro(nome, cnpj, setor) {
        const id = crypto.randomUUID();
        await banco.query('insert into auth.users(id,email) values($1,$2)', [id, nome + '@example.com']);
        const acesso = await como(banco, id, 'select suiri_vincular_empresa($1,$2,$3) as acesso',
            [cnpj, nome, JSON.stringify({nome_fantasia:'Empresa de teste'})]);
        await banco.exec("begin; set local suiri.interno = 'sim'");
        await banco.query('update public.perfis set setor=$2 where id=$1', [id, setor]);
        await banco.exec('commit');
        return {
            id, empresa: acesso.rows[0].acesso.empresa_id, instalacao: crypto.randomUUID(),
            sessao: crypto.randomUUID(), token: 'firebase_teste_' + nome + '_' + 'x'.repeat(44)
        };
    }
    const admin = await membro('admin', '19131243000197', 'administracao');
    const frente = await membro('frente', '19131243000197', 'frente');
    const cozinha = await membro('cozinha', '19131243000197', 'cozinha');
    const colega = await membro('colega', '19131243000197', 'frente');
    const supervisor = await membro('supervisor', '19131243000197', 'outro');
    await como(banco, admin.id, "update perfis set is_gerente=true, permissoes_gerente=array['tarefas'] where id=$1",
        [supervisor.id]);
    const externa = await membro('externa', '00000000000191', 'frente');
    async function registrar(pessoa, tipos = categorias) {
        const {rows} = await como(banco, pessoa.id,
            'select suiri_push_registrar_v1($1,$2,$3,$4) as pronto',
            [pessoa.instalacao,pessoa.sessao,pessoa.token,tipos]);
        return rows[0].pronto;
    }
    for (const pessoa of [admin, frente, cozinha, externa]) assert.equal(await registrar(pessoa), false);
    const alertasTarefas = ['tarefaInicio', 'tarefaFim'];
    for (const pessoa of [colega, supervisor]) assert.equal(await registrar(pessoa, alertasTarefas), false);
    await assert.rejects(() => registrar(frente, ['arbitraria']), {code:'22023'});
    await assert.rejects(() => como(banco, frente.id, 'select * from suiri_private.push_aparelhos'), {code:'42501'});
    await assert.rejects(() => como(banco, frente.id, 'select * from suiri_push_reservar_v1()'), {code:'42501'});

    const testar = (usuario, aparelho) => como(banco, usuario.id,
        'select suiri_agendar_teste_push_v1($1,$2) as disparo',[aparelho.instalacao,aparelho.sessao]);
    await assert.rejects(() => testar(frente, frente), {code:'55000'});
    await banco.query('select * from suiri_push_reservar_v1()');
    await banco.exec("update suiri_private.push_estado set consultado_em=now()-interval '9 minutes'");
    assert.equal(await registrar(frente, []), false);
    await banco.exec("update suiri_private.push_estado set consultado_em=now()-interval '6 minutes'");
    assert.equal(await registrar(frente, []), true);
    await assert.rejects(() => testar(colega, frente), {code:'42501'});
    await assert.rejects(() => testar(externa, frente), {code:'42501'});
    const disparo = (await testar(frente, frente)).rows[0].disparo;
    const agendamento = (await banco.query(`
        select d.depois_de, extract(epoch from d.depois_de - e.criado_em)::int as espera
        from suiri_private.push_entregas d join suiri_private.push_eventos e on e.id=d.evento where e.categoria='teste'
    `)).rows[0];
    assert.deepEqual(agendamento, {depois_de:disparo,espera:30});
    await assert.rejects(() => testar(frente, frente), {code:'22023'});
    assert.equal((await banco.query('select * from suiri_push_reservar_v1()')).rows.length, 0);
    await banco.query('update suiri_private.push_entregas set depois_de=now()');
    assert.equal((await testeCron()).active,true);
    await banco.exec((await testeCron()).command);
    assert.equal((await testeCron()).active,true);
    const testeEntregue = (await banco.query('select * from suiri_push_reservar_v1()')).rows;
    assert.deepEqual(testeEntregue.map(e => [e.categoria,e.token,e.sessao]), [['teste',frente.token,frente.sessao]]);
    await banco.query("delete from suiri_private.push_eventos where categoria='teste'");
    await banco.exec((await testeCron()).command);
    assert.equal((await testeCron()).active,false);
    await registrar(frente);

    await como(banco, admin.id, "insert into avisos(empresa_id,titulo,criado_por,destinado_a) values($1,'Privado',$2,$3)",
        [admin.empresa,admin.id,frente.id]);
    await como(banco, admin.id, "insert into avisos(empresa_id,titulo,criado_por,setor_destino) values($1,'Do setor',$2,'frente')",
        [admin.empresa,admin.id]);

    const tarefa = (await como(banco, admin.id,
        "insert into tarefas(empresa_id,titulo,criado_por,assumido_por,setor_destinado,status,hora_inicio) values($1,'Tarefa',$2,$3,'frente','em_andamento',now()) returning id",
        [admin.empresa,admin.id,frente.id])).rows[0].id;
    await como(banco, admin.id, "update tarefas set status='concluida',hora_fim=now() where id=$1", [tarefa]);
    await como(banco, admin.id,
        "insert into avisos(empresa_id,titulo,criado_por,tarefa_autonoma_id) values($1,'Autônoma',$2,$3)",
        [admin.empresa,admin.id,tarefa]);

    const ponto = (await como(banco, frente.id,
        "insert into livro_ponto(empresa_id,perfil_id,data_registro,status_turno,horario_entrada) values($1,$2,current_date,'presente',now()) returning id",
        [admin.empresa,frente.id])).rows[0].id;
    const autonoma = (await como(banco, frente.id, `insert into tarefas
        (empresa_id,titulo,criado_por,assumido_por,autonoma,status,hora_inicio)
        values($1,'Repor toalhas',$2,$2,true,'em_andamento',now()) returning id`,
        [admin.empresa,frente.id])).rows[0].id;
    await como(banco, frente.id,
        "update tarefas set status='aguardando_aprovacao',hora_fim=now() where id=$1", [autonoma]);
    await como(banco, admin.id, "update tarefas set status='concluida',hora_fim=now() where id=$1", [autonoma]);
    await como(banco, frente.id, 'select public.suiri_registrar_descanso_v1($1,true,0)', [ponto]);
    await como(banco, frente.id, 'select public.suiri_registrar_descanso_v1($1,false,1)', [ponto]);
    await como(banco, frente.id, 'select public.suiri_registrar_descanso_v1($1,true,1)', [ponto]);
    await como(banco, frente.id,
        "update livro_ponto set horario_saida=now(),status_turno='presente' where id=$1",[ponto]);
    await como(banco, admin.id,
        "insert into cardapio_consumo(empresa_id,nome_item,valor_padrao,ativo) values($1,'Água',10,true)", [admin.empresa]);
    await como(banco, frente.id,
        "insert into itens_comprados(empresa_id,perfil_id,registrado_por,descricao_item,valor_unitario,porcentagem_desconto,valor_final,data_compra) values($1,$2,$2,'Água',10,30,7,current_date)",
        [admin.empresa,frente.id]);
    await banco.query(
        "insert into suiri_consumo_revisao(id,empresa_id,perfil_id,nome_item,valor_informado,quantidade_informada,data_compra) values(gen_random_uuid(),$1,$2,'Outro item',8,1,current_date)",
        [admin.empresa,frente.id]);
    await como(banco, frente.id, "insert into pedidos_compra(empresa_id,criado_por,mensagem) values($1,$2,'Pedido')",
        [admin.empresa,frente.id]);

    const conta = (await como(banco, admin.id,
        "insert into contas_pagar(empresa_id,criado_por,fornecedor_descricao,valor,data_vencimento) values($1,$2,'Conta',10,(now() at time zone 'America/Sao_Paulo')::date - 1) returning id",
        [admin.empresa,admin.id])).rows[0].id;
    await como(banco, admin.id,
        "insert into contas_pagar(empresa_id,criado_por,fornecedor_descricao,valor,data_vencimento) values($1,$2,'Futura',10,(now() at time zone 'America/Sao_Paulo')::date + 2)",
        [admin.empresa,admin.id]);
    await banco.exec('select suiri_push_lembretes_v1()');
    await banco.exec('select suiri_push_lembretes_v1()');
    await como(banco, admin.id, "update contas_pagar set status='pago',data_pagamento=current_date where id=$1", [conta]);

    const registros = (await banco.query('select e.categoria, a.perfil_id, e.audiencia from suiri_private.push_entregas d join suiri_private.push_eventos e on e.id=d.evento join suiri_private.push_aparelhos a on a.instalacao=d.instalacao')).rows;
    assert.deepEqual(new Set(registros.map(linha => linha.categoria)), new Set(categorias));
    assert.ok(registros.every(linha => linha.perfil_id !== externa.id));
    assert.deepEqual(registros.filter(x => x.categoria === 'mensagem').map(x => x.perfil_id), [frente.id]);
    assert.deepEqual(new Set(registros.filter(x => x.categoria === 'mural').map(x => x.perfil_id)), new Set([frente.id, admin.id]));
    assert.deepEqual(registros.filter(x => x.categoria === 'vencimento').map(x => x.perfil_id), [admin.id]);
    assert.deepEqual(registros.filter(x => x.categoria === 'atraso').map(x => x.perfil_id), [admin.id]);
    const avisosOperacionais = (await banco.query(`
        select categoria, audiencia->'conteudo' as conteudo
        from suiri_private.push_eventos
        where categoria in ('tarefaInicio','tarefaFim','pontoEntrada','pontoSaida','pontoPausa','pontoRetorno')
    `)).rows;
    const porCategoria = categoria => avisosOperacionais.filter(evento => evento.categoria === categoria).map(evento => evento.conteudo);
    const porTarefa = (categoria, titulo) => porCategoria(categoria).find(evento => evento.tarefa === titulo);
    assert.equal(porTarefa('tarefaInicio','Tarefa').nome, 'frente');
    assert.equal(porTarefa('tarefaFim','Tarefa').nome, 'admin');
    assert.equal(porTarefa('tarefaFim','Repor toalhas').nome, 'frente');
    const destinatariosTarefa = (tipo, titulo) => new Set(registros
        .filter(e => e.categoria === tipo && e.audiencia.conteudo.tarefa === titulo)
        .map(e => e.perfil_id));
    assert.deepEqual(destinatariosTarefa('tarefaInicio', 'Tarefa'), new Set([admin.id, frente.id, supervisor.id]));
    assert.deepEqual(destinatariosTarefa('tarefaFim', 'Tarefa'), new Set([admin.id, supervisor.id]));
    assert.deepEqual(destinatariosTarefa('tarefaFim', 'Repor toalhas'), new Set([admin.id, frente.id, supervisor.id]));
    const autorAntigo = await banco.query(`
        select suiri_private.push_permite(p, 'tarefaFim', jsonb_build_object('assumido_por', p.id, 'destinado_a', p.id)) as permitido
        from perfis p where id=$1`, [frente.id]);
    assert.equal(autorAntigo.rows[0].permitido, false);
    for (const [categoria, total] of [['pontoEntrada',1], ['pontoPausa',2], ['pontoRetorno',1], ['pontoSaida',1]]) {
        assert.equal(porCategoria(categoria).length, total);
        assert.ok(porCategoria(categoria).every(e => e.nome === 'frente' && /^\d{2}:\d{2}$/.test(e.horario)));
        assert.ok(registros.filter(x => x.categoria === categoria).every(x => [admin.id,frente.id].includes(x.perfil_id)));
    }
    assert.ok(registros.filter(x => x.categoria === 'mensagem').every(x => !x.audiencia.conteudo));

    await registrar(frente, categorias.filter(x => x !== 'mensagem'));
    await banco.query('update suiri_private.vinculos_empresa set ativo=false where usuario_id=$1',[cozinha.id]);
    const reserva = (await banco.query('select * from suiri_push_reservar_v1()')).rows;
    assert.ok(reserva.length);
    assert.ok(reserva.every(e => e.sessao !== cozinha.sessao && e.categoria !== 'mensagem'));
    assert.ok(reserva.every(e => e.conteudo?.referencia));
    assert.equal(reserva.find(e => e.categoria === 'tarefaFim' && e.conteudo.tarefa === 'Tarefa').conteudo.nome, 'admin');
    assert.equal(await registrar(admin), true);
    assert.equal((await banco.query('select * from suiri_push_reservar_v1()')).rows.length, 0);
    const primeira = reserva[0];
    await banco.query("select suiri_push_confirmar_v1($1,$2,'repetir',$3)", [primeira.id, primeira.reserva, primeira.token]);
    await banco.query("update suiri_private.push_entregas set depois_de=now() where id=$1", [primeira.id]);
    const tentativa = (await banco.query('select * from suiri_push_reservar_v1()')).rows[0];
    assert.equal(tentativa.id, primeira.id);
    assert.notEqual(tentativa.reserva, primeira.reserva);

    const trocada = {...frente, id: externa.id, sessao: crypto.randomUUID()};
    assert.equal(await registrar(trocada), true);
    await como(banco, frente.id, 'select suiri_push_desativar_v1($1,$2)', [frente.instalacao,frente.sessao]);
    assert.equal((await banco.query('select perfil_id from suiri_private.push_aparelhos where instalacao=$1',
        [frente.instalacao])).rows[0].perfil_id, externa.id);
    assert.ok((await banco.query('select * from suiri_push_reservar_v1()')).rows.every(x => x.sessao !== frente.sessao));
    // Uma segunda tarefa pendente do cliente antigo ficou sem o aviso.
    const pendenteAntiga = (await como(banco, admin.id, `insert into tarefas
        (empresa_id,titulo,criado_por,assumido_por,autonoma,status,hora_inicio,hora_fim)
        values($1,'Aprovação antiga',$2,$3,true,'aguardando_aprovacao',now()-interval '9 days',now()-interval '9 days') returning id`,
        [admin.empresa,admin.id,frente.id])).rows[0].id;
    const aplicar = () => banco.exec(readFileSync('banco/23_APROVACOES_E_MURAL.sql', 'utf8'));
    await aplicar();
    await aplicar();
    const avisoAntigo = (await banco.query('select id from avisos where tarefa_autonoma_id=$1',[pendenteAntiga])).rows[0].id;
    await banco.query("update avisos set criado_em=now()-interval '9 days' where id=$1",[avisoAntigo]);
    const mural = async (pessoa, pendentes = true, dias = null) => (await como(banco, pessoa.id,
        "select id,tarefa_autonoma_id from suiri_avisos_operacionais_v1(now()-make_interval(days=>$1),$2)",[dias,pendentes])).rows;
    assert.ok((await mural(admin, false, 7)).some(a => a.id === avisoAntigo));
    assert.ok(!(await mural(frente)).some(a => a.id === avisoAntigo));
    assert.ok(!(await mural(externa)).some(a => a.id === avisoAntigo));

    const tarefaNova = (await como(banco, frente.id, `insert into tarefas
        (empresa_id,titulo,criado_por,assumido_por,autonoma,status,hora_inicio)
        values($1,'Aprovação nova',$2,$2,true,'em_andamento',now()) returning id`,
        [admin.empresa,frente.id])).rows[0].id;
    await como(banco, frente.id, "update tarefas set status='aguardando_aprovacao',hora_fim=now() where id=$1",[tarefaNova]);
    const listaNova = (await banco.query('select id from avisos where tarefa_autonoma_id=$1',[tarefaNova])).rows;
    assert.equal(listaNova.length, 1);
    await como(banco, frente.id, `insert into avisos(empresa_id,titulo,criado_por,tarefa_autonoma_id)
        values($1,'Repetição do aplicativo anterior',$2,$3)`,[admin.empresa,frente.id,tarefaNova]);
    assert.equal((await banco.query('select id from avisos where tarefa_autonoma_id=$1',[tarefaNova])).rows.length, 1);
    assert.ok((await mural(admin)).some(a => a.tarefa_autonoma_id === tarefaNova));
    await como(banco, admin.id, "update tarefas set status='concluida',hora_fim=now() where id=$1",[tarefaNova]);
    assert.ok(!(await mural(admin)).some(a => a.tarefa_autonoma_id === tarefaNova));
    await como(banco, admin.id,'delete from tarefas where id=$1',[pendenteAntiga]);
    assert.equal((await banco.query('select id from avisos where tarefa_autonoma_id=$1',[pendenteAntiga])).rows.length, 0);
    const novoAparelho = await membro('novo', '19131243000197', 'cozinha');
    const eventoRecente = (await como(banco, admin.id,
        "insert into avisos(empresa_id,titulo,criado_por,destinado_a) values($1,'Teste recente',$2,$3) returning id",
        [admin.empresa, admin.id, novoAparelho.id])).rows[0].id;
    const eventoAntigo = (await como(banco, admin.id,
        "insert into avisos(empresa_id,titulo,criado_por,destinado_a) values($1,'Teste antigo',$2,$3) returning id",
        [admin.empresa, admin.id, novoAparelho.id])).rows[0].id;
    await banco.query("update suiri_private.push_eventos set criado_em=now()-interval '6 minutes' where referencia=$1 and categoria='mensagem'",
        [eventoAntigo]);
    const avisosRecuperados = async () => (await banco.query(`
        select e.referencia from suiri_private.push_entregas d
        join suiri_private.push_eventos e on e.id=d.evento
        where d.instalacao=$1 and e.categoria='mensagem'`,[novoAparelho.instalacao])).rows;
    assert.deepEqual(await avisosRecuperados(), []);
    await registrar(novoAparelho, ['mensagem']);
    await registrar(novoAparelho, ['mensagem']);
    assert.deepEqual(await avisosRecuperados(), [{referencia:eventoRecente}]);
    console.log('Push: 15 categorias, permissões, reenvio, troca de conta e registro tardio passaram.');
    console.log('Aprovações: avisos existentes, recuperação, criação no servidor, repetição, isolamento e resolução passaram.');
} finally {
    await banco.close();
}
