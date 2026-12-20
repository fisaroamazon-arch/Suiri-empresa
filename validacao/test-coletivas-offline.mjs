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

    await db.exec('create role service_role');
    for(const nome of ['21_NOTIFICACOES_PUSH','22_NOTIFICACOES_DETALHADAS','28_PRIVACIDADE_DE_ALERTAS','41_CONCILIACAO_MISSOES_OFFLINE','41_CONCILIACAO_MISSOES_OFFLINE','42_GPS_OFFLINE','43_MISSOES_COLETIVAS_OFFLINE','43_MISSOES_COLETIVAS_OFFLINE']) await db.exec(fs.readFileSync('banco/'+nome+'.sql','utf8'));
    const [admin,pessoa,colega,externo]=Array.from({length:4},()=>crypto.randomUUID());
    for(const [i,u] of [admin,pessoa,colega,externo].entries()){
        await db.query('insert into auth.users(id,email) values($1,$2)',[u,'missao-offline'+i+'@example.test']);
        await como(db,u,'select suiri_vincular_empresa($1,$2,$3)',[u===externo?documentosTeste.outraEmpresa:documentosTeste.principal,'Pessoa '+i,'{"nome_fantasia":"Empresa teste"}']);
    }
    const emp=(await como(db,pessoa,'select public.suiri_acesso_empresa_v1() as r')).rows[0].r.empresa_id;
    const outra=(await como(db,externo,'select public.suiri_acesso_empresa_v1() as r')).rows[0].r.empresa_id;
    let dia=(await db.query("select ((now() at time zone 'America/Sao_Paulo')::date-1)::text as d")).rows[0].d;
    let base=Date.parse(dia+'T06:00:00-03:00');
    const iso=min=>new Date(base+min*60000).toISOString();
    await db.query('update suiri_private.vigencia_pontos_jornada set desde=$1,taxa_atual_desde=$1',[iso(-4320)]);

    const criar=async(titulo,recorrente=false,itens=[])=>String((await como(db,admin,"insert into public.tarefas(empresa_id,titulo,status,criado_por,subitens,criado_em,recorrente) values($1,$2,'pendente',$3,$4,$5,$6) returning id",[emp,titulo,admin,JSON.stringify(itens),iso(-2880),recorrente])).rows[0].id);
    const ref=async(u,id)=>(await como(db,u,'select public.suiri_referencias_missoes_offline_v2($1,$2) as r',[emp,[id]])).rows[0].r[id];
    const enviar=async(u,e)=>(await como(db,u,'select public.suiri_receber_evento_offline_v1($1,$2) as r',[emp,JSON.stringify(e)])).rows[0].r;
    const previa=async(id,u=admin)=>(await como(db,u,'select public.suiri_previa_coletiva_offline_v1($1,$2,$3) as r',[emp,dia,id])).rows[0].r;
    const aplicar=async(id,token,u=admin)=>(await como(db,u,'select public.suiri_conciliar_coletiva_offline_v1($1,$2,$3,$4,$5) as r',[emp,dia,id,token,'Conferência das evidências individuais e dos dispositivos'])).rows[0].r;
    const ev=(lote,ordem,tipo,min,id,version,props={})=>({id:crypto.randomUUID(),lote,ordem,tipo,tarefa:id,item:'',execucao:version.dados.suiri_execucao_pontos||'',descricao:'Ação',estado_base:version.dados.status,ref_missao:version.hash,ocorrido_ms:base+min*60000,captura_ms:base+60000,decorrido_ms:(min-1)*60000,boot_igual:true,...props});
    const point=async u=>{
        const l=crypto.randomUUID();
        for(const [i,t,min] of [[1,'ponto_entrada',0],[2,'ponto_saida',480]])await enviar(u,{id:crypto.randomUUID(),lote:l,ordem:i,tipo:t,tarefa:'',item:'',execucao:'',descricao:'Ponto',estado_base:'sem_registro',ocorrido_ms:base+min*60000,captura_ms:base-60000,decorrido_ms:(min+1)*60000,boot_igual:true});
        const p=(await como(db,admin,'select public.suiri_previa_jornada_offline_v1($1,$2,$3) as r',[emp,u,dia])).rows[0].r;
        assert.equal(p.elegivel,true,JSON.stringify(p.problemas));
        await como(db,admin,'select public.suiri_conciliar_jornada_offline_v1($1,$2,$3,$4,$5)',[emp,u,dia,p.previa,'Conferência de ponto independente']);
    };
    await point(pessoa);await point(colega);
    const task=await criar('Equipe',false,[{id:'a',texto:'Item A',concluido:false},{id:'b',texto:'Item B',concluido:false}]);
    const a=await ref(pessoa,task),b=await ref(colega,task);assert.equal(a.fluxo,2);assert.equal(a.hash,b.hash);
    const l1=crypto.randomUUID(),l2=crypto.randomUUID();
    const start=ev(l1,1,'missao_inicio',10,task,a),own=ev(l1,2,'subtarefa_concluir',20,task,a,{item:'a'}),end=ev(l1,3,'missao_fim',100,task,a);
    const join=ev(l2,1,'missao_apoio_inicio',30,task,b),help=ev(l2,2,'subtarefa_concluir',40,task,b,{item:'b'}),confirm=ev(l2,3,'missao_apoio_fim',101,task,b);
    // Lotes recebidos fora de ordem e por pessoas diferentes.
    await enviar(pessoa,end);await enviar(colega,help);await enviar(pessoa,own);await enviar(pessoa,start);await enviar(colega,join);
    let v=await previa(task);assert.ok(v.problemas.includes('apoio_sem_confirmacao'));await assert.rejects(()=>aplicar(task,v.previa));
    await enviar(colega,confirm);v=await previa(task);assert.equal(v.elegivel,true,JSON.stringify(v.problemas));
    assert.deepEqual(v.participantes.map(x=>x.segundos).sort((a,b)=>a-b),[4200,5400]);
    await assert.rejects(()=>previa(task,pessoa));await assert.rejects(()=>previa(task,externo));await assert.rejects(()=>aplicar(task,v.previa,pessoa));
    const r=await aplicar(task,v.previa);assert.equal(r.conciliada,true);assert.equal((await aplicar(task,v.previa)).repetida,true);
    const t=(await db.query('select * from public.tarefas where id::text=$1',[task])).rows[0];assert.equal(t.suiri_finalizado_por,pessoa);assert.equal(t.subitens[0].feito_por,pessoa);assert.equal(t.subitens[1].feito_por,colega);
    assert.equal(t.suiri_execucao_pontos,r.execucao);
    const intervals=(await db.query('select perfil_id,extract(epoch from fim-inicio)::int as s from suiri_private.atividade_pontos where execucao=$1 order by s',[r.execucao])).rows;
    assert.deepEqual(intervals.map(x=>x.s),[4200,5400]);
    const xp=async u=>Number((await db.query('select total from suiri_private.total_pontos_jornada($1,$2,$3)',[iso(0),iso(480),u])).rows[0].total);
    assert.equal(await xp(pessoa),49800);assert.equal(await xp(colega),49400);
    // Late conflicting claim blocks any new replay.
    await enviar(colega,ev(crypto.randomUUID(),1,'missao_inicio',5,task,b));assert.equal((await previa(task)).elegivel,false);
    const disputa=await criar('Dois responsáveis');const ra=await ref(pessoa,disputa),rb=await ref(colega,disputa);
    const da=crypto.randomUUID(),dd=crypto.randomUUID();
    await enviar(pessoa,ev(da,1,'missao_inicio',120,disputa,ra));await enviar(colega,ev(dd,1,'missao_inicio',121,disputa,rb));await enviar(pessoa,ev(da,2,'missao_fim',130,disputa,ra));
    assert.ok((await previa(disputa)).problemas.includes('conflito_equipe'));
    const stale=await criar('Checklist alterado',false,[{id:'old',texto:'Original',concluido:false}]);const sr=await ref(pessoa,stale),sl=crypto.randomUUID();
    await enviar(pessoa,ev(sl,1,'missao_inicio',132,stale,sr));await enviar(pessoa,ev(sl,2,'subtarefa_concluir',134,stale,sr,{item:'old'}));await enviar(pessoa,ev(sl,3,'missao_fim',136,stale,sr));
    assert.equal((await previa(stale)).elegivel,true);
    await como(db,admin,'update public.tarefas set titulo=$1 where id::text=$2',['Definição nova',stale]);
    assert.ok((await previa(stale)).problemas.includes('versao_missao'));
    const parou=await criar('Pausa exige revisão',true),pr=await ref(pessoa,parou),pl=crypto.randomUUID();
    await enviar(pessoa,ev(pl,1,'missao_inicio',137,parou,pr));await enviar(pessoa,ev(pl,2,'missao_pausa',138,parou,pr));await enviar(pessoa,ev(pl,3,'missao_retorno',139,parou,pr));await enviar(pessoa,ev(pl,4,'missao_fim',140,parou,pr));
    assert.ok((await previa(parou)).problemas.includes('pausa_coletiva'));
    await assert.rejects(()=>como(db,pessoa,'select * from suiri_private.conciliacoes_coletivas_offline'));
    // Continuação de execução online: fixture usa o contexto interno apenas para fixar o relógio histórico.
    const online=await criar('Já iniciada online');
    await db.exec("begin; select set_config('suiri.interno','sim',true);");
    await db.query("insert into suiri_private.replay_missao_ctx values(pg_backend_pid(),txid_current(),$1,$2,$3,$4)",[emp,online,pessoa,iso(150)]);
    await db.query("update public.tarefas set status='em_andamento',hora_inicio=$1,assumido_por=$2 where id::text=$3",[iso(150),pessoa,online]);
    await db.exec("delete from suiri_private.replay_missao_ctx;commit;");
    const on=await ref(pessoa,online),lo=crypto.randomUUID(),oldExec=on.dados.suiri_execucao_pontos;
    await enviar(pessoa,ev(lo,1,'missao_fim',190,online,on,{captura_ms:base+160*60000,decorrido_ms:30*60000}));
    v=await previa(online);assert.equal(v.elegivel,true,JSON.stringify(v.problemas));assert.equal((await aplicar(online,v.previa)).execucao,oldExec);
    // Rotina em uma data anterior e outra após o reinício; um histórico por ocorrência.
    const dia2=dia,base2=base;dia=new Date(base-86400000).toISOString().slice(0,10);base-=86400000;
    await point(pessoa);
    const rotina=await criar('Rotina',true),rr=await ref(pessoa,rotina),lr=crypto.randomUUID();
    await enviar(pessoa,ev(lr,1,'missao_inicio',20,rotina,rr));await enviar(pessoa,ev(lr,2,'missao_fim',50,rotina,rr));
    v=await previa(rotina);assert.equal(v.elegivel,true,JSON.stringify(v.problemas));const first=await aplicar(rotina,v.previa);
    dia=dia2;base=base2;
    await db.query('select suiri_private.reiniciar_rotinas($1,$2)',[emp,iso(1)]);
    const rr2=await ref(pessoa,rotina);assert.notEqual(rr2.hash,rr.hash);const lr2=crypto.randomUUID();
    await enviar(pessoa,ev(lr2,1,'missao_inicio',200,rotina,rr2));await enviar(pessoa,ev(lr2,2,'missao_fim',230,rotina,rr2));
    v=await previa(rotina);assert.equal(v.elegivel,true,JSON.stringify(v.problemas));const second=await aplicar(rotina,v.previa);
    assert.notEqual(first.execucao,second.execucao);
    assert.equal(Number((await db.query('select count(*) n from public.suiri_historico_tarefas where tarefa_id=$1',[rotina])).rows[0].n),2);
    console.log('Missões coletivas: autoria, intervalos, ordem, idempotência, conflito, continuação e duas ocorrências PASS');
}finally{await db.close();}
