import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setImmediate} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
import {como, criarBanco} from './test-db.mjs';

const ler = nome => readFileSync(nome, 'utf8');
const cnpjA = '19131243000197';
const cnpjB = '00000000000191';
const token = '0d'.repeat(32);

for (const tipo of ['uuid', 'bigint']) {
    const db = await criarBanco(tipo);
    try {
        await db.exec(`
            alter table auth.users add column email_confirmed_at timestamptz,
                add column confirmation_sent_at timestamptz, add column phone text;
            create function auth.jwt() returns jsonb language sql stable as $$
                select nullif(current_setting('request.jwt.claims',true),'')::jsonb
            $$;
        `);
        for (const arquivo of ['02_CONSUMO_APROVACOES', '06_PONTUACAO_TAREFAS', '09_CONFIGURACAO_MODULOS',
            '10_RANKING_POR_EMPRESA', '11_VINCULOS_E_ACESSO_POR_EMPRESA', '29_CONVITES_POR_LINK', '29_CONVITES_POR_LINK']) {
            await db.exec(ler('banco/' + arquivo + '.sql'));
        }

        async function conta(email, confirmada = true) {
            const id = crypto.randomUUID();
            await db.query(`insert into auth.users(id,email,email_confirmed_at,confirmation_sent_at,raw_user_meta_data)
                values($1,$2,case when $3 then now() end,case when $3 then now()-interval '1 minute' end,'{"nome":"Pessoa convidada","is_admin":true}')`,
                [id, email, confirmada]);
            return id;
        }
        async function rpc(uid, nome, args = []) {
            const placeholders = args.map((_, i) => '$' + (i + 1)).join(',');
            return (await como(db, uid, `select public.${nome}(${placeholders}) as resposta`, args)).rows[0].resposta;
        }
        const admin = await conta('admin@example.test');
        const adminB = await conta('outra-empresa@example.test');
        const convidada = await conta('convite@example.test', false);
        const terceira = await conta('colega@example.test');
        const primeiro = await rpc(admin, 'suiri_vincular_empresa', [cnpjA, 'Admin', '{"nome_fantasia":"Empresa A"}']);
        await rpc(adminB, 'suiri_vincular_empresa', [cnpjB, 'Admin B', '{"nome_fantasia":"Empresa B"}']);
        if (tipo === 'uuid') {
            await db.exec('create table if not exists suiri_private.cadastro_global(empresa_id uuid)');
            await db.exec(ler('supabase/migrations/20261228002000_entrada_equipes.sql'));
            await db.exec(ler('supabase/migrations/20261228164211_aprovar_pedidos_equipe.sql'));
            const candidato = await conta('pedido@example.test');
            const codigoEquipe = (await rpc(admin,'suiri_entrada_equipe_v1',['codigo'])).codigo;
            assert.equal((await rpc(candidato,'suiri_entrada_equipe_v1',['pedir',codigoEquipe])).recebido,true);
            assert.equal((await rpc(admin,'suiri_entrada_equipe_v1',['listar'])).pedidos[0].pessoa,candidato);
            assert.equal((await rpc(adminB,'suiri_entrada_equipe_v1',['listar'])).pedidos.length,0);
            await assert.rejects(rpc(adminB,'suiri_entrada_equipe_v1',['aprovar',candidato]),{code:'42501'});
            await assert.rejects(rpc(candidato,'suiri_entrada_equipe_v1',['aprovar',candidato]),{code:'42501'});
            assert.equal((await rpc(admin,'suiri_entrada_equipe_v1',['aprovar',candidato])).aprovado,true);
            assert.equal((await rpc(admin,'suiri_entrada_equipe_v1',['listar'])).pedidos.length,0);
            assert.equal((await rpc(candidato,'suiri_acesso_empresa_v1')).empresa_id,primeiro.empresa_id);
            assert.equal((await rpc(candidato,'suiri_acesso_empresa_v1')).is_admin,false);
            await assert.rejects(rpc(admin,'suiri_entrada_equipe_v1',['aprovar',candidato]),{code:'42501'});
            const recusado=await conta('recusado@example.test');
            await rpc(recusado,'suiri_entrada_equipe_v1',['pedir',codigoEquipe]);
            assert.equal((await rpc(admin,'suiri_entrada_equipe_v1',['recusar','recusado@example.test'])).removido,true);
            assert.equal((await rpc(admin,'suiri_entrada_equipe_v1',['listar'])).pedidos.length,0);
        }
        const {id, token: codigo} = await rpc(admin, 'suiri_criar_convite_v1', [' Convite@Example.Test ']);

        await db.exec("set role anon");
        assert.equal((await db.query('select public.suiri_ver_convite_v1($1) as empresa', [codigo])).rows[0].empresa, 'Empresa A');
        assert.equal((await db.query('select public.suiri_ver_convite_v1($1,$2) as empresa', [codigo, 'errado@example.test'])).rows[0].empresa, null);
        await assert.rejects(db.query('select public.suiri_aceitar_convite_v1($1)', [codigo]), {code: '42501'});
        await db.exec('reset role');

        await assert.rejects(rpc(terceira, 'suiri_criar_convite_v1', ['nunca@example.test']), {code: '42501'});
        await assert.rejects(rpc(terceira, 'suiri_aceitar_convite_v1', [codigo]), /e-mail para o qual/);
        await assert.rejects(rpc(convidada, 'suiri_aceitar_convite_v1', [codigo]), /Confirme o e-mail/);
        assert.equal(await rpc(adminB, 'suiri_revogar_convite_v1', [id]), false);
        assert.equal((await como(db, adminB, 'select * from public.suiri_listar_convites_v1()')).rows.length, 0);
        assert.equal((await como(db, admin, 'select * from public.suiri_listar_convites_v1()')).rows.length, 1);
        assert.equal((await db.query('select octet_length(token_hash) as bytes from suiri_private.convites_empresa')).rows[0].bytes, 32);

        await db.query('update auth.users set email_confirmed_at=now() where id=$1', [convidada]);
        await assert.rejects(rpc(convidada, 'suiri_aceitar_convite_v1', [codigo]), {detail: 'SUIRI_EMAIL_CONVITE'});
        const jwt = async (method, email) => db.query(
            "select set_config('request.jwt.claims',$1,false)", [JSON.stringify({email,amr:[{method}]})]);
        await jwt('password', 'convite@example.test');
        await assert.rejects(rpc(convidada, 'suiri_aceitar_convite_v1', [codigo]), {detail: 'SUIRI_EMAIL_CONVITE'});
        await jwt('otp', 'errado@example.test');
        await assert.rejects(rpc(convidada, 'suiri_aceitar_convite_v1', [codigo]), {detail: 'SUIRI_EMAIL_CONVITE'});
        await db.query("update auth.users set phone='15555550123' where id=$1",[convidada]);
        await jwt('otp', 'convite@example.test');
        await assert.rejects(rpc(convidada, 'suiri_aceitar_convite_v1', [codigo]), {detail: 'SUIRI_EMAIL_CONVITE'});
        await db.query('update auth.users set phone=null where id=$1',[convidada]);
        await db.exec("set suiri.interno = 'sim'");
        await db.query("insert into perfis(id,nome) values($1,'Nome já cadastrado')", [convidada]);
        await db.exec('reset suiri.interno');
        const vinculo = await rpc(convidada, 'suiri_aceitar_convite_v1', [codigo]);
        assert.equal(vinculo.empresa_id, primeiro.empresa_id);
        const perfil = (await db.query('select nome,cargo,is_admin,is_socio,is_gerente from perfis where id=$1', [convidada])).rows[0];
        assert.deepEqual(perfil, {nome: 'Nome já cadastrado', cargo: 'staff', is_admin: false, is_socio: false, is_gerente: false});
        assert.equal((await rpc(convidada, 'suiri_acesso_empresa_v1')).empresa_id, vinculo.empresa_id);
        assert.deepEqual(await rpc(convidada, 'suiri_aceitar_convite_v1', [codigo]), vinculo);
        assert.equal(await rpc(convidada, 'suiri_ver_convite_v1', [codigo]), null);
        assert.equal((await como(db, admin, 'select * from public.suiri_listar_convites_v1()')).rows.length, 0);

        const revogado = await rpc(admin, 'suiri_criar_convite_v1', ['colega@example.test']);
        assert.equal(await rpc(admin, 'suiri_revogar_convite_v1', [revogado.id]), true);
        await assert.rejects(rpc(terceira, 'suiri_aceitar_convite_v1', [revogado.token]), {code: '22023'});
        const expirado = await rpc(admin, 'suiri_criar_convite_v1', ['colega@example.test']);
        await db.query("update suiri_private.convites_empresa set expira_em=now()-interval '1 day' where id=$1", [expirado.id]);
        await assert.rejects(rpc(terceira, 'suiri_aceitar_convite_v1', [expirado.token]), {code: '22023'});
        const tentativa = await rpc(adminB, 'suiri_criar_convite_v1', ['convite@example.test']);
        await assert.rejects(rpc(convidada, 'suiri_aceitar_convite_v1', [tentativa.token]), /outra empresa/);
        const novo = await rpc(admin, 'suiri_criar_convite_v1', ['colega@example.test']);
        await rpc(terceira, 'suiri_aceitar_convite_v1', [novo.token]);
        assert.equal((await rpc(terceira, 'suiri_acesso_empresa_v1')).is_admin, false);
        await db.query('update suiri_private.vinculos_empresa set ativo=false where usuario_id=$1', [terceira]);
        const inativo = await rpc(admin, 'suiri_criar_convite_v1', ['colega@example.test']);
        await assert.rejects(rpc(terceira, 'suiri_aceitar_convite_v1', [inativo.token]), /inativo/);
        console.log('Convites (' + tipo + '): acesso, e-mail, uso único, expiração, revogação e isolamento passaram.');
    } finally {
        await db.close();
    }
}

