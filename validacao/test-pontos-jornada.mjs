import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {como, criarBanco} from './test-db.mjs';

for (const tipo of ['uuid','bigint']) {
    const db = await criarBanco(tipo);
    try {
        const aplicar = nome => db.exec(readFileSync('banco/' + nome + '.sql','utf8'));
        for (const nome of ['06_PONTUACAO_TAREFAS','09_CONFIGURACAO_MODULOS','10_RANKING_POR_EMPRESA',
            '11_VINCULOS_E_ACESSO_POR_EMPRESA','12_DEPENDENCIAS_MODULOS','15_EXECUCAO_E_EDICAO_DE_TAREFAS',
            '17_HORARIOS_DA_EMPRESA','18_PROGRESSO_DAS_TAREFAS','19_CONFIGURACAO_RECOMPENSAS','20_MOMENTOS_DE_DESCANSO',
            '25_PONTUACAO_POR_JORNADA']) await aplicar(nome);
        await aplicar('25_PONTUACAO_POR_JORNADA');
        async function pessoa(cnpj, nome) {
            const id = crypto.randomUUID();
            await db.query('insert into auth.users(id) values ($1)',[id]);
            const {rows:[r]} = await como(db,id,'select suiri_vincular_empresa($1,$2,$3) as acesso',
                [cnpj,nome,JSON.stringify({nome_fantasia:'Empresa'})]);
            return {id,empresa:r.acesso.empresa_id};
        }
        const a = await pessoa('19131243000197','Filipe');
        const b = await pessoa('19131243000197','Gabriel');
        const c = await pessoa('00000000000191','Fora');
        const dias = (await db.query("select ((now() at time zone 'America/Sao_Paulo')::date-1)::text dia")).rows[0];
        const hora = valor => dias.dia + 'T' + valor + ':00-03:00';
        const inicio = hora('08:00');
        const fim = hora('12:00');
        await db.query('update suiri_private.vigencia_pontos_jornada set desde=$1',[inicio]);
        await db.exec("set suiri.interno = 'sim'");
        for (const p of [a,b]) await db.query(`
            insert into livro_ponto(empresa_id,perfil_id,data_registro,status_turno,horario_entrada,horario_saida)
            values($1,$2,$3,'presente',$4,$5)`,[p.empresa,p.id,dias.dia,inicio,fim]);
        await db.exec('alter table public.livro_ponto disable trigger suiri_zz_proteger_descansos');
        await db.query('update livro_ponto set suiri_descansos=$1 where perfil_id=$2',[
            JSON.stringify([{inicio:hora('10:30'),fim:hora('11:00')}]),a.id]);
        await db.exec('alter table public.livro_ponto enable trigger suiri_zz_proteger_descansos');
        for (const [p, de, ate] of [[a,'08:30','10:00'],[a,'09:00','10:30'],[a,'10:40','11:30'],[b,'09:00','10:00']]) {
            await db.query(`
                insert into suiri_private.atividade_pontos(empresa_id,perfil_id,execucao,inicio,fim)
                values($1,$2,gen_random_uuid(),$3,$4)`,[p.empresa,p.id,hora(de),hora(ate)]);
        }
        await db.query(`
            insert into suiri_private.pontos_execucao(empresa_id,perfil_id,execucao,fim,pontos_centavos)
            values($1,$2,gen_random_uuid(),$3,250),($1,$2,gen_random_uuid(),$4,999)`,
            [a.empresa,a.id,hora('07:00'),hora('11:40')]);
        const totais = async p => {
            await db.query("select set_config('request.jwt.claim.sub',$1,false)",[p.id]);
            const {rows} = await db.query('select * from suiri_private.total_pontos_jornada($1,$2)',[inicio,fim]);
            return Object.fromEntries(rows.map(r => [r.perfil_id,Number(r.total)]));
        };
        assert.deepEqual(await totais(a),{[a.id]:18000,[b.id]:15000});
        assert.deepEqual(await totais(c),{});
        const {rows:[r]} = await como(db,a.id,'select public.suiri_campeoes_mes() as ranking');
        assert.equal(r.ranking.xp_acumulado,182.5);
        assert.equal((await como(db,c.id,'select public.suiri_campeoes_mes() as ranking')).rows[0].ranking.xp_acumulado,0);
        await assert.rejects(() => como(db,b.id,'select * from suiri_private.atividade_pontos'),{code:'42501'});

        await db.query("update empresas set suiri_historico_fim='22:00' where id=$1",[c.empresa]);
        await aplicar('34_TAXAS_XP_E_HISTORICO');
        assert.deepEqual(await totais(a),{[a.id]:18000,[b.id]:15000});
        await db.query('update suiri_private.vigencia_pontos_jornada set taxa_atual_desde=$1',[hora('10:00')]);
        await aplicar('34_TAXAS_XP_E_HISTORICO');
        assert.deepEqual(await totais(a),{[a.id]:20700,[b.id]:21000});
        await db.query('update suiri_private.vigencia_pontos_jornada set taxa_atual_desde=$1',[inicio]);
        assert.deepEqual(await totais(a),{[a.id]:24000,[b.id]:25200});
        assert.deepEqual(await totais(c),{});
        await aplicar('36_XP_DA_TAREFA');
        const execucao = (await db.query(`
            select execucao from suiri_private.atividade_pontos
            where perfil_id=$1 and inicio=$2`,[a.id,hora('08:30')])).rows[0].execucao;
        const xpDaTarefa = async pessoa => (await como(db,pessoa.id,
            'select public.suiri_xp_da_tarefa_v1($1) as xp',[execucao])).rows[0].xp;
        assert.equal(Number(await xpDaTarefa(a)),6);
        assert.equal(await xpDaTarefa(b),null);
        assert.equal(await xpDaTarefa(c),null);
        const horarios = await db.query('select suiri_historico_fim from empresas order by suiri_historico_fim');
        assert.deepEqual(horarios.rows.map(linha => linha.suiri_historico_fim),['20:00:00','22:00:00']);

        // A tarefa não tem histórico. Cada participante começa e interrompe sua própria janela.
        const {rows:[t]} = await como(db,a.id,`
            insert into tarefas(empresa_id,titulo,criado_por,assumido_por,status,hora_inicio)
            values($1,'Nova',$2,$2,'em_andamento',now()) returning id, suiri_execucao_pontos, suiri_tempo_previsto_min`,
            [a.empresa,a.id]);
        assert.equal(t.suiri_tempo_previsto_min,null);
        const registros = async () => (await db.query(
            'select perfil_id,fim from suiri_private.atividade_pontos where execucao=$1 order by inicio,perfil_id',
            [t.suiri_execucao_pontos])).rows;
        assert.deepEqual(await registros(),[{perfil_id:a.id,fim:null}]);
        await como(db,a.id,'update tarefas set ajudantes=array[$1::uuid] where id=$2',[b.id,t.id]);
        assert.equal((await registros()).filter(r => r.fim===null).length,2);
        await como(db,a.id,"select suiri_acao_tarefa_v1($1,'pausar',null)",[t.id]);
        assert.equal((await registros()).filter(r => r.fim===null).length,0);
        await como(db,a.id,"select suiri_acao_tarefa_v1($1,'retomar',null)",[t.id]);
        await como(db,a.id,"update tarefas set status='concluida',hora_fim=now() where id=$1",[t.id]);
        assert.equal((await registros()).length,4);
        assert.equal((await registros()).filter(r => r.fim===null).length,0);
        console.log(`Pontuação de jornada (${tipo}): dois participantes, tarefa nova, sobreposição, descanso, legado e isolamento passaram.`);
    } finally { await db.close(); }
}
