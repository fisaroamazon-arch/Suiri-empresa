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
    for(const nome of ['21_NOTIFICACOES_PUSH','22_NOTIFICACOES_DETALHADAS','28_PRIVACIDADE_DE_ALERTAS','41_CONCILIACAO_MISSOES_OFFLINE','41_CONCILIACAO_MISSOES_OFFLINE','42_GPS_OFFLINE']) await db.exec(fs.readFileSync('banco/'+nome+'.sql','utf8'));
    const [admin,pessoa,colega,externo]=Array.from({length:4},()=>crypto.randomUUID());
    for(const [i,u] of [admin,pessoa,colega,externo].entries()){
        await db.query('insert into auth.users(id,email) values($1,$2)',[u,'missao-offline'+i+'@example.test']);
        await como(db,u,'select suiri_vincular_empresa($1,$2,$3)',[u===externo?documentosTeste.outraEmpresa:documentosTeste.principal,'Pessoa '+i,'{"nome_fantasia":"Empresa teste"}']);
    }
    const emp=(await como(db,pessoa,'select public.suiri_acesso_empresa_v1() as r')).rows[0].r.empresa_id;
    const outra=(await como(db,externo,'select public.suiri_acesso_empresa_v1() as r')).rows[0].r.empresa_id;
    const dia=(await db.query("select ((now() at time zone 'America/Sao_Paulo')::date-1)::text as d")).rows[0].d;
    const base=Date.parse(dia+'T06:00:00-03:00');
    const iso=min=>new Date(base+min*60000).toISOString();
    await db.query('update suiri_private.vigencia_pontos_jornada set desde=$1,taxa_atual_desde=$1',[iso(-1440)]);
    const criar=async(titulo,subitens=[])=>{
        const id=(await como(db,admin,"insert into public.tarefas(empresa_id,titulo,status,criado_por,subitens,criado_em) values($1,$2,'pendente',$3,$4,$5) returning id",[emp,titulo,admin,JSON.stringify(subitens),iso(-120)])).rows[0].id;
        return String(id);
    };
    const tarefa=await criar('Missão 1',[{id:'item1',texto:'Obrigatória',concluido:false},{id:'item2',texto:'Opcional',opcional:true,concluido:false}]);
    const tarefa2=await criar('Missão 2');
    const velha=await criar('Missão alterada');
    const semversao=await criar('Missão sem referência');
    const referencias=async(u,ids,e=emp)=>(await como(db,u,'select public.suiri_referencias_missoes_offline_v1($1,$2) as r',[e,ids])).rows[0].r;
    const refs=await referencias(pessoa,[tarefa,tarefa2,velha,semversao]);
    assert.match(refs[tarefa].hash,/^[0-9a-f]{64}$/);
    assert.deepEqual(await referencias(externo,[tarefa],outra),{});
    await assert.rejects(()=>referencias(externo,[tarefa],emp));
    const ev=(lote,ordem,tipo,min,props={})=>({id:crypto.randomUUID(),lote,ordem,tipo,tarefa:'',item:'',execucao:'',descricao:'Ação',estado_base:'sem_registro',ocorrido_ms:base+min*60000,captura_ms:base-60000,decorrido_ms:(min+1)*60000,boot_igual:true,...props});
    const miss=(lote,ordem,tipo,min,id=tarefa,props={})=>ev(lote,ordem,tipo,min,{tarefa:id,estado_base:'pendente',ref_missao:refs[id].hash,...props});
    const enviar=async(u,event,e=emp)=>(await como(db,u,'select public.suiri_receber_evento_offline_v1($1,$2) as r',[e,JSON.stringify(event)])).rows[0].r;
    const prever=async(u,p,t,e=emp)=>(await como(db,u,'select public.suiri_previa_missao_offline_v1($1,$2,$3,$4) as r',[e,p,dia,t])).rows[0].r;
    const aplicar=async(u,p,t,token,e=emp)=>(await como(db,u,'select public.suiri_conciliar_missao_offline_v1($1,$2,$3,$4,$5,$6) as r',[e,p,dia,t,token,'Verifiquei os registros de contingência e a execução individual'])).rows[0].r;
    const l=crypto.randomUUID();
    const eventos=[
        ev(l,1,'ponto_entrada',0),miss(l,2,'missao_inicio',30),miss(l,3,'subtarefa_concluir',45,tarefa,{item:'item1'}),
        miss(l,4,'missao_pausa',60),miss(l,5,'missao_inicio',70,tarefa2),miss(l,6,'missao_retorno',90),
        miss(l,7,'missao_fim',150),miss(l,8,'missao_fim',180,tarefa2),
        ev(l,9,'ponto_pausa',200),ev(l,10,'ponto_retorno',260),ev(l,11,'ponto_saida',480)
    ];
    // Recebimento invertido: relógio local determina a sequência.
    for(const e of [...eventos].reverse())await enviar(pessoa,e);
    assert.ok((await prever(admin,pessoa,tarefa)).problemas.includes('ponto_oficial_necessario'));
    const jornada=(await como(db,admin,'select public.suiri_previa_jornada_offline_v1($1,$2,$3) as r',[emp,pessoa,dia])).rows[0].r;
    assert.equal(jornada.elegivel,true,JSON.stringify(jornada.problemas));
    await como(db,admin,'select public.suiri_conciliar_jornada_offline_v1($1,$2,$3,$4,$5)',[emp,pessoa,dia,jornada.previa,'Verificado registro de contingência']);
    const plano=await prever(admin,pessoa,tarefa);
    assert.equal(plano.elegivel,true,JSON.stringify(plano.problemas));assert.equal(plano.segundos_ativos,90*60);
    await assert.rejects(()=>aplicar(pessoa,pessoa,tarefa,plano.previa));
    await assert.rejects(()=>prever(externo,pessoa,tarefa,outra));
    await assert.rejects(()=>prever(colega,pessoa,tarefa));
    await assert.rejects(()=>como(db,pessoa,'select * from suiri_private.replay_missao_ctx'));
    await assert.rejects(()=>aplicar(admin,pessoa,tarefa,'falso'));
    // Um conflito recebe horário anterior, embora tenha sido sincronizado depois.
    const disputa=miss(crypto.randomUUID(),1,'missao_inicio',20);
    await enviar(colega,disputa);
    assert.ok((await prever(admin,pessoa,tarefa)).problemas.includes('conflito_equipe'));
    await assert.rejects(()=>aplicar(admin,pessoa,tarefa,plano.previa));
    await como(db,admin,"select public.suiri_revisar_evento_offline_v1($1,$2,'recusado',$3)",[colega,disputa.id,'Após conferência, não corresponde à execução efetiva']);
    const final=await prever(admin,pessoa,tarefa);assert.equal(final.elegivel,true);
    const r=await aplicar(admin,pessoa,tarefa,final.previa);
    assert.equal(r.conciliada,true);assert.equal((await aplicar(admin,pessoa,tarefa,final.previa)).repetida,true);
    const t=(await db.query('select * from tarefas where id::text=$1',[tarefa])).rows[0];
    assert.equal(t.status,'concluida');assert.equal(t.suiri_finalizado_por,pessoa);assert.equal(t.assumido_por,pessoa);
    assert.equal(Date.parse(t.suiri_pontos_inicio),Date.parse(iso(30)));
    assert.equal(Date.parse(t.suiri_pontos_fim),Date.parse(iso(150)));
    assert.equal(Number(t.suiri_pausa_total_ms),1800000);
    assert.equal(t.subitens[0].feito_por,pessoa);assert.equal(Date.parse(t.subitens[0].concluido_em),Date.parse(iso(45)));
    const intervalos=(await db.query('select inicio,fim from suiri_private.atividade_pontos where execucao=$1 order by inicio',[r.execucao])).rows;
    assert.deepEqual(intervalos.map(x=>[Date.parse(x.inicio),Date.parse(x.fim)]),[[Date.parse(iso(30)),Date.parse(iso(60))],[Date.parse(iso(90)),Date.parse(iso(150))]]);
    assert.equal((await db.query('select count(*)::int as n from suiri_private.replay_missao_ctx')).rows[0].n,0);
    const h=(await db.query('select registro from suiri_historico_tarefas where tarefa_id=$1',[tarefa])).rows[0].registro;
    assert.equal(h.suiri_finalizado_por,pessoa);assert.equal(Date.parse(h.hora_fim),Date.parse(iso(150)));
    const plano2=await prever(admin,pessoa,tarefa2);assert.equal(plano2.elegivel,true,JSON.stringify(plano2.problemas));
    await aplicar(admin,pessoa,tarefa2,plano2.previa);
    // Atividade efetiva: 30 min + 110 min = 140 min, sem duplicar a sobreposição.
    const xp=(await db.query("select total from suiri_private.total_pontos_jornada($1,$2,$3)",[iso(0),iso(480),pessoa])).rows[0];
    assert.equal(Number(xp.total),44800); // 420 base + 28 bônus
    const tardio=miss(crypto.randomUUID(),1,'missao_inicio',10);await enviar(colega,tardio);
    assert.ok((await prever(admin,pessoa,tarefa)).problemas.includes('conflito_equipe'));
    assert.equal((await db.query('select count(*)::int as n from suiri_private.conciliacoes_missoes_offline')).rows[0].n,2);
    // Uma versão de missão alterada jamais é reaplicada contra a definição atual.
    const lv=crypto.randomUUID();await enviar(pessoa,miss(lv,1,'missao_inicio',10,velha));await enviar(pessoa,miss(lv,2,'missao_fim',20,velha));
    await como(db,admin,'update tarefas set titulo=$1 where id::text=$2',['Título atualizado',velha]);
    assert.ok((await prever(admin,pessoa,velha)).problemas.includes('versao_missao'));
    // Cópia antiga 4.4.44/45 continua recepcionável, mas não autoriza conclusão oficial.
    const ls=crypto.randomUUID();const antigo1=miss(ls,1,'missao_inicio',10,semversao);const antigo2=miss(ls,2,'missao_fim',20,semversao);
    delete antigo1.ref_missao;delete antigo2.ref_missao;await enviar(pessoa,antigo1);await enviar(pessoa,antigo2);
    assert.ok((await prever(admin,pessoa,semversao)).problemas.includes('versao_missao'));
    // O relógio normal não foi alterado para ações online.
    const online=await criar('Missão online');const antes=Date.now();
    await como(db,pessoa,"update tarefas set status='em_andamento',assumido_por=$1,hora_inicio=now() where id::text=$2",[pessoa,online]);
    const normal=(await db.query('select suiri_pontos_inicio from tarefas where id::text=$1',[online])).rows[0];
    assert.ok(Date.parse(normal.suiri_pontos_inicio)>=antes-1000);
    console.log('Missões offline: relógios, histórico, autor, checklist, conflitos, idempotência, união de XP e fluxo online PASS');
}finally{await db.close();}
