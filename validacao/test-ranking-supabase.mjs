import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';

const {API_URL, DB_URL, ANON_KEY, SERVICE_ROLE_KEY} = JSON.parse(readFileSync(0, 'utf8'));
assert.ok(ANON_KEY && SERVICE_ROLE_KEY, 'O Supabase local precisa fornecer as chaves locais.');
for (const endpoint of [API_URL, DB_URL]) {
    assert.equal(new URL(endpoint).hostname, '127.0.0.1', 'Use somente um Supabase local e descartável.');
}

const sql = input => execFileSync('psql', [DB_URL, '-X', '-q', '-v', 'ON_ERROR_STOP=1'], {
    input, stdio: ['pipe', 'inherit', 'inherit']
});
const ler = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const fixture = ler('./schema-fixture.sql');
sql(fixture.slice(fixture.indexOf('create table public.empresas')));
sql(`alter table public.perfis
     alter column permissoes_socio drop default,
     alter column permissoes_gerente drop default;
     alter table public.perfis
     alter column permissoes_socio type jsonb using to_jsonb(permissoes_socio),
     alter column permissoes_gerente type jsonb using to_jsonb(permissoes_gerente);
     alter table public.perfis
     alter column permissoes_socio set default '[]'::jsonb,
     alter column permissoes_gerente set default '[]'::jsonb;`);
for (const arquivo of ['01_ATUALIZACAO', '02_CONSUMO_APROVACOES', '06_PONTUACAO_TAREFAS', '09_CONFIGURACAO_MODULOS', '10_RANKING_POR_EMPRESA']) {
    sql(ler('../banco/' + arquivo + '.sql'));
}

