import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {criarBanco,como} from './test-db.mjs';

for(const tipo of ['uuid','bigint']){
    const db=await criarBanco(tipo);
    try{
        await db.exec('create role service_role');
        for(const n of ['06','09','10','11','12','15','17','18','19','20','25','30','32','34','37']){
            const arq=readdirSync('banco').find(x=>x.startsWith(n+'_'));
            await db.exec(readFileSync('banco/'+arq,'utf8'));
        }
        const migration=readFileSync('supabase/migrations/20261213114927_suiri_familia_integracao.sql','utf8');
        await db.exec(migration);
        await db.exec(migration);
        const acesso=readFileSync('supabase/migrations/20261213120543_suiri_familia_acesso_interno.sql','utf8');
        await db.exec(acesso);
        await db.exec(acesso);
        const semanal=readFileSync('supabase/migrations/20261213124053_suiri_contribuicoes_semanais.sql','utf8');
        await db.exec(semanal);
        await db.exec(semanal);
        await db.exec(readFileSync('supabase/migrations/20261218221546_contribuicoes_por_mes.sql','utf8'));
        const cnpj='19131243000197',outro='00000000000191';
        async function criar(doc){
            const id=crypto.randomUUID();
            await db.query('insert into auth.users(id) values($1)',[id]);
            const {rows:[r]}=await como(db,id,'select suiri_vincular_empresa($1,$2,$3) a',[doc,'Teste','{"nome_fantasia":"Restaurante"}']);
            return {id,empresa:r.a.empresa_id};
        }
        const adm=await criar(cnpj),eu=await criar(cnpj),fora=await criar(outro);
        const pref=async (u,acao='consultar',dados={})=>(await como(db,u.id,
            'select suiri_familia_preferencias_v1($1,$2) r',[acao,JSON.stringify(dados)])).rows[0].r;
        const hash='b'.repeat(64);
        const trocar=async (acao,dados={},h=hash)=>{
            await db.exec("set role service_role");
            try{return (await db.query('select suiri_familia_troca_v1($1,$2,$3) r',[acao,h,JSON.stringify(dados)])).rows[0].r;}
            finally{await db.exec('reset role');}
        };
        const campos=['financeiro','folgas','tempo','xp','retroativo','missoes','estatisticas'];
        const dados={usuario:eu.id,cnpj,campos,destino:'F***'};
        assert.deepEqual((await pref(eu)).permitido,[]);
        await assert.rejects(pref(eu,'empresa',{campos,dia:5}));
        await assert.rejects(pref(adm,'empresa',{campos,dia:32}));
        await assert.rejects(pref(adm,'empresa',{campos}));
        await pref(adm,'empresa',{campos,dia:5,seguinte:true});
        assert.deepEqual((await pref(fora)).permitido,[]);
        assert.equal((await pref(eu,'pessoal',{campos})).preferencia.length,7);
        assert.equal((await trocar('conferir',dados)).estado,'disponivel');
        await assert.rejects(trocar('autorizar',{...dados,cnpj:outro}));
        await assert.rejects(como(db,eu.id,"select suiri_familia_troca_v1('sincronizar',$1,'{}')",[hash]));
        await assert.rejects(como(db,eu.id,'select * from suiri_private.familia_pessoa'));
        assert.equal((await trocar('autorizar',dados)).estado,'vinculado');
        assert.equal((await trocar('sincronizar',{},'f'.repeat(64))).estado,'sem_vinculo');
        assert.equal((await trocar('sincronizar')).estado,'vinculado');
        console.log(tipo,'Instalação, permissões e troca passaram.');
        const sync=()=>trocar('sincronizar');
        const datas=(await db.query(`select (current_date-2)::text ontem, current_date::text hoje,(current_date+1)::text amanha,
            (current_date+2)::text outra,(current_date+3)::text extra,
            suiri_private.familia_data('2028-01-30',31,true)::text fev,
            suiri_private.familia_data('2027-02-01',30,false)::text fev2,
            suiri_private.familia_data('2026-12-31',5,true)::text virada`)).rows[0];
        assert.deepEqual([datas.fev,datas.fev2,datas.virada],['2028-02-29','2027-02-28','2027-01-05']);
        await db.exec("set suiri.interno='sim'");
        await db.query(`update perfis set salario_base=3000,dias_folga_semana=array[extract(dow from current_date)::int::text,
            extract(dow from current_date+1)::int::text,extract(dow from current_date+2)::int::text] where id=$1`,[eu.id]);
        await db.query(`insert into livro_ponto(empresa_id,perfil_id,data_registro,status_turno)
            values($1,$2,current_date+1,'atestado'),($1,$2,current_date+2,'presente'),($1,$2,current_date+3,'folga')`,[eu.empresa,eu.id]);
        await db.query(`insert into vales(empresa_id,perfil_id,valor,observacao,data_vale,pago)
            values ($1,$2,200,'não publicar',current_date-2,false),($1,$2,99,'pago',current_date-2,true)`,[eu.empresa,eu.id]);
        await db.query(`insert into itens_comprados(empresa_id,perfil_id,descricao_item,valor_unitario,valor_final,data_compra)
            values($1,$2,'não publicar',100,80,current_date-2)`,[eu.empresa,eu.id]);
        const inicial=await sync();
        assert.ok(inicial.folgas.includes(datas.hoje)&&inicial.folgas.includes(datas.extra));
        assert.ok(!inicial.folgas.includes(datas.amanha)&&!inicial.folgas.includes(datas.outra));
        assert.equal(inicial.financeiro.renda_fixa_centavos,300000);
        assert.deepEqual(inicial.financeiro.debitos.map(d=>d.valor_centavos),[8000,20000]);
        await db.exec('reset suiri.interno');
        const fechar=async (assinatura=null)=>(await como(db,adm.id,
            "select public.suiri_fechar_pagamento_v1($1,current_date-2,current_date-2,$2,false) r",
            [eu.id,assinatura])).rows[0].r;
        await fechar((await fechar()).previa);
        const confirmado=await sync(),folha=confirmado.financeiro.folhas[0];
        assert.equal(folha.liquido_centavos,272000);
        assert.equal(folha.bruto_centavos,300000);
        assert.equal(confirmado.financeiro.debitos.length,2);
        confirmado.financeiro.debitos.forEach((d,i)=>{
            assert.equal(d.fechamento,folha.id);assert.equal(d.data,folha.data);
            assert.equal(d.id,inicial.financeiro.debitos[i].id);
        });
        await pref(adm,'empresa',{campos,dia:12});
        assert.equal((await sync()).financeiro.folhas[0].data,folha.data);
        await db.exec("set suiri.interno='sim'");
        await db.exec("update suiri_private.vigencia_pontos_jornada set desde=now()-interval '5 days',taxa_atual_desde=now()-interval '5 days'");
        await db.exec("alter table livro_ponto disable trigger suiri_zz_proteger_descansos");
        const h=t=>datas.ontem+'T'+t+':00-03:00';
        await db.query(`insert into livro_ponto(empresa_id,perfil_id,data_registro,status_turno,horario_entrada,horario_saida,suiri_descansos)
            values($1,$2,current_date-2,'presente',$3,$4,$5)`,[eu.empresa,eu.id,h('08:00'),h('10:00'),JSON.stringify([{inicio:h('08:30'),fim:h('09:00')}])]);
        await db.exec('alter table livro_ponto enable trigger suiri_zz_proteger_descansos');
        for (const [k,inicio,fim] of [[0,'08:00','09:15'],[1,'09:00','09:30']]){
            const execucao=crypto.randomUUID();
            await db.query(`insert into suiri_private.atividade_pontos(empresa_id,perfil_id,execucao,inicio,fim) values($1,$2,$3,$4,$5)`,
                [eu.empresa,eu.id,execucao,h(inicio),h(fim)]);
            const tarefa={titulo:'Reposição',assumido_por:k?adm.id:eu.id,ajudantes:[eu.id],suiri_execucao_pontos:execucao,
                instrucao:'não publicar',subitens:[{texto:'Água',feito_por:eu.id,concluido:true,duracao_segundos:10},
                    {texto:'não publicar',feito_por:adm.id,concluido:true}]};
            await db.query(`insert into suiri_historico_tarefas(empresa_id,tarefa_id,concluida_em,registro) values($1,$2,$3,$4)`,
                [eu.empresa,crypto.randomUUID(),h(fim),JSON.stringify(tarefa)]);
        }
        await db.exec('reset suiri.interno');
        const rel=await sync();
        assert.equal(rel.missoes.length,2);
        assert.ok(!('semanas' in rel));
        assert.equal(rel.missoes[0].papel,'ajudante');
        assert.equal(rel.missoes[0].subtarefas[0].titulo,'Água');
        assert.equal(JSON.stringify(rel).includes('não publicar'),false);
        assert.deepEqual(rel.dias,[{dia:datas.ontem,xp_centesimos:3600,segundos:3600}]);
        assert.deepEqual((await sync()).dias,rel.dias);
        await pref(adm,'empresa',{campos:['folgas','xp','retroativo'],dia:5});
        const limitado=await sync();
        assert.ok(!limitado.financeiro&&!limitado.missoes&&limitado.dias[0].segundos===undefined);
        await pref(adm,'empresa',{campos,dia:5});
        assert.ok(!(await sync()).financeiro);
        await pref(eu,'desvincular');
        assert.equal((await sync()).estado,'sem_vinculo');
        await assert.rejects(trocar('autorizar',dados));
        const hash2='d'.repeat(64);
        await trocar('autorizar',{...dados,campos:['missoes','financeiro']},hash2);
        assert.deepEqual((await trocar('sincronizar',{},hash2)).missoes,[]);
        await pref(adm,'empresa',{campos:[...campos,'contribuicoes'],dia:5});
        assert.equal((await trocar('sincronizar',{},hash2)).semanas,undefined);
        assert.equal((await pref(eu)).resumo_semanal,null);
        await pref(eu,'desvincular');
        const somente=['contribuicoes','retroativo'];
        await pref(adm,'empresa',{campos:somente});
        const hash3='e'.repeat(64);
        await trocar('autorizar',{...dados,campos:somente},hash3);
        const semana=await trocar('sincronizar',{},hash3);
        assert.ok(!semana.dias&&!semana.financeiro&&!semana.missoes&&!semana.folgas);
        const ref=semana.semanas.find(s=>s.inicio<=datas.ontem && s.fim>=datas.ontem);
        // A semana de referência pode cruzar o fim do mês ou do ano.
        const camposDaSemana=['fim','inicio','missoes_concluidas','parcial','segundos_trabalhados'];
        const mesesDaSemana=[ref.inicio.slice(0,7),ref.fim.slice(0,7)];
        if(mesesDaSemana[0]!==mesesDaSemana[1]){
            camposDaSemana.push('por_mes');
            assert.ok(Object.hasOwn(ref.por_mes,datas.ontem.slice(0,7)));
            for(const [mes,parte] of Object.entries(ref.por_mes)){
                assert.ok(mesesDaSemana.includes(mes));
                assert.deepEqual(Object.keys(parte).sort(),['missoes_concluidas','segundos_trabalhados']);
            }
            for(const campo of ['missoes_concluidas','segundos_trabalhados']){
                assert.equal(Object.values(ref.por_mes).reduce((n,p)=>n+(p[campo]??0),0),ref[campo]);
            }
        }
        assert.deepEqual(Object.keys(ref).sort(),camposDaSemana.sort());
        assert.deepEqual([ref.segundos_trabalhados,ref.missoes_concluidas],[5400,2]);
        assert.ok(semana.semanas[0].parcial);
        assert.deepEqual((await pref(eu)).resumo_semanal,semana.semanas.slice(0,2));
        assert.equal((await pref(adm)).resumo_semanal,null);
        await assert.rejects(como(db,eu.id,"select suiri_private.familia_semanas(p,now(),now()) from perfis p"));
        await db.exec("set suiri.interno='sim';alter table livro_ponto disable trigger suiri_zz_proteger_descansos");
        const intervalos=[
            {inicio:'2025-01-05T23:45:00-03',fim:'2025-01-06T00:15:00-03'},
            {inicio:'2025-01-05T23:50:00-03',fim:'2025-01-06T00:10:00-03'}];
        await db.query(`insert into livro_ponto(empresa_id,perfil_id,data_registro,status_turno,horario_entrada,horario_saida,suiri_descansos) values
            ($1,$2,'2025-01-05','presente','2025-01-05 22:00-03','2025-01-06 02:00-03',$3),
            ($1,$2,'2025-01-06','diaria_aprovada','2025-01-06 01:30-03','2025-01-06 03:00-03','[]'),
            ($1,$2,'2025-01-07','presente','2025-01-07 04:00-03',null,'[]'),
            ($1,$2,'2025-01-08','aguardando_aprovacao_diaria','2025-01-08 04:00-03','2025-01-08 10:00-03','[]'),
            ($1,$4,'2025-01-05','presente','2025-01-05 08:00-03','2025-01-05 11:00-03','[]')`,
            [eu.empresa,eu.id,JSON.stringify(intervalos),adm.id]);
        const exec=crypto.randomUUID();
        for(const [empresa,autor] of [[eu.empresa,eu.id],[eu.empresa,eu.id],[eu.empresa,adm.id],[fora.empresa,fora.id]]) {
            await db.query(`insert into suiri_historico_tarefas(empresa_id,tarefa_id,concluida_em,registro)
              values($1,$2,'2025-01-06 00:00-03',$3)`,
              [empresa,crypto.randomUUID(),JSON.stringify({titulo:'Privado',suiri_finalizado_por:autor,
                  suiri_execucao_pontos:autor===eu.id?exec:crypto.randomUUID()})]);
        }
        await db.exec('alter table livro_ponto enable trigger suiri_zz_proteger_descansos;reset suiri.interno');
        const fixas=(await db.query(`select suiri_private.familia_semanas(p,'2024-12-30 00:00-03','2025-01-13 00:00-03') s
            from perfis p where id=$1`,[eu.id])).rows[0].s;
        assert.deepEqual(fixas.map(s=>[s.inicio,s.fim,s.segundos_trabalhados,s.missoes_concluidas,s.parcial]),[
            ['2025-01-13','2025-01-19',null,0,true],['2025-01-06','2025-01-12',9900,1,true],
            ['2024-12-30','2025-01-05',6300,0,false]]);
        assert.equal(fixas[1].por_mes,undefined);
        assert.deepEqual(fixas[2].por_mes,{
            '2024-12':{missoes_concluidas:0,segundos_trabalhados:null},
            '2025-01':{missoes_concluidas:0,segundos_trabalhados:6300}
        });
        // Virada do mês durante um turno com uma única pausa atravessando a meia-noite.
        await db.exec("set suiri.interno='sim';alter table livro_ponto disable trigger suiri_zz_proteger_descansos");
        await db.query(`insert into livro_ponto(empresa_id,perfil_id,data_registro,status_turno,horario_entrada,horario_saida,suiri_descansos)
            values ($1,$2,'2025-02-28','presente','2025-02-28 22:00-03','2025-03-01 06:00-03',$3)`,
            [eu.empresa,eu.id,JSON.stringify([{inicio:'2025-02-28T23:45:00-03',fim:'2025-03-01T00:15:00-03'}])]);
        await db.exec('alter table livro_ponto enable trigger suiri_zz_proteger_descansos;reset suiri.interno');
        for (const fim of ['2025-02-28 23:59-03','2025-03-01 00:00-03','2025-03-01 06:00-03']){
            await db.query(`insert into suiri_historico_tarefas(empresa_id,tarefa_id,concluida_em,registro)
                values($1,$2,$3,$4)`,[eu.empresa,crypto.randomUUID(),fim,JSON.stringify({
                    suiri_finalizado_por:eu.id,assumido_por:eu.id,suiri_execucao_pontos:crypto.randomUUID()})]);
        }
        const virada=(await db.query(`select suiri_private.familia_semanas(p,'2025-02-24 00:00-03','2025-03-02 18:00-03')->0 s
            from perfis p where id=$1`,[eu.id])).rows[0].s;
        assert.deepEqual(virada.por_mes,{
            '2025-02':{missoes_concluidas:1,segundos_trabalhados:6300},
            '2025-03':{missoes_concluidas:2,segundos_trabalhados:20700}
        });
        assert.deepEqual([virada.segundos_trabalhados,virada.missoes_concluidas],[27000,3]);
        await pref(eu,'pessoal',{campos:[]});
        await pref(eu,'pessoal',{campos:somente});
        assert.equal((await trocar('sincronizar',{},hash3)).estado,'sem_vinculo');
        const hash4='a'.repeat(64);
        await trocar('autorizar',{...dados,campos:['contribuicoes']},hash4);
        const atual=(await trocar('sincronizar',{},hash4)).semanas;
        assert.equal(atual.length,1);
        assert.deepEqual([atual[0].parcial,atual[0].segundos_trabalhados,atual[0].missoes_concluidas],[true,null,0]);
        await db.query('update suiri_private.vinculos_empresa set ativo=false where usuario_id=$1',[eu.id]);
        await db.query('update suiri_private.vinculos_empresa set ativo=true where usuario_id=$1',[eu.id]);
        assert.equal((await trocar('sincronizar',{},hash4)).estado,'sem_vinculo');
        console.log(tipo,'Jornada semanal, missões, virada do domingo, folha, consumo, vales, folgas, XP, privacidade e revogação passaram.');
    } catch(e) {console.error(e.message, e.detail,e.where,e.position,e.stack?.split('\n').slice(0,3));process.exitCode=1;}
    finally{await db.close();}
}
