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
    for(const nome of ['21_NOTIFICACOES_PUSH','22_NOTIFICACOES_DETALHADAS','28_PRIVACIDADE_DE_ALERTAS','41_CONCILIACAO_MISSOES_OFFLINE','41_CONCILIACAO_MISSOES_OFFLINE']) await db.exec(fs.readFileSync('banco/'+nome+'.sql','utf8'));
    for(const nome of ['42_GPS_OFFLINE','42_GPS_OFFLINE','43_MISSOES_COLETIVAS_OFFLINE'])await db.exec(fs.readFileSync('banco/'+nome+'.sql','utf8'));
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

    await db.query('update public.empresas set ponto_latitude=-27,ponto_longitude=-48,ponto_raio_m=50 where id::text=$1',[emp]);
    const policy=async(u=pessoa)=>(await como(db,u,'select public.suiri_politica_gps_offline_v1($1) as r',[emp])).rows[0].r;
    const regra=(await policy()).regra;assert.match(regra,/^[a-f0-9]{64}$/);assert.equal((await policy()).exigir,true);
    await assert.rejects(()=>policy(externo));
    const gps={regra,latitude:-27,longitude:-48,precisao:5,idade_ms:1000,simulado:false,provedor:'gps'};
    const ev=(lote,ordem,tipo,min,props={})=>({id:crypto.randomUUID(),lote,ordem,tipo,tarefa:'',item:'',execucao:'',descricao:'Ação',estado_base:'sem_registro',ocorrido_ms:base+min*60000,captura_ms:base-60000,decorrido_ms:(min+1)*60000,boot_igual:true,...props});
    const enviar=async(u,event)=>(await como(db,u,'select public.suiri_receber_evento_offline_v1($1,$2) as r',[emp,JSON.stringify(event)])).rows[0].r;
    const prever=async(u)=>(await como(db,admin,'select public.suiri_previa_jornada_offline_v1($1,$2,$3) as r',[emp,u,dia])).rows[0].r;
    const lot=crypto.randomUUID(),entrada=ev(lot,1,'ponto_entrada',0,{gps}),saida=ev(lot,2,'ponto_saida',480,{gps});
    await enviar(pessoa,entrada);await enviar(pessoa,saida);await enviar(pessoa,entrada);
    await assert.rejects(()=>enviar(pessoa,{...entrada,gps:{...gps,longitude:-48.001}}));
    const rows=(await db.query('select evento,gps_selo,conteudo_hash from suiri_private.eventos_offline where perfil_id=$1',[pessoa])).rows;
    assert.equal(rows.length,2);for(const r of rows){assert.equal(r.gps_selo.validado,true);assert.ok(!('gps' in r.evento));assert.match(r.conteudo_hash,/^[a-f0-9]{64}$/);}
    const p=await prever(pessoa);assert.equal(p.elegivel,true,JSON.stringify(p.problemas));
    assert.equal(p.evidencias[0].gps.validado,true);
    const listed=(await como(db,pessoa,'select public.suiri_listar_eventos_offline_v1(false,false) as r')).rows[0].r;
    assert.equal(listed[0].gps_selo.validado,true);assert.ok(!JSON.stringify(listed).includes('latitude'));
    const l2=crypto.randomUUID();await enviar(colega,ev(l2,1,'ponto_entrada',0));await enviar(colega,ev(l2,2,'ponto_saida',480,{gps:{...gps,simulado:true}}));
    assert.ok((await prever(colega)).problemas.includes('gps_ausente'));
    for(const [patch,motivo] of [[{idade_ms:31000},'leitura_antiga'],[{longitude:-48.005},'fora_ou_impreciso'],[{precisao:80},'impreciso'],[{simulado:true},'simulado']]){
        const r=(await db.query('select suiri_private.validar_gps_offline($1,$2) as r',[emp,JSON.stringify({...gps,...patch})])).rows[0].r;
        assert.equal(r.validado,false);assert.equal(r.motivo,motivo);
    }
    await db.query('update public.empresas set ponto_raio_m=70 where id::text=$1',[emp]);
    assert.ok((await prever(pessoa)).problemas.includes('gps_ausente'));
    await db.query('update public.empresas set ponto_raio_m=50 where id::text=$1',[emp]);
    await como(db,admin,'select public.suiri_conciliar_jornada_offline_v1($1,$2,$3,$4,$5)',[emp,pessoa,dia,p.previa,'Conferência independente do ponto e da área']);
    console.log('GPS offline: privacidade, regra, repetição, validação, mudança de área e conciliação PASS');
}finally{await db.close();}