const dom = new JSDOM(ler('index.html'), {
    url: 'https://suiri.test/empresa/#convite=' + token, runScripts: 'outside-only'
});
const win = dom.window;
const doc = win.document;
doc.body.insertAdjacentHTML('beforeend', '<details id="suiri-config-convites"><div class="suiri-config-corpo"></div></details>');
const el = id => doc.getElementById(id);
const consulta = [];
let cadastro;
let abriu = false;
let emailVerificado = false;
let envio;
win.modoCadastro = false;
win.perfilAtual = null;
win.usuarioAtual = null;
win.suiriConfig = {siteAuth: 'https://suiri.test/empresa/'};
win.alternarModoCadastro = () => { win.modoCadastro = !win.modoCadastro; };
win.iniciarApp = () => { abriu = true; };
win.cliente = {
    async rpc(nome, args) {
        consulta.push([nome, args]);
        if (nome === 'suiri_ver_convite_v1') return {data: 'Empresa A'};
        if (nome === 'suiri_aceitar_convite_v1') return emailVerificado
            ? {data: {empresa_id: 'empresa-a'}} : {error: {details: 'SUIRI_EMAIL_CONVITE'}};
        if (nome === 'suiri_criar_convite_v1') return {data: {token, id: 'convite-a'}};
        return {data: []};
    },
    auth: {
        async signUp(dados) { cadastro = dados; return {data: {user: {identities: [{}]}}}; },
        async signInWithOtp(dados) { envio = dados; return {error: null}; }
    }
};
win.eval(ler('app-convites.js'));
win.suiriConvites.iniciar();
await setImmediate();
assert.equal(win.location.hash, '');
assert.equal(win.modoCadastro, true);
assert.match(el('suiri-convite-info').textContent, /Empresa A/);
await win.suiriConvites.cadastrar({email: 'convidada@example.test', senha: 'teste-seguro', nome: 'Convidada'});
assert.equal(cadastro.options.data.nome, 'Convidada');
assert.equal('suiri_cnpj' in cadastro.options.data, false);
assert.match(el('suiri-convite-info').textContent, /Confirme seu e-mail/);
win.usuarioAtual = {id: 'convidada', email: 'convidada@example.test'};
assert.equal(win.suiriConvites.interceptarSessao(), true);
assert.equal(el('form-login').hidden, true);
el('suiri-convite-aceitar').click();
await setImmediate();
assert.equal(win.suiriConvites.ativo(), true);
assert.equal(el('suiri-convite-verificar').hidden, false);
el('suiri-convite-verificar').click();
await setImmediate();
assert.equal(envio.email, 'convidada@example.test');
assert.equal(envio.options.shouldCreateUser, false);
emailVerificado = true;
el('suiri-convite-aceitar').click();
await setImmediate();
assert.equal(win.suiriConvites.ativo(), false);
assert.equal(abriu, true);
assert.equal(el('form-login').hidden, false);

