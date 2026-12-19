import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {JSDOM} from 'jsdom';
import {setTimeout as aguardar} from 'node:timers/promises';

const codigo = fs.readFileSync('aparencia-conta.js', 'utf8');
const campo = 'suiri_empresa_aparencia_v1';
const chave = id => 'suiri:empresa:aparencia:v1:' + id;
const ame = {visual:'leve', tema:'sistema', movimento:'ativo'};
const mar = {visual:'elegante-1', tema:'escuro', movimento:'reduzido'};
const cafe = {visual:'elegante-2', tema:'claro', movimento:'ativo'};
const contas = {ana:{nome:'Ana'}, bia:{nome:'Bia',[campo]:cafe}, caio:{nome:'Caio'}};
const envios = [];
const erros = [];
let atraso;
function aparelho(legado = false) {
    const dom = new JSDOM('', {url:'https://teste.invalid/', runScripts:'outside-only'});
    const w = dom.window;
    w.SUPABASE_URL = 'https://auth.invalid';
    w.SUPABASE_KEY = 'teste-local';
    let tela;
    let online = true;
    let sessao = null;
    Object.defineProperty(w.navigator, 'onLine', {get:() => online});
    w.cliente = {auth:{getSession:async () => ({data:{session:{user:{id:sessao},access_token:'local-'+sessao}}})}};
    w.fetch = async (url, op) => {
        const id = op.headers.Authorization.replace('Bearer local-','');
        if (url !== 'https://auth.invalid/auth/v1/user' || !online || !contas[id]) erros.push('requisição inválida');
        if (op.method === 'PUT') {
            const body = JSON.parse(op.body);
            if (Object.keys(body).join() !== 'data' || Object.keys(body.data).join() !== campo) erros.push('dados extras');
            envios.push(id);
            if (atraso) await atraso;
            Object.assign(contas[id],body.data);
        }
        const resposta = {id, user_metadata:structuredClone(contas[id])};
        if (op.method === 'GET' && atraso) await atraso;
        return {ok:true, json:async () => resposta};
    };
    if (legado) {
        w.localStorage.setItem('suiri_visual', mar.visual);
        w.localStorage.setItem('suiri_tema', mar.tema);
        w.localStorage.setItem('suiri_movimento', mar.movimento);
    }
    new vm.Script(codigo).runInContext(dom.getInternalVMContext());
    const app = w.suiriAparencia;
    app.conectar(valor => {tela = structuredClone(valor);});
    return {
        w, app, tela:() => tela,
        iniciar(id) { app.preparar(id ? {id,user_metadata:contas[id]} : null); },
        entrar(id) {
            sessao = id;
            w.usuarioAtual = {id, user_metadata:structuredClone(contas[id])};
            app.entrar(w.usuarioAtual);
        },
        sair() {app.sair(); sessao=null; w.usuarioAtual=null;},
        rede(ativa) {online=ativa; if (ativa) w.dispatchEvent(new w.Event('online'));},
        trocarSessao(id) {sessao=id;},
        registro(id) {return JSON.parse(w.localStorage.getItem(chave(id)));},
        fechar() {w.close();}
    };
}

const a = aparelho(true);
a.iniciar('ana');
a.entrar('ana');
assert.deepEqual(a.tela(),mar);
a.sair();
a.app.alterar(ame);
a.entrar('bia');
assert.deepEqual(a.tela(),cafe);
a.entrar('ana');
assert.deepEqual(a.tela(),mar);
a.entrar('caio');
assert.deepEqual(a.tela(),ame);
assert.deepEqual(envios,[]);
a.entrar('ana');
a.app.alterar(cafe);
a.app.alterar(mar);
await aguardar(345);
assert.deepEqual(envios,['ana']);
assert.deepEqual(contas.ana,{nome:'Ana',[campo]:mar});
assert.equal(a.registro('ana').pendente,false);

const b = aparelho();
b.iniciar(null);
b.entrar('ana');
assert.deepEqual(b.tela(),mar);
b.sair();
assert.deepEqual(b.tela(),ame);
b.fechar();

a.rede(false);
a.app.alterar(cafe);
assert.equal(a.registro('ana').pendente,true);
a.sair();
a.entrar('bia');
a.rede(true);
await aguardar(15);
assert.deepEqual(envios,['ana']);
assert.deepEqual(a.tela(),cafe);
a.app.alterar(ame);
await aguardar(345);
assert.deepEqual(contas.bia[campo],ame);
a.entrar('ana');
await aguardar(20);
assert.deepEqual(a.tela(),cafe);
assert.deepEqual(contas.ana[campo],cafe);
assert.deepEqual(envios,['ana','bia','ana']);

// Uma troca ocorrida durante a espera pelo cliente de autenticação não grava no novo perfil.
a.app.alterar(mar);
a.trocarSessao('bia');
await aguardar(320);
assert.deepEqual(envios,['ana','bia','ana']);
assert.equal(a.registro('ana').pendente,true);
a.sair();
a.entrar('bia');
assert.deepEqual(a.tela(),ame);
await aguardar(20);
let liberar;
atraso = new Promise(resolve => {liberar=resolve;});
a.entrar('ana');
await aguardar(15);
a.sair();
a.entrar('bia');
liberar();
atraso = null;
await aguardar(20);
assert.deepEqual(a.tela(),ame);
assert.deepEqual(contas.bia[campo],ame);
assert.deepEqual(contas.ana[campo],mar);
assert.equal(envios.at(-1),'ana');

// Um retorno antigo não desfaz o toque mais recente.
atraso = new Promise(resolve => {liberar=resolve;});
a.rede(true);
await aguardar(15);
a.app.alterar(cafe);
liberar();
atraso=null;
await aguardar(355);
assert.deepEqual(a.tela(),cafe);
assert.deepEqual(contas.bia[campo],cafe);
a.w.dispatchEvent(new a.w.StorageEvent('storage',{key:chave('ana'),newValue:'{}'}));
assert.deepEqual(a.tela(),cafe);
a.w.localStorage.setItem(chave('caio'),'{invalido');
contas.caio[campo]={visual:'invalido',tema:'x',movimento:'x'};
a.entrar('caio');
await aguardar(18);
assert.deepEqual(a.tela(),ame);
assert.deepEqual(erros,[]);
a.fechar();
console.log('Aparência por conta, troca de login, entrada, migração, outro aparelho, rede e respostas atrasadas passaram.');
