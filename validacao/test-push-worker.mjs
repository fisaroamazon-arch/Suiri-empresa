import assert from 'node:assert/strict';

const par = await crypto.subtle.generateKey({
    name:'RSASSA-PKCS1-v1_5', modulusLength:2048, publicExponent:new Uint8Array([1,0,1]), hash:'SHA-256'
}, true, ['sign','verify']);
const assinatura = Buffer.from(await crypto.subtle.exportKey('pkcs8',par.privateKey)).toString('base64');
const origem = 'https://suiri-workflow.test';
const ambiente = {
    SUPABASE_URL: origem,
    SUPABASE_SERVICE_ROLE_KEY: 'chave-isolada-do-teste',
    SUIRI_PUSH_WORKER_SECRET: 'segredo-isolado-do-teste',
    SUIRI_FIREBASE_SERVICE_ACCOUNT: JSON.stringify({
        project_id:'suiri-teste', client_email:'envio@example.test',
        private_key:'-----BEGIN PRIVATE KEY-----\n' + assinatura + '\n-----END PRIVATE KEY-----'
    })
};
let handler;
globalThis.Deno = {env:{get:nome => ambiente[nome]}, serve:funcao => { handler = funcao; }};
const etapa = [];
const envios = [];
const confirmacoes = [];
const lote = ['aceito', 'inativo', 'limite'].map((token,i) => ({
    id:String(i+1), reserva:crypto.randomUUID(), token, sessao:crypto.randomUUID(),
    categoria:['mensagem', 'tarefaFim', 'pontoRetorno'][i], evento:String(i+30), instante:'2026-12-01T13:15:00Z',
    conteudo:[null, {nome:'Ana', tarefa:'Organizar o salão', horario:'10:15'}, {nome:'Rui', horario:'10:15'}][i]
}));
lote.push({...lote[0],id:'4',evento:'33',categoria:'teste',conteudo:null});
lote.push({...lote[0],id:'5',evento:'34',categoria:'inteligente',conteudo:{nome:'Pessoa QA',tarefa:'Detalhe confidencial QA'}});

for (const [categoria, referencia] of [
    ['tarefaInicio','tarefa:2026-12-02T12:47:00-03:00'], ['pontoRetorno','ponto:2026-12-02T11:00:00-03:00'],
    ['atraso','conta:2026-12-21'], ['revisao','item:pendente'], ['pedido','id:comprado'],
    ['vencimento','id:2026-12-23:hoje'], ['mensagem','aviso']
]) lote.push({...lote[0],id:String(lote.length+1),evento:String(lote.length+30),categoria,
    conteudo:{referencia,nome:'Ana',tarefa:'Repor guardanapos',horario:'12:47'}});
const fetchOriginal = globalThis.fetch;
globalThis.fetch = async (url, opcoes) => {
    etapa.push(url);
    if (url === 'https://oauth2.googleapis.com/token') {
        const jwt = opcoes.body.get('assertion');
        assert.equal(jwt.split('.').length, 3);
        return Response.json({access_token:'token-de-envio-ficticio'});
    }
    if (url.endsWith('/suiri_push_lembretes_v1')) return new Response(null,{status:204});
    if (url.endsWith('/suiri_push_reservar_v1')) return Response.json(lote);
    if (url.endsWith('/suiri_push_confirmar_v1')) {
        confirmacoes.push(JSON.parse(opcoes.body));
        return new Response(null,{status:204});
    }
    if (url === 'https://fcm.googleapis.com/v1/projects/suiri-teste/messages:send') {
        assert.equal(opcoes.headers.Authorization, 'Bearer token-de-envio-ficticio');
        const {message} = JSON.parse(opcoes.body);
        envios.push(message);
        if (message.token === 'inativo') {
            return Response.json({error:{details:[{errorCode:'UNREGISTERED'}]}}, {status:404});
        }
        if (message.token === 'limite') return Response.json({}, {status:429});
        return Response.json({name:'entrega-ficticia'});
    }
    throw Error('Consulta inesperada no teste sem rede.');
};

try {
    await import('../supabase/functions/suiri-enviar-push/index.ts');
    const destino = origem + '/suiri-enviar-push?lembretes=1';
    assert.equal((await handler(new Request(destino,{method:'POST'}))).status,403);
    assert.equal(etapa.length,0);
    const recebido = await handler(new Request(destino,{method:'POST',headers:{'x-suiri-worker':ambiente.SUIRI_PUSH_WORKER_SECRET}}));
    assert.deepEqual(await recebido.json(),{enviado:9,expirado:1,rejeitado:1,repetir:1});
    assert.ok(etapa[0].endsWith('/suiri_push_lembretes_v1'));
    assert.deepEqual(confirmacoes.map(r=>r.p_resultado).sort(),[...Array(9).fill('enviado'),'expirado','rejeitado','repetir']);
    assert.equal(envios[0].notification,undefined);
    assert.equal(envios[0].data.sessao,lote[0].sessao);
    assert.equal(envios[0].data.categoria,'mensagem');
    assert.match(envios[0].data.detalhe,/Abra o Suíri/);
    const dados = chave => envios.find(e => e.data.chave === chave)?.data;
    assert.equal(dados('tarefaInicio:tarefa:' + Date.parse('2026-12-02T15:47:00Z')).titulo,'Ana iniciou uma tarefa');
    assert.ok(dados('pontoRetorno:ponto:' + Date.parse('2026-12-02T14:00:00Z')));
    assert.match(dados('atraso:conta:2026-12-21').detalhe,/21\/12\/2026/);
    assert.match(dados('revisao:item:pendente').titulo,/aguardando aprovação/);
    assert.match(dados('pedido:id:comprado').titulo,/comprada/);
    assert.match(dados('vencimento:id:2026-12-23:hoje').titulo,/hoje/);
    assert.doesNotMatch(JSON.stringify(dados('mensagem:aviso')), /Ana|guardanapos/);
    const tarefa = envios.find(e => e.data.categoria === 'tarefaFim');
    assert.equal(tarefa.data.titulo,'Ana finalizou uma tarefa');
    assert.equal(tarefa.data.detalhe,'Organizar o salão\nÀs 10:15');
    const pausa = envios.find(e => e.data.categoria === 'pontoRetorno');
    assert.equal(pausa.data.titulo,'Rui retornou da pausa');
    assert.equal(pausa.data.detalhe,'Às 10:15');
    // A categoria legada de teste deixou de ser entregue pelo worker.
    assert.equal(confirmacoes.find(c => c.p_id === '4').p_resultado,'rejeitado');
    assert.ok(!envios.some(e=>e.data.categoria==='teste'));
    assert.equal(envios.length,11);
    assert.ok(envios.every(e=>e.android.ttl==='3600s' && e.android.priority==='high'));
    assert.equal(tarefa.data.sessao,lote[1].sessao);
    const inteligente=envios.find(e=>e.data.categoria==='inteligente');
    assert.match(inteligente.data.titulo,/Suíri Inteligente/);
    assert.match(inteligente.data.detalhe,/Abra o Suíri/);
    assert.doesNotMatch(JSON.stringify(inteligente.data),/Pessoa QA|Detalhe confidencial QA/);
    console.log('Push HTTP v1: sessão, resumo de mensagens, conteúdo operacional, tokens expirados e reenvio passaram.');
} finally {
    globalThis.fetch = fetchOriginal;
    delete globalThis.Deno;
}
