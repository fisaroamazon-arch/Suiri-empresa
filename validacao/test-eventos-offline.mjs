import assert from 'node:assert/strict';
import fs from 'node:fs';
import {criarBanco,como} from './test-db.mjs';
import {documentosTeste} from './dados-ficticios.mjs';
const db=await criarBanco();
try{
    await db.exec(fs.readFileSync('banco/06_PONTUACAO_TAREFAS.sql','utf8'));
    await db.exec("create schema cron; create function cron.schedule(text,text,text) returns integer language sql as 'select 1';");
    await db.exec(fs.readFileSync('banco/07_REINICIO_PROGRAMADO.sql','utf8').replace('create extension if not exists pg_cron;', ''));
    for(const nome of ['02_CONSUMO_APROVACOES','15_EXECUCAO_E_EDICAO_DE_TAREFAS','09_CONFIGURACAO_MODULOS','10_RANKING_POR_EMPRESA','11_VINCULOS_E_ACESSO_POR_EMPRESA','12_DEPENDENCIAS_MODULOS','17_HORARIOS_DA_EMPRESA','18_PROGRESSO_DAS_TAREFAS','19_CONFIGURACAO_RECOMPENSAS','20_MOMENTOS_DE_DESCANSO','25_PONTUACAO_POR_JORNADA','26_LIVRE_PONTO_E_CARGOS','27_AGENDA_DE_ROTINAS']) await db.exec(fs.readFileSync('banco/'+nome+'.sql','utf8'));
    await db.exec(fs.readFileSync('supabase/migrations/20261219154809_execucao_missoes_por_participante.sql','utf8'));
    await db.exec(fs.readFileSync('supabase/migrations/20261219212000_participacao_missoes_central.sql','utf8'));
    await db.exec(fs.readFileSync('banco/39_EVENTOS_OFFLINE.sql','utf8'));
    await db.exec(fs.readFileSync('banco/39_EVENTOS_OFFLINE.sql','utf8'));
    const [admin,pessoa,colega,externo]=Array.from({length:4},()=>crypto.randomUUID());
    for(const [i,u] of [admin,pessoa,colega,externo].entries()){
        await db.query('insert into auth.users(id,email) values($1,$2)',[u,'offline'+i+'@example.test']);
        await como(db,u,'select suiri_vincular_empresa($1,$2,$3)',[u===externo?documentosTeste.outraEmpresa:documentosTeste.principal,'Pessoa '+i,'{"nome_fantasia":"Empresa teste"}']);
    }
    const empresa=(await como(db,pessoa,'select public.suiri_acesso_empresa_v1() as acesso')).rows[0].acesso.empresa_id;
    const outra=(await como(db,externo,'select public.suiri_acesso_empresa_v1() as acesso')).rows[0].acesso.empresa_id;
    const tarefa=(await como(db,admin,"insert into public.tarefas(empresa_id,titulo,status,criado_por)values($1,'Missão teste','pendente',$2)returning id",[empresa,admin])).rows[0].id;
    const agora=Date.now(), lote=crypto.randomUUID();
    const ev=(props={})=>({id:crypto.randomUUID(),lote,ordem:1,tipo:'missao_inicio',tarefa:String(tarefa),item:'',execucao:'',descricao:'Missão teste',estado_base:'pendente',ocorrido_ms:agora-60000,captura_ms:agora-120000,decorrido_ms:60000,boot_igual:true,...props});
    const enviar=async(u,event,e=empresa)=>(await como(db,u,'select public.suiri_receber_evento_offline_v1($1,$2) as r',[e,JSON.stringify(event)])).rows[0].r;
    const listar=async(u,equipe=false,pendentes=true)=>(await como(db,u,'select public.suiri_listar_eventos_offline_v1($1,$2) as r',[equipe,pendentes])).rows[0].r;
    const revisar=async(u,perfil,id,estado,motivo)=>(await como(db,u,'select public.suiri_revisar_evento_offline_v1($1,$2,$3,$4) as r',[perfil,id,estado,motivo])).rows[0].r;
    const a=ev(),r=await enviar(pessoa,a);
    assert.equal(r.id,a.id);assert.equal(r.estado,'pendente');
    assert.deepEqual(await enviar(pessoa,a),r);
    await assert.rejects(()=>enviar(pessoa,{...a,descricao:'alteração'}));
    await assert.rejects(()=>enviar(pessoa,ev())); // lote/ordem collision
    await assert.rejects(()=>enviar(externo,a));
    await assert.rejects(()=>enviar(pessoa,a,outra));
    await assert.rejects(()=>como(db,pessoa,'select * from suiri_private.eventos_offline'));
    assert.equal((await listar(pessoa)).length,1);
    assert.equal((await listar(colega)).length,0);
    await assert.rejects(()=>listar(pessoa,true));
    assert.equal((await listar(externo,true)).length,0);
    const b=ev({id:crypto.randomUUID(),lote:crypto.randomUUID(),ocorrido_ms:agora-90000,decorrido_ms:30000});
    await enviar(colega,b); // sent second but captured earlier
    const equipe=await listar(admin,true);
    assert.deepEqual(equipe.map(x=>x.id),[b.id,a.id]);
    assert.ok(equipe.every(x=>x.possivel_conflito));
    assert.ok(Date.parse(equipe[0].recebido_em)>=Date.parse(equipe[1].recebido_em));
    assert.equal(equipe[1].relogio_suspeito,false);
    assert.equal(equipe[1].referencia_atual,true);
    const ponto=ev({ordem:2,tipo:'ponto_entrada',tarefa:'',descricao:'Entrada',ocorrido_ms:agora+600000,boot_igual:false});
    await enviar(pessoa,ponto);
    assert.equal((await listar(pessoa)).find(x=>x.id===ponto.id).relogio_suspeito,true);
    const bloqueios=(await como(db,pessoa,'select public.suiri_bloqueios_offline_v1() as r')).rows[0].r;
    assert.equal(bloqueios.habilitado,true);assert.ok(bloqueios.tarefas.includes(String(tarefa)));assert.equal(bloqueios.ponto,true);
    await assert.rejects(()=>revisar(pessoa,pessoa,a.id,'conferido','Justificativa'));
    assert.equal(await revisar(externo,pessoa,a.id,'recusado','Outra empresa'),false);
    assert.equal(await revisar(admin,pessoa,a.id,'conferido','Conferência manual do registro'),true);
    assert.equal(await revisar(admin,pessoa,a.id,'recusado','Outra decisão'),false);
    assert.equal((await listar(pessoa,false,false)).find(x=>x.id===a.id).estado,'conferido');
    assert.equal((await db.query('select status from tarefas where id=$1',[tarefa])).rows[0].status,'pendente');
    assert.equal((await db.query('select count(*)::int as n from livro_ponto')).rows[0].n,0);
    await db.query('update suiri_private.vinculos_empresa set ativo=false where usuario_id=$1',[pessoa]);
    await assert.rejects(()=>enviar(pessoa,ev({ordem:3})));
    console.log('Eventos offline: idempotência, ordem declarada x recebimento, conflitos, relógio, isolamento, revisão sem efeito operacional e revogação PASS');
}finally{await db.close();}
