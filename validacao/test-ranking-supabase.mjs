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
for (const arquivo of ['01_ATUALIZACAO', '06_PONTUACAO_TAREFAS', '09_CONFIGURACAO_MODULOS', '10_RANKING_POR_EMPRESA']) {
    sql(ler('../banco/' + arquivo + '.sql'));
}

async function chamar(path, token, body, key = ANON_KEY) {
    const resposta = await fetch(API_URL + path, {
        method: 'POST',
        headers: {apikey: key, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
        body: JSON.stringify(body)
    });
    return {ok: resposta.ok, status: resposta.status, data: await resposta.json()};
}
const rpc = (nome, token, body = {}) => chamar('/rest/v1/rpc/' + nome, token, body);

async function criarMembro(nome, email, cnpj) {
    const password = randomBytes(24).toString('hex');
    const cadastro = await chamar('/auth/v1/admin/users', SERVICE_ROLE_KEY, {email, password, email_confirm: true}, SERVICE_ROLE_KEY);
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
assert.deepEqual((await ranking(externo)).participantes.map(p => p.nome), ['Admin B']);
depositarPontos();
assert.equal((await configurar(admin, true)).data, true);
assert.equal((await ranking(membro)).participantes.find(p => p.voce).pontos, 5);
console.log('Supabase local: Auth, Data API, administração, isolamento e histórico do ranking passaram.');
