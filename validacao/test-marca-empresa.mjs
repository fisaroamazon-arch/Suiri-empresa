import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {como, criarBanco} from './test-db.mjs';
import {documentosTeste} from './dados-ficticios.mjs';

const logo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==';
const ler = file => readFileSync(file,'utf8');
for (const tipo of ['uuid','bigint']) {
    const db = await criarBanco(tipo);
    try {
        for (const nome of ['06_PONTUACAO_TAREFAS','09_CONFIGURACAO_MODULOS','10_RANKING_POR_EMPRESA',
            '11_VINCULOS_E_ACESSO_POR_EMPRESA','31_MARCA_DA_EMPRESA','31_MARCA_DA_EMPRESA']) {
            await db.exec(ler('banco/' + nome + '.sql'));
        }
        async function pessoa(cnpj) {
            const uid = crypto.randomUUID();
            await db.query('insert into auth.users(id) values ($1)', [uid]);
            const {rows:[{vinculo}]} = await como(db,uid,'select suiri_vincular_empresa($1,$2,$3) as vinculo',
                [cnpj,'Pessoa','{"nome_fantasia":"Empresa de teste"}']);
            return {uid, empresa:vinculo.empresa_id};
        }
        const a = await pessoa(documentosTeste.principal);
        const membro = await pessoa(documentosTeste.principal);
        const b = await pessoa(documentosTeste.outraEmpresa);
        const gravar = async (p, imagem, empresa = p.empresa) => (await como(db,p.uid,
            'select suiri_salvar_logo_empresa_v1($1,$2) as ok', [imagem,empresa])).rows[0].ok;
        const lerLogo = async p => (await como(db,p.uid,'select suiri_logo_empresa_v1() as imagem')).rows[0].imagem;
        assert.equal(await lerLogo(a),null);
        assert.equal(await gravar(a,logo),true);
        assert.equal(await lerLogo(membro),logo);
        assert.equal(await lerLogo(b),null);
        await assert.rejects(gravar(membro,logo), {code:'42501'});
        await assert.rejects(gravar(a,logo,b.empresa), {code:'42501'});
        await assert.rejects(gravar(a,'data:image/svg+xml;base64,AAAA'), {code:'22023'});
        await assert.rejects(gravar(a,'data:image/png;base64,YWJjZA=='), {code:'22023'});
        await assert.rejects(gravar(a,'data:image/png;base64,'+'A'.repeat(90001)), {code:'22023'});
        assert.equal(await gravar(a,null),true);
        assert.equal(await lerLogo(membro),null);
        assert.equal(await gravar(a,logo),true);
        await db.query('update suiri_private.vinculos_empresa set ativo=false where usuario_id=$1',[membro.uid]);
        assert.equal(await lerLogo(membro),null);
        await db.exec('set role anon');
        await assert.rejects(db.query('select suiri_logo_empresa_v1()'), {code:'42501'});
        console.log('Marca da empresa ('+tipo+'): gravação, remoção, formato e isolamento passaram.');
    } finally { await db.close(); }
}

const dom = new JSDOM(ler('index.html'),{url:'https://suiri.test',runScripts:'outside-only'});
const win = dom.window;
const el = id => win.document.getElementById(id);
let acao;
win.usuarioAtual = {id:'teste-admin'};
win.empresaAtualId = 'empresa-A';
win.perfilAtual = {is_admin:true};
win.cliente = {rpc:async (nome,args) => {
    if (nome === 'suiri_logo_empresa_v1') return {data:logo};
    acao = {nome,args};
    return {data:true};
}};
win.eval(ler('app-marca-empresa.js'));
await win.suiriMarcaEmpresa.atualizar('Empresa Exemplo');
assert.equal(el('suiri-nome-empresa').textContent,'Empresa Exemplo');
assert.equal(el('suiri-menu-titulo').textContent,'Suíri Empresas');
const menu = el('suiri-menu-lateral');
assert.equal(menu.querySelector('.suiri-menu-logo img').getAttribute('src'),'marca-suiri.png');
assert.equal(menu.contains(el('suiri-logo-empresa')),false);
const card = win.document.querySelector('.suiri-marca-app');
assert.ok(card.contains(el('suiri-logo-empresa')));
assert.ok(card.contains(el('suiri-alterar-logo-empresa')));
let editorAberto = false;
win.abrirModalPerfilEmpresa = () => { editorAberto = true; };
el('suiri-alterar-logo-empresa').click();
assert.ok(editorAberto);
assert.equal(el('suiri-logo-empresa').src,logo);
assert.equal(el('suiri-alterar-logo-empresa').hidden,false);
el('suiri-remover-logo-empresa').click();
await new Promise(resolve=>setTimeout(resolve,0));
assert.equal(acao.nome,'suiri_salvar_logo_empresa_v1');
assert.equal(acao.args.p_empresa,'empresa-A');
assert.equal(acao.args.p_imagem,null);
assert.equal(el('suiri-logo-empresa').hidden,true);
assert.equal(el('suiri-iniciais-empresa').textContent,'EE');
assert.equal(el('suiri-iniciais-empresa').hidden,false);
win.perfilAtual = {is_admin:false};
await win.suiriMarcaEmpresa.atualizar('Empresa Exemplo');
assert.equal(el('suiri-alterar-logo-empresa').hidden,true);
win.close();
console.log('Marca da empresa no navegador: nome, logo, remoção e atalho da administração passaram.');