const painel = doc.querySelector('#suiri-config-convites .suiri-convites-admin');
assert.equal(painel.hidden, true);
win.perfilAtual = {is_admin: true};
win.empresaAtualId = 'empresa-a';
win.suiriConvites.atualizarAdmin();
assert.equal(painel.hidden, false);
const form = painel.querySelector('form');
form.elements.email.value = 'nova@example.test';
form.dispatchEvent(new win.Event('submit', {cancelable:true}));
await setImmediate();
assert.equal(painel.querySelector('.suiri-convite-link input[type=url][readonly]').value, 'https://suiri.test/empresa/#convite=' + token);
assert.equal(consulta.filter(([nome]) => nome === 'suiri_aceitar_convite_v1').length, 2);
win.perfilAtual = {is_admin: false};
win.suiriConvites.atualizarAdmin();
assert.equal(painel.hidden, true);
assert.equal(painel.querySelector('.suiri-convite-link input[type=url][readonly]').value, '');
// Pedidos aparecem na Equipe sem abrir a seção de convites.
win.suiriGlobal={ativo:true};
win.confirm=()=>true;
const pessoa='00000000-0000-0000-0000-000000000001';
let fila=[{pessoa,nome:'Funcionário teste',email:'pedido@example.test',criado:'2026-12-28T10:00:00Z'}];
win.cliente.rpc=async (nome,args)=>{
    if(nome==='suiri_entrada_equipe_v1'){
        if(args.acao==='aprovar'){assert.equal(args.referencia,pessoa);fila=[];return {data:{aprovado:true}}}
        return {data:{codigo:'SUI-1234-ABCDEF',pedidos:fila}};
    }
    return {data:[]};
};
win.perfilAtual={is_admin:true};
win.suiriConvites.atualizarAdmin();
await setImmediate();
const pedidos=el('suiri-pedidos-equipe');
assert.equal(pedidos.hidden,false);
assert.match(pedidos.textContent,/pedido@example.test/);
assert.equal(doc.querySelector('#suiri-config-convites').open,false);
assert.equal(pedidos.previousElementSibling.id,'equipe-secoes');
pedidos.querySelector('[data-lista-pedidos] button').click();
await setImmediate();
assert.match(pedidos.textContent,/Entrada aprovada/);
assert.equal(pedidos.querySelectorAll('[data-lista-pedidos] button').length,0);
win.perfilAtual={is_admin:false};
win.suiriConvites.atualizarAdmin();
assert.equal(pedidos.hidden,true);
win.close();
console.log('Convites no navegador: cadastro, recuperação do link, aceite e link administrativo passaram.');
