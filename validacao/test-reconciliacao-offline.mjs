import assert from 'node:assert/strict';
import fs from 'node:fs';
import {criarBanco,como} from './test-db.mjs';
import {documentosTeste} from './dados-ficticios.mjs';
const db=await criarBanco(process.argv.includes('--bigint')?'bigint':'uuid');
try{
    await db.exec(fs.readFileSync('banco/06_PONTUACAO_TAREFAS.sql','utf8'));
    await db.exec("create schema cron; create function cron.schedule(text,text,text) returns integer language sql as 'select 1';");
    await db.exec(fs.readFileSync('banco/07_REINICIO_PROGRAMADO.sql','utf8').replace('create extension if not exists pg_cron;', ''));
    for(const nome of ['02_CONSUMO_APROVACOES','15_EXECUCAO_E_EDICAO_DE_TAREFAS','09_CONFIGURACAO_MODULOS','10_RANKING_POR_EMPRESA','11_VINCULOS_E_ACESSO_POR_EMPRESA','12_DEPENDENCIAS_MODULOS','17_HORARIOS_DA_EMPRESA','18_PROGRESSO_DAS_TAREFAS','19_CONFIGURACAO_RECOMPENSAS','20_MOMENTOS_DE_DESCANSO','25_PONTUACAO_POR_JORNADA','26_LIVRE_PONTO_E_CARGOS','27_AGENDA_DE_ROTINAS']) await db.exec(fs.readFileSync('banco/'+nome+'.sql','utf8'));
    await db.exec(fs.readFileSync('supabase/migrations/20261219154809_execucao_missoes_por_participante.sql','utf8'));
    await db.exec(fs.readFileSync('supabase/migrations/20261219212000_participacao_missoes_central.sql','utf8'));
    await db.exec(fs.readFileSync('banco/39_EVENTOS_OFFLINE.sql','utf8'));
    await db.exec(fs.readFileSync('banco/39_EVENTOS_OFFLINE.sql','utf8'));
    for(const nome of ['03_LOCALIZACAO_EMPRESA','34_TAXAS_XP_E_HISTORICO','37_FECHAMENTO_DE_PAGAMENTO','40_RECONCILIACAO_OFFLINE','40_RECONCILIACAO_OFFLINE']) await db.exec(fs.readFileSync('banco/'+nome+'.sql','utf8'));
    const [admin,pessoa,colega,externo,atrasado,restrito,folha]=Array.from({length:7},()=>crypto.randomUUID());
    for(const [i,u] of [admin,pessoa,colega,externo,atrasado,restrito,folha].entries()){
        await db.query('insert into auth.users(id,email) values($1,$2)',[u,'reconciliar'+i+'@example.test']);
        await como(db,u,'select suiri_vincular_empresa($1,$2,$3)',[u===externo?documentosTeste.outraEmpresa:documentosTeste.principal,'Pessoa '+i,'{"nome_fantasia":"Empresa teste"}']);
    }
    const emp=(await como(db,pessoa,'select public.suiri_acesso_empresa_v1() as r')).rows[0].r.empresa_id;
    const outra=(await como(db,externo,'select public.suiri_acesso_empresa_v1() as r')).rows[0].r.empresa_id;
    const dia=(await db.query("select ((now() at time zone 'America/Sao_Paulo')::date-1)::text as d")).rows[0].d;
    const base=Date.parse(dia+'T06:00:00-03:00');
    await db.query('update suiri_private.vigencia_pontos_jornada set desde=$1,taxa_atual_desde=$1',[new Date(base-86400000).toISOString()]);
    const tarefa=(await como(db,admin,"insert into public.tarefas(empresa_id,titulo,status,criado_por)values($1,'Missão teste','pendente',$2)returning id",[emp,admin])).rows[0].id;
    const tarefa2=(await como(db,admin,"insert into public.tarefas(empresa_id,titulo,status,criado_por)values($1,'Missão sobreposta','pendente',$2)returning id",[emp,admin])).rows[0].id;
    const ev=(lote,ordem,tipo,min,props={})=>({id:crypto.randomUUID(),lote,ordem,tipo,tarefa:'',item:'',execucao:'',descricao:'Ação',estado_base:'sem_registro',ocorrido_ms:base+min*60000,captura_ms:base-60000,decorrido_ms:(min+1)*60000,boot_igual:true,...props});
    const miss=(lote,ordem,tipo,min,id=tarefa)=>ev(lote,ordem,tipo,min,{tarefa:String(id),estado_base:'pendente'});
    const enviar=async(u,event,e=emp)=>(await como(db,u,'select public.suiri_receber_evento_offline_v1($1,$2) as r',[e,JSON.stringify(event)])).rows[0].r;
    const prever=async(u,p=u,e=emp)=>(await como(db,u,'select public.suiri_previa_jornada_offline_v1($1,$2,$3) as r',[e,p,dia])).rows[0].r;
    const aplicar=async(u,p,token,e=emp)=>(await como(db,u,'select public.suiri_conciliar_jornada_offline_v1($1,$2,$3,$4,$5) as r',[e,p,dia,token,'Conferido com o registro de contingência da empresa'])).rows[0].r;
    const turnos=async(p)=>(await db.query('select * from public.livro_ponto where perfil_id=$1',[p])).rows;
    const l=crypto.randomUUID();
    const entrada=ev(l,1,'ponto_entrada',0);
    const pausa=ev(l,6,'ponto_pausa',180),retorno=ev(l,7,'ponto_retorno',240),saida=ev(l,8,'ponto_saida',480);
    const lista=[entrada,miss(l,2,'missao_inicio',30),miss(l,3,'missao_inicio',60,tarefa2),miss(l,4,'missao_fim',120),miss(l,5,'missao_fim',150,tarefa2),pausa,retorno,saida];
    // A recepção em ordem inversa não muda o cálculo nem concede prioridade.
    await enviar(pessoa,saida);
    assert.equal((await prever(pessoa)).elegivel,false);
    for(const e of lista.slice(0,-1).reverse())await enviar(pessoa,e);
    const plano=await prever(pessoa);
    assert.equal(plano.elegivel,true,JSON.stringify(plano.problemas));
    assert.equal(plano.segundos_trabalhados,7*3600);
    assert.equal(plano.segundos_missao_compativeis,2*3600); // sobreposições contam uma vez
    assert.deepEqual(plano.eventos_ponto,[entrada.id,pausa.id,retorno.id,saida.id]);
    assert.equal(plano.missoes.length,2);
    assert.equal((await turnos(pessoa)).length,0);
    await assert.rejects(()=>aplicar(pessoa,pessoa,plano.previa));
    await assert.rejects(()=>prever(pessoa,colega));
    await assert.rejects(()=>prever(externo,pessoa,outra));
    await assert.rejects(()=>aplicar(admin,pessoa,'preview-obsoleta'));
    const equipes=(await como(db,admin,'select public.suiri_jornadas_offline_v1($1,$2,true) as r',[emp,dia])).rows[0].r;
    assert.ok(equipes.some(p=>p.perfil_id===pessoa));
    await assert.rejects(()=>como(db,pessoa,'select public.suiri_jornadas_offline_v1($1,$2,true)',[emp,dia]));
    // Outro aparelho declara a mesma missão mais cedo e só envia depois. Sem vencedor automático.
    const l2=crypto.randomUUID();
    await enviar(colega,miss(l2,1,'missao_inicio',20));
    const conflito=await prever(admin,pessoa);
    assert.equal(conflito.segundos_missao_compativeis,90*60);
    assert.ok(conflito.missoes.find(m=>m.tarefa===String(tarefa)).conflitos.includes('conflito_equipe'));
    const detalhes=conflito.missoes.find(m=>m.tarefa===String(tarefa)).concorrentes;
    assert.equal(detalhes[0].nome,'Pessoa 2'); // declarou mais cedo, chegou depois
    assert.ok(Date.parse(detalhes[0].recebido_em)>=Date.parse(detalhes[1].recebido_em));
    assert.deepEqual((await prever(pessoa)).missoes.find(m=>m.tarefa===String(tarefa)).concorrentes,[]);
    await assert.rejects(()=>aplicar(admin,pessoa,plano.previa));
    // Só a jornada é aplicada: as missões e o bônus correspondente continuam provisórios.
    const importado=await aplicar(admin,pessoa,conflito.previa);
    assert.equal(importado.conciliado,true);assert.equal(importado.repetido,false);
    assert.equal((await aplicar(admin,pessoa,conflito.previa)).repetido,true);
    const ponto=(await turnos(pessoa))[0];assert.equal(ponto.id,importado.ponto_id);
    assert.equal(ponto.suiri_conciliacao_offline,importado.id);
    assert.equal(Date.parse(ponto.horario_entrada),base);assert.equal(Date.parse(ponto.horario_saida),base+480*60000);
    assert.equal(ponto.suiri_descansos.length,1);
    assert.equal((await turnos(pessoa)).length,1);
    const xp=(await db.query("select total from suiri_private.total_pontos_jornada($1,$2,$3)",[new Date(base).toISOString(),new Date(base+480*60000).toISOString(),pessoa])).rows[0];
    // A função usa auth.uid e a empresa da sessão; o último ator foi o administrador ativo.
    assert.equal(Number(xp.total),42000);
    assert.equal((await db.query('select status from tarefas where id=$1',[tarefa])).rows[0].status,'pendente');
    assert.equal((await db.query('select count(*)::int as n from suiri_private.atividade_pontos')).rows[0].n,0);
    assert.equal((await prever(pessoa)).conciliado,true);
    await assert.rejects(()=>como(db,pessoa,"insert into public.livro_ponto(empresa_id,perfil_id,data_registro,status_turno)values($1,$2,$3,'presente')",[emp,pessoa,dia]));
    // Eventos recebidos depois não sobrescrevem a jornada conciliada.
    await enviar(pessoa,ev(crypto.randomUUID(),1,'ponto_entrada',5));
    assert.equal((await prever(pessoa)).elegivel,false);
    assert.equal((await turnos(pessoa)).length,1);
    // GPS exige evidência externa; não se inventa geolocalização.
    const l3=crypto.randomUUID();
    await enviar(restrito,ev(l3,1,'ponto_entrada',0));await enviar(restrito,ev(l3,2,'ponto_saida',480));
    await db.query('update public.empresas set ponto_latitude=-27,ponto_longitude=-48,ponto_raio_m=50 where id::text=$1',[emp]);
    const geo=await prever(admin,restrito);
    assert.ok(geo.problemas.includes('gps_ausente'));await assert.rejects(()=>aplicar(admin,restrito,geo.previa));
    await db.query('update public.empresas set ponto_latitude=null,ponto_longitude=null,ponto_raio_m=null where id::text=$1',[emp]);
    // Lacuna na sequência da fila.
    const l4=crypto.randomUUID();await enviar(atrasado,ev(l4,1,'ponto_entrada',0));await enviar(atrasado,ev(l4,3,'ponto_saida',480));
    const falta=await prever(admin,atrasado);assert.ok(falta.problemas.includes('lote_incompleto_ou_multidia'));await assert.rejects(()=>aplicar(admin,atrasado,falta.previa));
    await enviar(atrasado,ev(l4,2,'ponto_pausa',60,{boot_igual:false}));
    const suspeito=await prever(admin,atrasado);assert.ok(suspeito.problemas.includes('relogio'));
    // Folha fechada e ponto pré-existente são bloqueios independentes.
    const l5=crypto.randomUUID();await enviar(folha,ev(l5,1,'ponto_entrada',0));await enviar(folha,ev(l5,2,'ponto_saida',480));
    await db.query("insert into suiri_private.fechamentos_pagamento(empresa,perfil_id,inicio,fim,resumo) values($1,$2,$3,$3,'{}')",[emp,folha,dia]);
    const fechada=await prever(admin,folha);assert.ok(fechada.problemas.includes('folha_fechada'));await assert.rejects(()=>aplicar(admin,folha,fechada.previa));
    await como(db,admin,"insert into public.livro_ponto(empresa_id,perfil_id,data_registro,status_turno)values($1,$2,$3,'folga')",[emp,restrito,dia]);
    assert.ok((await prever(admin,restrito)).problemas.includes('ponto_existente'));
    await assert.rejects(()=>como(db,pessoa,'select * from suiri_private.conciliacoes_offline'));
    // Excluir um ponto não torna a importação repetível, nem permite falsificar a origem pela API.
    await como(db,admin,'delete from public.livro_ponto where id=$1',[ponto.id]);
    assert.equal((await prever(admin,pessoa)).conciliacao.ponto_presente,false);
    await assert.rejects(()=>aplicar(admin,pessoa,conflito.previa));
    await assert.rejects(()=>como(db,admin,"insert into public.livro_ponto(id,empresa_id,perfil_id,data_registro,status_turno,suiri_conciliacao_offline)values($1,$2,$3,$4,'presente',$5)",[ponto.id,emp,pessoa,dia,importado.id]));
    await assert.rejects(()=>como(db,pessoa,"insert into public.livro_ponto(empresa_id,perfil_id,data_registro,status_turno)values($1,$2,$3,'presente')",[emp,pessoa,dia]));
    await como(db,admin,"insert into public.livro_ponto(empresa_id,perfil_id,data_registro,status_turno)values($1,$2,$3,'folga')",[emp,pessoa,dia]);
    assert.equal((await turnos(pessoa)).length,1);
    console.log('Conciliação offline: ordem, sobreposições, conflito, prévia obsoleta, escopo, GPS, folha, lacuna, idempotência e XP-base oficial PASS');
}finally{await db.close();}