async function chamar(path, token, body, key = ANON_KEY) {
    const resposta = await fetch(API_URL + path, {
        method: 'POST',
        headers: {apikey: key, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
        body: JSON.stringify(body)
    });
    return {ok: resposta.ok, status: resposta.status, data: resposta.status === 204 ? null : await resposta.json()};
}
const rpc = (nome, token, body = {}) => chamar('/rest/v1/rpc/' + nome, token, body);

async function criarMembro(nome, email, cnpj, modelo = null) {
    const password = randomBytes(24).toString('hex');
    const user_metadata = modelo ? {nome, suiri_cnpj: cnpj, suiri_empresa: {nome_fantasia: 'Empresa de teste', modelo}} : {};
    const cadastro = await chamar('/auth/v1/admin/users', SERVICE_ROLE_KEY,
        {email, password, email_confirm: true, user_metadata}, SERVICE_ROLE_KEY);
    assert.ok(cadastro.ok, 'Cadastro da conta fictícia falhou (HTTP ' + cadastro.status + ').');
    const login = await chamar('/auth/v1/token?grant_type=password', ANON_KEY, {email, password});
    const token = login.data.access_token;
    assert.ok(login.ok && token, 'Login de teste falhou (HTTP ' + login.status + ').');
    const vinculo = await rpc('suiri_vincular_empresa', token, {
        p_cnpj: cnpj, p_nome: nome, p_empresa: {nome_fantasia: 'Empresa de teste'}
    });
    assert.ok(vinculo.ok, 'Vínculo da conta fictícia falhou (HTTP ' + vinculo.status + ').');
    return token;
}

const admin = await criarMembro('Admin A', 'admin-a@example.com', '19131243000197');
const membro = await criarMembro('Membro A', 'membro-a@example.com', '19131243000197');
const externo = await criarMembro('Admin B', 'admin-b@example.com', '00000000000191');

const migracaoVinculos = ler('../banco/11_VINCULOS_E_ACESSO_POR_EMPRESA.sql');
sql(migracaoVinculos);
const novo = await criarMembro('Membro B', 'membro-b@example.com', '00000000000191');
const acesso = async token => {
    const resposta = await rpc('suiri_acesso_empresa_v1', token);
    assert.ok(resposta.ok, 'Consulta do vínculo falhou (HTTP ' + resposta.status + ').');
    return resposta.data;
};
const empresaA = (await acesso(admin)).empresa_id;
const empresaB = (await acesso(externo)).empresa_id;
assert.notEqual(empresaA, empresaB);
assert.equal((await acesso(admin)).is_admin, true);
assert.equal((await acesso(membro)).empresa_id, empresaA);
assert.equal((await acesso(novo)).empresa_id, empresaB);
assert.equal((await acesso(novo)).is_admin, false);
assert.ok(!(await rpc('suiri_acesso_empresa_v1', ANON_KEY)).ok);

const ranking = async token => {
    const r = await rpc('suiri_campeoes_mes', token);
    assert.ok(r.ok, 'Consulta do ranking falhou (HTTP ' + r.status + ').');
    return r.data;
};
const configurar = (token, habilitado) => rpc('suiri_configurar_modulo_v1', token, {p_modulo: 'ranking', p_habilitado: habilitado});
const depositarPontos = () => sql(`
    insert into suiri_private.pontos_execucao (empresa_id, perfil_id, execucao, fim, pontos_centavos)
    select empresa_id, id, gen_random_uuid(), now(), 250 from public.perfis where nome = 'Membro A'
`);

depositarPontos();
const resultadoInicial = await ranking(membro);
assert.equal(resultadoInicial.habilitado, true);
assert.equal(resultadoInicial.participantes.find(p => p.voce).pontos, 2.5);
assert.equal((await configurar(membro, false)).status, 403);
assert.ok(!(await rpc('suiri_campeoes_mes', ANON_KEY)).ok);
assert.equal((await configurar(admin, false)).data, false);
assert.deepEqual((await rpc('suiri_modulos_v1', membro)).data, [{modulo: 'ranking', habilitado: false}]);
assert.equal((await ranking(membro)).habilitado, false);
assert.deepEqual((await ranking(membro)).participantes, []);
assert.equal((await ranking(externo)).habilitado, true);
assert.deepEqual((await ranking(externo)).participantes.map(p => p.nome), ['Admin B', 'Membro B']);
depositarPontos();
assert.equal((await configurar(admin, true)).data, true);
assert.equal((await ranking(membro)).participantes.find(p => p.voce).pontos, 5);
console.log('Supabase local: Auth, Data API, administração, isolamento e histórico do ranking passaram.');

sql(`update suiri_private.vinculos_empresa vinculo set ativo = false
     from public.perfis perfil where perfil.id = vinculo.usuario_id and perfil.nome = 'Membro A'`);
sql(migracaoVinculos);
assert.equal(await acesso(membro), null);
assert.deepEqual((await rpc('suiri_modulos_v1', membro)).data, []);
assert.equal((await ranking(membro)).habilitado, false);
assert.equal((await acesso(novo)).empresa_id, empresaB);
console.log('Supabase local: vínculos anteriores, novos cadastros, inativação e isolamento passaram.');

const migracaoDependencias = ler('../banco/12_DEPENDENCIAS_MODULOS.sql');
sql(migracaoDependencias);
const modulos = async (token, versao = 'v2') => {
    const nome = 'suiri_modulos_' + versao;
    let resposta = await rpc(nome, token);
    // A Data API recarrega o catálogo de funções de forma assíncrona após a migração.
    for (let tentativa = 0; resposta.data.code === 'PGRST202' && tentativa < 15; tentativa++) {
        await new Promise(resolve => setTimeout(resolve, 200));
        resposta = await rpc(nome, token);
    }
    assert.ok(resposta.ok, 'Consulta de módulos falhou (HTTP ' + resposta.status + ', ' + (resposta.data.code || 'sem código') + ').');
    return resposta.data;
};
assert.deepEqual(await modulos(admin), [{
    modulo: 'ranking', habilitado: true,
    dependencias: [{modulo: 'tarefas', nome: 'Tarefas', habilitado: true}]
}]);
assert.deepEqual(await modulos(admin, 'v1'), [{modulo: 'ranking', habilitado: true}]);
assert.equal((await rpc('suiri_configurar_modulo_v1', admin, {p_modulo: 'tarefas', p_habilitado: false})).data.code, '22023');
assert.ok(!(await rpc('suiri_modulos_v2', ANON_KEY)).ok);
assert.deepEqual(await modulos(membro), []);

sql(`
    insert into suiri_private.catalogo_modulos (codigo, nome, habilitado_por_padrao)
    values ('teste_a', 'Módulo A', false), ('teste_b', 'Módulo B', false), ('teste_c', 'Módulo C', false);
    insert into suiri_private.dependencias_modulos (modulo, requer)
    values ('teste_c', 'teste_b'), ('teste_b', 'teste_a');

    do $$
    begin
        begin
            insert into suiri_private.dependencias_modulos (modulo, requer) values ('teste_a', 'teste_c');
        exception when check_violation then return;
        end;
        raise exception 'O catálogo aceitou uma dependência circular.';
    end $$;
`);
const alterarTeste = (token, chave, valor) => rpc('suiri_configurar_modulo_v1', token, {
    p_modulo: 'teste_' + chave, p_habilitado: valor
});
assert.equal((await alterarTeste(admin, 'c', true)).data.code, '23514');
assert.equal((await alterarTeste(admin, 'a', true)).data, true);

const concorrentes = await Promise.all([alterarTeste(admin, 'a', false), alterarTeste(admin, 'b', true)]);
assert.equal(concorrentes.filter(r => r.ok).length, 1);
const desligarA = concorrentes[0].ok;
if (desligarA) {
    assert.equal((await alterarTeste(admin, 'a', true)).data, true);
    assert.equal((await alterarTeste(admin, 'b', true)).data, true);
}

assert.equal((await alterarTeste(admin, 'c', true)).data, true);
assert.equal((await alterarTeste(admin, 'a', false)).data.code, '23514');
assert.equal((await modulos(externo)).find(item => item.modulo === 'teste_c').habilitado, false);
assert.equal((await alterarTeste(admin, 'c', false)).data, false);
assert.equal((await alterarTeste(admin, 'b', false)).data, false);
assert.equal((await alterarTeste(admin, 'a', false)).data, false);
sql(migracaoDependencias);
assert.equal((await modulos(admin)).find(item => item.modulo === 'ranking').habilitado, true);
console.log('Supabase local: dependências de módulos, isolamento, concorrência e proteção contra ciclos passaram.');

async function aguardarCatalogo(consultar) {
    let resposta = await consultar();
    // As migrações são testadas com a Data API já em execução.
    const cachePendente = new Set(['PGRST202', 'PGRST204', 'PGRST205']);
    for (let tentativa = 0; cachePendente.has(resposta.data?.code) && tentativa < 16; tentativa++) {
        await new Promise(resolve => setTimeout(resolve, 500));
        resposta = await consultar();
    }
    return resposta;
}

sql(ler('../banco/13_MODELOS_E_SETORES_EMPRESA.sql'));
sql("notify pgrst, 'reload schema'");
const adminMercado = await criarMembro('Admin Mercado', 'admin-mercado@example.com', '11222333000181', 'mercado');
const catalogo = await aguardarCatalogo(async () => {
    const resposta = await fetch(API_URL + '/rest/v1/suiri_modelos_segmento?select=codigo', {
        headers: {apikey: ANON_KEY, Authorization: 'Bearer ' + ANON_KEY}
    });
    return {ok: resposta.ok, status: resposta.status, data: await resposta.json()};
});
assert.ok(catalogo.ok, `Catálogo de segmentos: HTTP ${catalogo.status} ${catalogo.data?.code || ''}`);
assert.equal(catalogo.data.length, 10);

const setores = async token => {
    const resposta = await rpc('suiri_setores_empresa_v1', token);
    assert.ok(resposta.ok);
    return resposta.data;
};
const salvarSetor = (token, codigo, nome) => rpc('suiri_salvar_setor_empresa_v1', token, {p_codigo: codigo, p_nome: nome});
assert.equal((await setores(adminMercado)).modelo, 'mercado');
assert.equal((await setores(admin)).modelo, null);
assert.equal((await salvarSetor(novo, null, 'Setor sem autorização')).status, 403);
const criado = await salvarSetor(admin, null, 'Eventos do restaurante');
assert.ok(criado.ok);
const codigoSetor = criado.data.setores.find(item => item.nome === 'Eventos do restaurante').codigo;
assert.equal((await salvarSetor(adminMercado, codigoSetor, 'Outro setor')).data.code, '22023');
assert.ok((await salvarSetor(admin, 'cozinha', 'Produção')).ok);
const restaurante = await rpc('suiri_aplicar_modelo_empresa_v1', admin, {p_modelo: 'restaurante'});
assert.ok(restaurante.ok);
assert.equal(restaurante.data.modelo, 'restaurante');
assert.equal(restaurante.data.setores.find(item => item.codigo === 'cozinha').nome, 'Produção');
assert.equal((await setores(adminMercado)).modelo, 'mercado');
console.log('Supabase local: CNAE selecionável, cadastros, catálogo e setores por empresa passaram.');

sql(ler('../banco/14_ULTIMA_REALIZACAO_TAREFAS.sql'));
sql("notify pgrst, 'reload schema'");
sql(`
    begin;
    set local suiri.interno = 'sim';

    insert into public.tarefas (id, empresa_id, titulo, criado_por, assumido_por, status, recorrente, hora_fim)
    select '1f106d26-dc24-40a3-914c-a63594f8e06b', empresa_id, 'Rotina antiga', id, id, 'concluida', true, '2024-01-14 12:40:00Z'
    from public.perfis where nome = 'Admin A';

    update public.tarefas set status = 'pendente', hora_fim = null, assumido_por = null
    where id = '1f106d26-dc24-40a3-914c-a63594f8e06b';
    commit;
`);
const tarefaMissao = '1f106d26-dc24-40a3-914c-a63594f8e06b';
const ultimasRealizacoes = token => rpc('suiri_ultima_realizacao_tarefas_v1', token);
const ultimaMissao = await aguardarCatalogo(() => ultimasRealizacoes(admin));
assert.ok(ultimaMissao.ok, `Última realização: HTTP ${ultimaMissao.status} ${ultimaMissao.data?.code || ''}`);
assert.equal(Date.parse(ultimaMissao.data[tarefaMissao].concluida_em), Date.parse('2024-01-14T12:40:00Z'));
assert.deepEqual((await ultimasRealizacoes(externo)).data, {});
assert.deepEqual((await ultimasRealizacoes(membro)).data, {});
assert.ok(!(await ultimasRealizacoes(ANON_KEY)).ok);

const consultaMissao = new URLSearchParams({
    select: 'concluida_em,responsavel_id:registro->>assumido_por',
    empresa_id: 'eq.' + empresaA,
    tarefa_id: 'eq.' + tarefaMissao,
    order: 'concluida_em.desc',
    limit: '11'
});
const historicoMissao = token => fetch(API_URL + '/rest/v1/suiri_historico_tarefas?' + consultaMissao, {
    headers: {apikey: ANON_KEY, Authorization: 'Bearer ' + token}
});
const respostaMissao = await historicoMissao(admin);
assert.ok(respostaMissao.ok);
const linhasMissao = await respostaMissao.json();
assert.equal(linhasMissao.length, 1);
assert.equal(linhasMissao[0].responsavel_id, ultimaMissao.data[tarefaMissao].responsavel_id);
assert.deepEqual(await (await historicoMissao(externo)).json(), []);
console.log('Supabase local: última realização após reinício, histórico pela Data API e isolamento passaram.');

sql(ler('../banco/15_EXECUCAO_E_EDICAO_DE_TAREFAS.sql'));
sql("notify pgrst, 'reload schema'");
const tarefaExecucao = '620a259e-0dc7-4a43-8400-ba2e5f5c2538';
sql(`
    begin;
    set local suiri.interno = 'sim';
    insert into tarefas (id, empresa_id, titulo, criado_por, assumido_por, status, hora_inicio, subitens)
    select '${tarefaExecucao}', empresa_id, 'Rotina para pausar', id, id, 'em_andamento', now(),
        '[{"id":"a","texto":"Conferir","concluido":false}]'
    from perfis where nome = 'Admin A';
    commit;
`);
const cronometrar = (token, acao, subitem = null) => rpc('suiri_acao_tarefa_v1', token, {
    p_tarefa: tarefaExecucao, p_acao: acao, p_subitem: subitem
});
const iniciouItem = await aguardarCatalogo(() => cronometrar(admin, 'iniciar_item', 'a'));
assert.ok(iniciouItem.ok, `Iniciar item: HTTP ${iniciouItem.status} ${iniciouItem.data?.code || ''}`);
assert.equal((await cronometrar(externo, 'pausar')).status, 403);
assert.ok((await cronometrar(admin, 'pausar')).ok);
assert.equal((await cronometrar(admin, 'concluir_item', 'a')).data.code, '22023');
assert.ok((await cronometrar(admin, 'retomar')).ok);
assert.ok((await cronometrar(admin, 'concluir_item', 'a')).ok);
const edicaoAoVivo = {
    p_tarefa: tarefaExecucao, p_dados: {
        titulo: 'Rotina revisada', categoria: 'bonus', prioridade: '2', recorrente: true,
        horario_reinicio: '01:00', suiri_inicio_previsto: '08:00', suiri_checklist_obrigatorio: false,
        subitens: [{id: 'a', texto: 'Conferir materiais'}]
    }
};
assert.ok((await aguardarCatalogo(() => rpc('suiri_editar_tarefa_v1', admin, edicaoAoVivo))).ok);
assert.equal((await rpc('suiri_editar_tarefa_v1', externo, edicaoAoVivo)).status, 403);
const resultadoExecucao = await fetch(API_URL + '/rest/v1/tarefas?id=eq.' + tarefaExecucao
    + '&select=suiri_inicio_previsto,suiri_pausa_inicio,suiri_checklist_obrigatorio,subitens', {
    headers: {apikey: ANON_KEY, Authorization: 'Bearer ' + admin}
});
assert.ok(resultadoExecucao.ok);
const [registroExecucao] = await resultadoExecucao.json();
assert.equal(registroExecucao.suiri_checklist_obrigatorio, false);
assert.equal(registroExecucao.suiri_inicio_previsto, '08:00:00');
assert.equal(registroExecucao.suiri_pausa_inicio, null);
assert.equal(registroExecucao.subitens[0].texto, 'Conferir materiais');
assert.ok(registroExecucao.subitens[0].concluido_em);
assert.ok(registroExecucao.subitens[0].duracao_segundos >= 0);
console.log('Supabase local: pausa, horários por item, edição e isolamento das tarefas passaram.');

sql(ler('../banco/16_NAVEGACAO_POR_EMPRESA.sql'));
sql("notify pgrst, 'reload schema'");
const verAtalhos = token => rpc('suiri_navegacao_empresa_v1', token);
const gravarAtalhos = (token, atalhos) => rpc('suiri_salvar_navegacao_empresa_v1', token, {p_atalhos: atalhos});
const padraoNav = await aguardarCatalogo(() => verAtalhos(admin));
assert.ok(padraoNav.ok);
assert.equal(padraoNav.data.atalhos, null);
assert.equal((await gravarAtalhos(novo, ['operacao', 'perfil'])).status, 403);
const ordemRestaurante = ['gestao', 'operacao', 'perfil'];
const ordemMercado = ['perfil', 'operacao', 'painel', 'relatorios'];
assert.deepEqual((await gravarAtalhos(admin, ordemRestaurante)).data.atalhos, ordemRestaurante);
assert.deepEqual((await gravarAtalhos(adminMercado, ordemMercado)).data.atalhos, ordemMercado);
assert.deepEqual((await verAtalhos(admin)).data.atalhos, ordemRestaurante);
assert.deepEqual((await verAtalhos(adminMercado)).data.atalhos, ordemMercado);
assert.equal((await verAtalhos(novo)).data.atalhos, null);
assert.equal((await gravarAtalhos(admin, ['operacao', 'admin'])).data.code, '22023');
assert.ok(!(await verAtalhos(ANON_KEY)).ok);
assert.equal((await verAtalhos(membro)).data, null);
assert.equal((await gravarAtalhos(admin, null)).data.atalhos, null);
assert.deepEqual((await verAtalhos(adminMercado)).data.atalhos, ordemMercado);
console.log('Supabase local: ordem, visibilidade e restauração dos atalhos isoladas por empresa.');

sql(ler('../banco/17_HORARIOS_DA_EMPRESA.sql'));
const lerHorariosEmpresa = token => fetch(API_URL + '/rest/v1/empresas?select=suiri_historico_inicio,suiri_entrada_prevista', {
    headers: {apikey: ANON_KEY, Authorization: 'Bearer ' + token}
});
const salvarHorariosEmpresa = (token, horas) => fetch(API_URL + '/rest/v1/empresas?id=eq.' + empresaA, {
    method: 'PATCH', headers: {apikey: ANON_KEY, Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json', Prefer: 'return=representation'}, body: JSON.stringify(horas)
});
const padraoHorarios = await aguardarCatalogo(async () => {
    const r = await lerHorariosEmpresa(admin);
    return {ok: r.ok, data: await r.json()};
});
assert.ok(padraoHorarios.ok);
assert.deepEqual(padraoHorarios.data, [{suiri_historico_inicio: '06:00:00', suiri_entrada_prevista: '09:30:00'}]);
const novosHorarios = await aguardarCatalogo(async () => {
    const r = await salvarHorariosEmpresa(admin, {suiri_historico_inicio: '07:00', suiri_entrada_prevista: '10:00'});
    return {ok: r.ok, status: r.status, data: await r.json()};
});
assert.ok(novosHorarios.ok, `Salvar horários: HTTP ${novosHorarios.status} ${novosHorarios.data?.code || ''}`);
assert.equal(novosHorarios.data[0].suiri_historico_inicio, '07:00:00');
assert.deepEqual(await (await salvarHorariosEmpresa(externo, {suiri_historico_inicio: '08:00'})).json(), []);
assert.equal((await (await lerHorariosEmpresa(externo)).json())[0].suiri_historico_inicio, '06:00:00');
const invalidoHorario = await salvarHorariosEmpresa(admin, {suiri_historico_inicio: '23:40'});
assert.ok(!invalidoHorario.ok);
assert.equal((await invalidoHorario.json()).code, '23514');
console.log('Supabase local: horários da empresa, validação e isolamento passaram.');

const migracaoXp = ler('../banco/18_PROGRESSO_DAS_TAREFAS.sql');
sql(migracaoXp);
sql(migracaoXp);
const antesXp = await ranking(admin);
sql(`
    insert into suiri_private.pontos_execucao (empresa_id, perfil_id, execucao, fim, pontos_centavos)
    select empresa_id, id, gen_random_uuid(), '2020-01-15T12:00:00Z', 7500
    from public.perfis where nome = 'Admin A'
`);
const depoisXp = await ranking(admin);
assert.equal(depoisXp.xp_acumulado, antesXp.xp_acumulado + 75);
assert.deepEqual(depoisXp.participantes, antesXp.participantes);
assert.ok(depoisXp.participantes.every(pessoa => !Object.hasOwn(pessoa, 'xp_acumulado')));
assert.equal((await ranking(externo)).xp_acumulado, 0);
assert.equal((await ranking(membro)).xp_acumulado, undefined);
assert.equal((await configurar(admin, false)).data, false);
assert.equal((await ranking(admin)).xp_acumulado, undefined);
assert.equal((await configurar(admin, true)).data, true);
assert.equal((await ranking(admin)).xp_acumulado, depoisXp.xp_acumulado);
console.log('Supabase local: XP acumulado isolado e ranking mensal preservado.');

sql(ler('../banco/19_CONFIGURACAO_RECOMPENSAS.sql'));
const lerRecompensas = token => rpc('suiri_recompensas_v1', token);
const alterarRecompensas = (token, modo, versao) => rpc('suiri_salvar_recompensas_v1', token, {
    p_versao: versao,
    p_configuracao: {
        modo, dinheiro: 'folha', centavos_por_100: 800,
        catalogo: [{nome: 'Vale de consumo', tipo: 'consumo', pontos: 400}]
    }
});
const regrasIniciais = await aguardarCatalogo(() => lerRecompensas(admin));
assert.ok(regrasIniciais.ok);
assert.equal(regrasIniciais.data.versao, 0);
assert.equal((await lerRecompensas(novo)).data, null);
assert.ok(!(await lerRecompensas(ANON_KEY)).ok);
assert.equal((await alterarRecompensas(novo, 'ranking', 0)).status, 403);
assert.equal((await alterarRecompensas(admin, 'ranking', 0)).data.versao, 1);
assert.equal((await ranking(admin)).xp_acumulado, undefined);
assert.equal((await ranking(admin)).somente_ranking, true);
assert.deepEqual((await ranking(admin)).participantes, depoisXp.participantes);
assert.equal((await lerRecompensas(externo)).data.versao, 0);
assert.equal((await alterarRecompensas(admin, 'recompensas', 0)).data.code, '40001');
assert.equal((await alterarRecompensas(admin, 'recompensas', 1)).data.configuracao.centavos_por_100, 800);
assert.equal((await ranking(admin)).xp_acumulado, depoisXp.xp_acumulado);
console.log('Supabase local: configuração de recompensas, isolamento e modo só ranking passaram.');

const migracaoDescanso = ler('../banco/20_MOMENTOS_DE_DESCANSO.sql');
sql(migracaoDescanso);
sql(migracaoDescanso);
const turnoDescanso = '055ef0eb-b725-454f-924e-f81011145bdd';
sql(`
    begin;
    set local suiri.interno = 'sim';
    insert into public.livro_ponto (id, perfil_id, empresa_id, data_registro, horario_entrada, status_turno)
    select '${turnoDescanso}', id, empresa_id, current_date, now() - interval '1 hour', 'presente'
    from public.perfis where nome = 'Membro B';
    commit;
`);
const descanso = (token, iniciar, quantidade) => rpc('suiri_registrar_descanso_v1', token, {
    p_turno: turnoDescanso, p_iniciar: iniciar, p_quantidade: quantidade
});
assert.ok(!(await aguardarCatalogo(() => descanso(ANON_KEY, true, 0))).ok);
assert.equal((await aguardarCatalogo(() => descanso(admin, true, 0))).data.code, '22023');
assert.equal((await descanso(novo, true, 0)).data[0].fim, null);
assert.equal((await descanso(novo, true, 0)).data.code, '40001');
assert.ok((await descanso(novo, false, 1)).data[0].fim);
assert.equal((await descanso(novo, true, 1)).data[1].fim, null);
const testarEncerrar = await fetch(API_URL + '/rest/v1/livro_ponto?id=eq.' + turnoDescanso, {
    method: 'PATCH',
    headers: {apikey: ANON_KEY, Authorization: 'Bearer ' + novo, 'Content-Type': 'application/json', Prefer: 'return=representation'},
    body: JSON.stringify({horario_saida: new Date().toISOString(), status_turno: 'presente'})
});
const registrosDescanso = await testarEncerrar.json();
assert.ok(testarEncerrar.ok, JSON.stringify(registrosDescanso));
const ultimoDescanso = registrosDescanso[0].suiri_descansos[1];
assert.equal(Date.parse(ultimoDescanso.fim), Math.max(
    Date.parse(registrosDescanso[0].horario_saida), Date.parse(ultimoDescanso.inicio)));
assert.equal((await descanso(novo, false, 2)).data.code, '22023');
console.log('Supabase local: descanso isolado, horários do servidor, reenvio e fechamento do turno passaram.');

sql(ler('../banco/21_NOTIFICACOES_PUSH.sql'));
const configPush = {
    p_instalacao: crypto.randomUUID(), p_sessao: crypto.randomUUID(),
    p_token: 'token-fcm-ficticio-' + randomBytes(20).toString('hex'), p_categorias: ['mural']
};
const cadastroPush = await aguardarCatalogo(() => rpc('suiri_push_registrar_v1', novo, configPush));
assert.ok(cadastroPush.ok, JSON.stringify(cadastroPush.data));
assert.equal(cadastroPush.data, false);
assert.ok(!(await rpc('suiri_push_registrar_v1', ANON_KEY, configPush)).ok);
assert.ok(!(await rpc('suiri_push_reservar_v1', novo)).ok);
sql(`
    begin;
    set local suiri.interno = 'sim';
    insert into public.avisos (empresa_id, criado_por, titulo, mensagem, setor_destino)
    select empresa_id, id, 'Aviso do teste push', 'Esta mensagem fica no Supabase', 'todos'
    from public.perfis where nome in ('Admin A','Membro B');
    commit;
`);
const lotePush = await rpc('suiri_push_reservar_v1', SERVICE_ROLE_KEY);
assert.ok(lotePush.ok, JSON.stringify(lotePush.data));
assert.equal(lotePush.data.length, 1);
assert.equal(lotePush.data[0].categoria, 'mural');
assert.equal(lotePush.data[0].sessao, configPush.p_sessao);
assert.ok(!JSON.stringify(lotePush.data).includes('Esta mensagem fica no Supabase'));
assert.equal((await rpc('suiri_push_registrar_v1', novo, configPush)).data, true);
console.log('Supabase local: RPC de aparelho protegido, fila exclusiva do servidor e avisos isolados.');
