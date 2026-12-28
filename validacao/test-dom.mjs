import vm from'node:vm';import {JSDOM,VirtualConsole}from'jsdom';import fs from'node:fs';import assert from'node:assert/strict';import {webcrypto}from'node:crypto';
import {db,users,query}from'./dom-backend.mjs';import{como}from'./test-db.mjs';
import {documentosTeste,emailsTeste} from './dados-ficticios.mjs';
const cnpjFormatado = documentosTeste.principal.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5');
const errors=[],calls=[];let fila=Promise.resolve();let win,contextoAtual,consultasCnpj=0;const domContext=()=>contextoAtual;
async function backend(url,opts){
 if(win && !win.navigator.onLine && String(url).startsWith('/qa/'))return{ok:false,json:async()=>({data:null,error:{message:'Failed to fetch'}})};
 if(String(url).includes('brasilapi')){
  consultasCnpj++;
  return{ok:true,json:async()=>({nome_fantasia:'Suiri • Empresa de teste',municipio:'Município de teste',uf:'ZZ',cnae_fiscal:5611201})};
 }
 const req=JSON.parse(opts?.body||'{}');let result;
 if(url==='/qa/query')result=await query(req);
 else if(url==='/qa/rpc'){
  const vals=Object.values(req.params||{}).map(v=>typeof v==='object'&&v!==null?JSON.stringify(v):v);const args=Object.keys(req.params||{}).map((k,i)=>k+'=>$'+(i+1));
  // Esta base incremental começa antes da migração do mural. A suíte
  // test-convivencia exercita o aceite real, recusas, denúncias e bloqueios.
  if(req.name==='suiri_convivencia_v1' && req.params?.p_acao==='estado' && req.user){
   result={data:{aceito:true},error:null};
  }else if(req.name==='suiri_modulos_v1'||req.name==='suiri_modulos_v2'){
   const r=await como(db,req.user,'select * from public.'+req.name+'()');result={data:r.rows,error:null};
  }else{
   const r=await como(db,req.user,'select public.'+req.name+'('+args.join(',')+')as resultado',vals);result={data:r.rows[0]?.resultado,error:null};
  }
 }else if(url==='/qa/signup'){
  const user={id:crypto.randomUUID(),email:req.email,user_metadata:req.options?.data||{},identities:[{}]};await db.query('insert into auth.users(id,email,raw_user_meta_data)values($1,$2,$3)',[user.id,user.email,JSON.stringify(user.user_metadata)]);users[user.email]=user;result={data:{user,session:{user}},error:null};
 }
 else if(url==='/qa/login'){const user=users[req.email];result=user?{data:{user,session:{user}},error:null}:{error:{message:'Credenciais inválidas'}};}
 return {ok:true,json:async()=>result};
}
async function abrir(user, antesDaSessao){
 if(win){await fila;await new Promise(r=>setTimeout(r,350));await fila;win.close();}const vc=new VirtualConsole();vc.on('jsdomError',e=>{if(!e.message.includes('navigation'))errors.push(e.message);});
 const dom=new JSDOM(fs.readFileSync('index.html','utf8'),{url:'https://suiri.test/',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});win=dom.window;contextoAtual=dom.getInternalVMContext();
 win.addEventListener('error',e=>errors.push(e.message));win.console={...console,warn:msg=>calls.push({warn:msg})};
 Object.defineProperty(win.crypto,'randomUUID',{value:()=>webcrypto.randomUUID()});
 win.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};win.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new win.Event('close'));};
 const larguraTurno = {matches:false,addEventListener(_,fn){this.aoAlterar=fn;}};
 win.definirPainelLateral = ativo => {larguraTurno.matches=ativo; larguraTurno.aoAlterar();};
 win.matchMedia=regra=>regra==='(min-width: 860px)'?larguraTurno:{matches:false,addEventListener(){}};win.scrollTo=()=>{};win.HTMLElement.prototype.scrollIntoView=()=>{};win.confirm=()=>true;win.prompt=()=>null;
 win.URL.createObjectURL=()=>{calls.push({download:true});return'blob:test';};win.URL.revokeObjectURL=()=>{};win.HTMLAnchorElement.prototype.click=function(){calls.push({download:this.download});};
 win.html2pdf=()=>{let content;return{set(){return this;},from(el){content=el.textContent;return this;},save:async()=>{calls.push({pdf:content});}};};
 // Os rótulos deste cenário são brasileiros. O teste internacional cobre a detecção automática.
 Object.defineProperty(win.navigator,'languages',{value:['pt-BR']});
 win.TextEncoder=TextEncoder;
 win.fetch=(url,opts)=>{const p=fila.then(()=>backend(url,opts)).catch(e=>({ok:false,json:async()=>({data:null,error:{message:e.message,code:e.code||'QA'}})}));fila=p.then(()=>{});return p;};
 if(user)win.localStorage.setItem('qa_user',JSON.stringify(user));
 new vm.Script(fs.readFileSync('validacao/supabase-mock.js','utf8')).runInContext(dom.getInternalVMContext());
 for(const script of win.document.querySelectorAll('script[src]')){
  const f=script.getAttribute('src').split('?')[0];
  // Esta base incremental ainda não possui as tabelas do cadastro global.
  // O fluxo novo é exercitado com essas tabelas em test-homologacao-global e no Chromium.
  if(f==='suiri-config.js'){
    new vm.Script(fs.readFileSync(f,'utf8'),{filename:f}).runInContext(dom.getInternalVMContext());
    win.suiriConfig=Object.freeze({...win.suiriConfig,cadastroGlobal:false});
    continue;
  }
  if(!f.startsWith('vendor/'))new vm.Script(fs.readFileSync(f,'utf8'),{filename:f}).runInContext(dom.getInternalVMContext());
 }
 const sessaoVisivel = antesDaSessao?.();
 await esperar(()=>user?!el('tela-app').classList.contains('oculto'):true);
 sessaoVisivel?.();
 await fila;await esperar(()=>!user||win.document.querySelectorAll('#suiri-nav [data-tela-suiri]').length>0);return win;
}
const el=id=>win.document.getElementById(id),sel=s=>win.document.querySelector(s);
async function esperar(fn){for(let i=0;i<150;i++){await new Promise(r=>setTimeout(r,15));if(fn())return;}throw Error('Tempo esgotado: '+fn);}
function input(id,value){el(id).value=value;el(id).dispatchEvent(new win.Event('input',{bubbles:true}));}
function click(s){const x=typeof s==='string'?sel(s):s;assert.ok(x,'Elemento ausente: '+s);x.click();}
async function responderOperacao(selector, pergunta, confirmar = true) {
    click(selector);
    await esperar(() => el('confirmar-operacao-suiri').open);
    assert.match(el('confirmar-operacao-titulo').textContent, pergunta);
    click(confirmar ? '[data-operacao-confirmar]' : '[data-operacao-cancelar]');
}
async function submit(id){const f=el(id);const e=new win.Event('submit',{bubbles:true,cancelable:true});Object.defineProperty(e,'submitter',{value:f.querySelector('[type="submit"]')});f.dispatchEvent(e);await fila;}
function nav(t){win.alternarTelas(t);}
function abrirAjuste(secao) {
    if (!el('suiri-menu-lateral').open) click('#suiri-menu-abrir');
    const pagina = secao === 'equipe' ? 'admin' : 'empresa';
    click(`#suiri-menu-lateral [data-tela-suiri="${pagina}"]`);
    const grupo = el('suiri-config-' + secao);
    assert.ok(!grupo.hidden);
    if(!grupo.open)click(grupo.querySelector('summary'));
}
await abrir(users[emailsTeste.admin], () => {
    const carregarEmpresa = win.carregarDadosEmpresa;
    let liberar;
    const espera = new Promise(resolve => { liberar = resolve; });
    win.carregarDadosEmpresa = async () => {
        await espera;
        return carregarEmpresa();
    };
    return () => {
        try {
            assert.equal(win.document.querySelectorAll('#suiri-nav [data-tela-suiri]').length, 7);
            assert.equal(sel('#suiri-nav [aria-current]').dataset.telaSuiri, 'operacao');
            click('#abrir-preferencias-alertas');
            assert.ok(el('preferencias-alertas-suiri').open);
            assert.ok(sel('#alertas-preferencias [data-alerta="mural"] input'));
            click('#fechar-preferencias-alertas');
        } finally {
            liberar();
        }
    };
});assert.equal(win.document.querySelectorAll('#suiri-nav [data-tela-suiri]').length,7);const todosIds=[...win.document.querySelectorAll('[id]')].map(n=>n.id);assert.equal(new Set(todosIds).size,todosIds.length);
const faltando=[];for(const n of win.document.querySelectorAll('*'))for(const at of n.attributes)if(at.name.startsWith('on')){for(const m of at.value.matchAll(/(?<![.\w])(?:window\.)?([a-zA-Z_$][\w$]*)\s*\(/g)){if(['if','confirm'].includes(m[1]))continue;try{if(vm.runInContext('typeof '+m[1],domContext())!=='function')faltando.push(m[1]);}catch{faltando.push(m[1]);}}}
assert.deepEqual([...new Set(faltando)],[]);console.log('unique element IDs and all static handler bindings: PASS');
assert.equal(win.document.querySelectorAll('#suiri-nav [data-tela-suiri] svg').length,7);assert.equal(win.document.querySelectorAll('.suiri-marca-login img[src="marca-suiri.png"]').length,1);assert.ok(!sel('.suiri-marca-app').contains(el('suiri-menu-abrir')));console.log('admin nav: 7 tabs with SVG icons and menu outside the company card PASS');
click('#suiri-menu-abrir');
assert.equal(el('suiri-menu-lateral').open, true);
assert.equal(el('suiri-menu-abrir').getAttribute('aria-expanded'), 'true');
click('#suiri-menu-ajustes');
assert.equal(el('suiri-menu-lateral').open, true);
assert.equal(el('suiri-menu-configuracoes').hidden, false);
assert.ok(el('conteudo-configuracoes').classList.contains('oculto'));
click('[data-secao-config="aparencia"]');
assert.equal(el('suiri-menu-lateral').open, false);
assert.equal(el('suiri-menu-ranking').previousElementSibling.dataset.telaSuiri, 'perfil');
assert.equal(win.document.querySelectorAll('.btn-atualizar-topo').length, 1);
assert.equal(el('perfil-barra-progresso'), null);
assert.equal(el('conteudo-perfil').querySelector('#suiri-desempenho-tarefas'), null);
assert.ok(el('conteudo-perfil').contains(el('input-arquivo-foto-perfil')));
assert.equal(el('suiri-config-aparencia').hidden, false);
assert.equal(el('suiri-config-notificacoes').hidden, true);
assert.equal(el('suiri-menu-ajustes').getAttribute('aria-current'), 'page');
assert.equal(el('suiri-tela-nome').textContent, 'Ajustes');
assert.ok(!el('conteudo-configuracoes').classList.contains('oculto'));
assert.deepEqual([...el('suiri-menu-configuracoes').querySelectorAll('[data-secao-config]')].map(b => b.dataset.secaoConfig),
    ['aparencia','notificacoes','familia','conta']);
assert.ok(el('conteudo-minha-empresa').contains(el('suiri-config-integracao-familia')));
assert.ok(el('conteudo-configuracoes').contains(el('suiri-config-familia')));
assert.equal(sel('#suiri-nav [data-tela-suiri="admin"] span:last-child').textContent, 'Equipe');
assert.equal(el('suiri-menu-empresa').textContent.trim(), 'Minha empresa');
assert.equal(el('suiri-menu-empresa').hidden, false);
assert.ok(el('conteudo-minha-empresa').contains(el('suiri-form-horarios')));
assert.ok(el('conteudo-admin').contains(el('suiri-config-convites')));
assert.ok(el('conteudo-admin').contains(el('form-lancar-vale')));
assert.ok(el('conteudo-minha-empresa').contains(sel('[data-suiri-acao="excluir-empresa"]')));
assert.ok(el('conteudo-configuracoes').contains(sel('[data-suiri-acao="excluir-conta"]')));
click('#suiri-menu-abrir');
click('#suiri-menu-empresa');
assert.equal(el('suiri-menu-empresa').getAttribute('aria-current'), 'page');
assert.ok(!el('conteudo-minha-empresa').classList.contains('oculto'));
assert.equal(el('conteudo-minha-empresa').querySelectorAll('.suiri-config-grupo[open]').length, 0);
click('#suiri-menu-abrir');
click('#suiri-nav [data-tela-suiri="admin"]');
assert.ok(!el('conteudo-admin').classList.contains('oculto'));
assert.equal(el('conteudo-admin').querySelectorAll('.suiri-config-grupo[open]').length, 1);
assert.ok(el('suiri-config-equipe').open);
assert.ok(!sel('[data-area-equipe="consumo-equipe"]').hidden);
assert.ok(!el('equipe-diretorio').hidden);
input('equipe-busca','funcionaria');
const linhaPessoa=sel('#equipe-lista [data-pessoa="'+users[emailsTeste.staff].id+'"]');
assert.ok(linhaPessoa);
assert.doesNotMatch(linhaPessoa.textContent,/R\$|@/);
click(linhaPessoa);
assert.equal(el('suiri-config-colaborador').value,users[emailsTeste.staff].id);
assert.ok(el('equipe-diretorio').hidden);
click('#equipe-voltar');
assert.equal(el('equipe-busca').value,'funcionaria');
assert.ok(el('suiri-config-dados-colaborador').hidden);
input('equipe-busca','');
click('[data-area-equipe="consumo-equipe"]');
assert.ok(el('suiri-config-consumo-equipe').open);
assert.equal(el('suiri-config-vales').open,false);
{
    const executarOriginal=win.executarOuOffline;
    const enviados=[];
    win.executarOuOffline=async(tipo,payload)=>{enviados.push([tipo,payload]);return {error:{message:'apenas teste'}};};
    try {
        input('input-desc-item','Suco');input('input-val-unit','10.00');input('input-desc-pct','30');
        await win.lancarItemComprado();
        assert.equal(enviados.length,0);
        input('select-func-compra',users[emailsTeste.staff].id);
        await Promise.all([win.lancarItemComprado(),win.lancarItemComprado()]);
        assert.equal(enviados.length,1);
        assert.equal(enviados[0][0],'consumo_insert');
        assert.equal(enviados[0][1].perfil_id,users[emailsTeste.staff].id);
        assert.equal(enviados[0][1].valor_final,7);
        assert.equal(el('input-desc-item').value,'Suco');
    } finally {
        win.executarOuOffline=executarOriginal;
        el('form-consumo-equipe').reset();
        el('input-data-compra').value=win.dataLocal();
    }
}
console.log('Equipe: busca sem acentos, retorno e consumo com destinatário explícito e proteção contra toque duplo PASS');
win.abrirLancamentoValeColaborador();
assert.ok(el('suiri-config-vales').open);
assert.ok(!el('suiri-config-registros').open);
nav('operacao');
await esperar(() => el('suiri-nome-empresa').textContent === 'Suiri • Empresa de teste');
assert.equal(el('suiri-alterar-logo-empresa').hidden, false);
assert.equal(el('suiri-menu-titulo').textContent, 'Suíri Empresas');
assert.ok(sel('.suiri-marca-app').contains(el('suiri-logo-empresa')));
assert.equal(el('suiri-cabecalho').nextElementSibling, el('suiri-menu-origem'));
assert.equal(el('suiri-menu-origem').nextElementSibling, el('suiri-menu-abrir'));
assert.equal(el('suiri-menu-abrir').parentElement, el('tela-app'));
assert.equal(el('btn-tarefa-autonoma').parentElement, sel('#secao-tarefas .missao-cabecalho'));
assert.equal(el('btn-tarefa-autonoma').nextElementSibling, el('btn-toggle-form-tarefa'));
assert.equal(sel('.botoes-topo'), null);
click('#suiri-menu-abrir');
input('buscar-funcao','CONTaS a pagar');
assert.equal(el('resultados-funcao').childElementCount,1);
click('#resultados-funcao button');
assert.equal(el('suiri-bloco-pagar').hidden,false);
assert.equal(el('suiri-menu-lateral').open,false);
click('.turno-voltar');
click('[data-turno="solicitacoes"]');
assert.equal(el('central-secao-solicitacoes').hidden,false);
click('.turno-voltar');
click('#suiri-menu-abrir');
assert.equal(el('buscar-funcao').value,'');
input('buscar-funcao','notificacoes');
assert.ok(el('resultados-funcao').textContent.includes('Notificações'));
click('#suiri-menu-fechar');
console.log('Busca de função, acesso à seção de Gestão, atalho e retorno ao turno PASS');
assert.equal(el('suiri-menu-abrir').getAttribute('aria-label'), 'Abrir menu');
assert.equal(el('suiri-menu-abrir').textContent.trim(), '');
// Os atalhos são pessoais. Salvar não muda a navegação cadastrada pela empresa.
click('#suiri-menu-abrir');
click('#atalhos-pessoais summary');
await esperar(()=>sel('#atalhos-opcoes input'));
assert.equal(el('atalhos-opcoes').querySelectorAll(':checked').length,2);
click('#atalhos-opcoes [value="central/solicitacoes"]');
click('#atalhos-opcoes [value="painel/"]');
click('#form-atalhos [type=submit]');
assert.equal(el('suiri-menu-lateral').open,false);
assert.ok(sel('[data-turno="painel"]'));
click('#suiri-menu-abrir');
input('buscar-funcao','bater o ponto');
assert.equal(el('resultados-funcao').childElementCount,1);
click('#resultados-funcao button');
assert.ok(el('cartao-registro-ponto').open);
el('cartao-registro-ponto').open = false;
click('#suiri-menu-abrir');
click('#atalhos-pessoais summary');
await esperar(()=>sel('#atalhos-opcoes [value="painel/"]:checked'));
click('#atalhos-padrao');
click('#form-atalhos [type=submit]');
assert.ok(sel('[data-turno="solicitacoes"]'));
console.log('Dois atalhos pessoais e busca direta pelo livro ponto PASS');
const muralAdmin = users[emailsTeste.admin];
const muralStaff = users[emailsTeste.staff];
const empresaMural = (await db.query('select empresa_id from perfis where id=$1',[muralAdmin.id])).rows[0].empresa_id;
await win.carregarAvisos();
assert.equal(el('secao-quadro-avisos').hidden, true);
assert.equal(el('secao-quadro-avisos').closest('main').id, 'conteudo-central');
assert.equal(el('cartao-registro-ponto').parentElement.id,'suiri-cabecalho');
assert.equal(el('cartao-registro-ponto').open,false);
click('#cartao-registro-ponto summary');
assert.equal(el('cartao-registro-ponto').open,true);
assert.equal(el('confirmar-operacao-suiri').open,false);
assert.equal(el('secao-tarefas').closest('main').id,'conteudo-operacional');
assert.ok(!el('conteudo-operacional').contains(el('suiri-central')));
nav('central');
assert.equal(el('cartao-registro-ponto').open,false);
assert.ok(!el('conteudo-central').classList.contains('oculto'));
assert.ok(el('conteudo-operacional').classList.contains('oculto'));
assert.equal(sel('#suiri-nav [aria-current]').dataset.telaSuiri,'central');
click('[data-central-secao="avisos"]');
assert.ok(!el('central-secao-avisos').hidden);
assert.ok(el('central-secao-resumo').hidden);
click('#central-abrir-notificacoes');
assert.ok(el('notificacoes-suiri').open);
click('#abrir-central-pelas-notificacoes');
assert.ok(!el('notificacoes-suiri').open);
assert.ok(!el('central-secao-avisos').hidden);
nav('operacao');
assert.equal(el('abrir-alertas').hidden, false);
assert.ok(el('alertas-contador').classList.contains('oculto'));
assert.equal(el('suiri-foto-usuario').textContent, 'A');
const fotoCabecalho = 'https://suiri.test/foto-ficticia.webp';
await como(db, muralAdmin.id, 'update perfis set avatar_url=$1 where id=$2', [fotoCabecalho, muralAdmin.id]);
await abrir(muralAdmin);
await esperar(() => el('suiri-foto-usuario').querySelector('img')?.src === fotoCabecalho);
assert.equal(el('avatar-img').src, fotoCabecalho);
el('suiri-foto-usuario').querySelector('img').dispatchEvent(new win.Event('error'));
assert.equal(el('suiri-foto-usuario').textContent, 'A');
win.alternarTelas('configuracoes', 'notificacoes');
click('#abrir-preferencias-alertas');
assert.equal(el('preferencias-alertas-suiri').open, true);
click('#fechar-preferencias-alertas');
click('#abrir-alertas-ajustes');
click('#ajustar-alertas');
assert.equal(el('preferencias-alertas-suiri').open, true);
click('#fechar-preferencias-alertas');
assert.equal(el('notificacoes-suiri').open, true);
assert.equal(el('notificacoes-suiri').contains(el('btn-toggle-form-aviso')), true);
assert.equal(el('btn-toggle-form-aviso').classList.contains('suiri-sem-acesso'), false);
await win.toggleFormAviso();
assert.equal(el('form-novo-aviso').classList.contains('oculto'),false);
input('input-titulo-aviso', 'Aviso do turno QA');
input('input-msg-aviso', 'Conferir materiais antes da abertura');
await win.criarAviso();
el('notificacoes-suiri').close();
await win.carregarAvisos();
assert.equal(el('secao-quadro-avisos').hidden, false);
assert.equal(el('secao-quadro-avisos').open, true);
const avisoMural = (await db.query("select id from avisos where titulo='Aviso do turno QA'")).rows[0].id;
await win.marcarAvisoLido(avisoMural);
assert.equal(el('secao-quadro-avisos').hidden, true);
await abrir(muralStaff);
await win.carregarAvisos();
assert.match(el('lista-avisos').textContent, /Aviso do turno QA/);
await win.abrirAvisoNoMuralSuiri(avisoMural);
assert.ok(!el('conteudo-central').classList.contains('oculto'));
assert.ok(!el('central-secao-avisos').hidden);
assert.ok(el('secao-quadro-avisos').open);
await win.atualizarNotificacoesSuiri();
assert.equal(el('abrir-alertas').hidden, false);
click('#abrir-alertas');
click('#ler-alertas');
assert.equal(el('abrir-alertas').hidden, false);
assert.ok(el('alertas-contador').classList.contains('oculto'));
el('notificacoes-suiri').close();
await win.marcarAvisoLido(avisoMural);
assert.equal(el('secao-quadro-avisos').hidden, true);
await abrir(muralAdmin);
win.document.documentElement.dataset.visual = 'elegante-1';
const tarefaMural = (await db.query(`insert into tarefas (empresa_id,titulo,criado_por,autonoma,status)
    values($1,'Aprovação do mural QA',$2,true,'aguardando_aprovacao') returning id`,[empresaMural,muralStaff.id])).rows[0].id;
const avisoAprovacao = (await db.query(`insert into avisos (empresa_id,titulo,criado_por,tarefa_autonoma_id,criado_em,setor_destino)
    values($1,'Aprovação do mural QA',$2,$3,now()-interval '9 days','todos') returning id`,[empresaMural,muralStaff.id,tarefaMural])).rows[0].id;
await Promise.all([win.carregarAvisos(),win.atualizarNotificacoesSuiri()]);
assert.match(el('lista-avisos').textContent, /Aprovação do mural QA/);
assert.match(el('alertas-lista').textContent, /Aprovação do mural QA/);
assert.equal(el('abrir-alertas').hidden, false);
const cardAprovacao = el('aviso-mural-' + avisoAprovacao);
assert.ok(cardAprovacao.querySelector('button[onclick*="aprovarTarefaAutonoma"]'));
assert.ok(cardAprovacao.hasAttribute('data-aviso-novo'));
assert.equal(sel('[data-pendencia="missoes"] span').textContent,'1');
click('[data-pendencia="diarias"]');
assert.ok(cardAprovacao.hidden);
click('[data-pendencia="missoes"]');
assert.equal(cardAprovacao.hidden,false);
click('#pendencias-todas');
assert.equal(el('pendencias-todas').hidden,true);
cardAprovacao.dispatchEvent(new win.Event('animationstart'));
await win.carregarAvisos();
assert.ok(!el('aviso-mural-' + avisoAprovacao).hasAttribute('data-aviso-novo'));
await win.aprovarTarefaAutonoma(tarefaMural,avisoAprovacao);
await win.carregarAvisos();
assert.equal(sel('[data-pendencia="missoes"] span').textContent,'0');
assert.equal(el('secao-quadro-avisos').hidden, true);
await db.query('delete from avisos where id=$1',[avisoMural]);
await db.query('delete from suiri_historico_tarefas where tarefa_id=$1',[tarefaMural]);
await db.query('delete from tarefas where id=$1',[tarefaMural]);
console.log('Mural: na Central independente, leitura por usuário, publicação pelo sino e aprovação antiga passaram.');
// Uma conclusão antiga precisa aparecer mesmo depois de um reinício e fora da amostra recente.
const adminMissao = users[emailsTeste.admin].id;
const externaMissao = users[emailsTeste.other].id;
const agoraMissao = Date.now();
const diasAtras = dias => new Date(agoraMissao - dias * 86400000).toISOString();
const empresaMissao = (await db.query('select empresa_id from perfis where id=$1', [adminMissao])).rows[0].empresa_id;
const missaoDados = [
    {titulo: 'Rua', responsavel: adminMissao, status: 'pendente', empresa: empresaMissao},
    {titulo: 'Abertura concluída', responsavel: adminMissao, status: 'concluida', empresa: empresaMissao},
    {titulo: 'Tarefa inédita', responsavel: adminMissao, status: 'pendente', empresa: empresaMissao},
    {titulo: 'Aprovação pendente', responsavel: adminMissao, status: 'aguardando_aprovacao', empresa: empresaMissao}
];
for (const t of missaoDados) {
    t.id = (await db.query(`insert into tarefas (empresa_id, titulo, status, criado_por, assumido_por,
        hora_fim, recorrente, horario_reinicio, subitens)
        values ($1,$2,$3,$4,$4,$5,true,'01:00',$6) returning id`,
        [t.empresa,t.titulo,t.status,t.responsavel,t.status === 'pendente' ? null : diasAtras(0.12),
            JSON.stringify([{id: 'qa-salão', texto: 'Conferir mesas', concluido: t.status === 'concluida', feito_por: t.responsavel}])])).rows[0].id;
}
const [rua, concluida, inedita, aprovacao] = missaoDados;
await db.query(`insert into suiri_historico_tarefas (empresa_id, tarefa_id, concluida_em, registro)
    select $1, $2, $3::timestamptz - i * interval '1 day',
        jsonb_build_object('assumido_por', $4::text)
    from generate_series(0, 11) i`, [empresaMissao, rua.id, diasAtras(2.1), adminMissao]);
await db.query(`insert into suiri_historico_tarefas (empresa_id, tarefa_id, concluida_em, registro)
    select $1, $2, $3::timestamptz + i * interval '1 second',
        jsonb_build_object('id', $2::text, 'hora_fim', $3::text)
    from generate_series(1, 1001) i`, [empresaMissao, concluida.id, diasAtras(1)]);
await db.exec(fs.readFileSync('banco/14_ULTIMA_REALIZACAO_TAREFAS.sql', 'utf8'));
const ultimasMissao = async id => (await como(db, id,
    'select public.suiri_ultima_realizacao_tarefas_v1() as resultado')).rows[0].resultado;
assert.deepEqual(await ultimasMissao(externaMissao), {});
assert.equal((await ultimasMissao(adminMissao))[rua.id].responsavel_id, adminMissao);
await win.carregarTarefas();
const cardMissao = t => el('card-tarefa-' + t.id);
const rotuloMissao = t => cardMissao(t).querySelector('.missao-ultima-realizacao').textContent;
assert.match(rotuloMissao(rua), /há 2 dias/);
assert.match(rotuloMissao(concluida), /há 2 horas/);
assert.equal(rotuloMissao(inedita), 'Ainda não realizada');
assert.equal(rotuloMissao(aprovacao), 'Ainda não realizada');
assert.equal(cardMissao(rua).querySelector('.btn-iniciar').textContent, 'Pegar');
assert.ok(cardMissao(rua).querySelector('h5').textContent.includes('Rua'));
assert.equal(cardMissao(rua).querySelector('details').open, false);
input('buscar-tarefa','INEDITA mesas');
assert.equal(cardMissao(inedita).hidden,false);
assert.equal(cardMissao(rua).hidden,true);
await win.carregarTarefas();
assert.equal(cardMissao(rua).hidden,true);
input('buscar-tarefa','inexistente');
assert.match(el('resultado-turno').textContent,/Nenhuma/);
click('#limpar-turno');
assert.equal(cardMissao(rua).hidden,false);
assert.equal(el('lista-tarefas-concluidas-main').classList.contains('oculto'),true);
assert.equal(el('lista-tarefas-concluidas-main').classList.contains('oculto'), true);
const toggleConcluidas = sel('[aria-controls="lista-tarefas-concluidas-main"]');
win.toggleCategoriaTarefas('lista-tarefas-concluidas-main', toggleConcluidas);
assert.equal(toggleConcluidas.getAttribute('aria-expanded'), 'true');
cardMissao(rua).querySelector('details').open = true;
await win.carregarTarefas();
assert.equal(cardMissao(rua).querySelector('details').open, true);

win.abrirHistoricoMissao(rua.id);
await esperar(() => el('missao-historico').querySelectorAll('li').length === 10);
const maisMissao = sel('.missao-historico-mais');
assert.equal(maisMissao.hidden, false);
await maisMissao.onclick();
assert.equal(el('missao-historico').querySelectorAll('li').length, 12);
assert.match(sel('.missao-historico-lista time').textContent, /Administrador/);
assert.equal(maisMissao.hidden, true);
el('missao-historico').close();
win.toggleCategoriaTarefas('lista-tarefas-concluidas-main', toggleConcluidas);
// Mantém os testes dos outros fluxos independentes das tarefas deste cenário.
await db.query('delete from suiri_historico_tarefas where tarefa_id=any($1::text[])', [missaoDados.map(t => t.id)]);
await db.query('delete from tarefas where id=any($1::uuid[])', [missaoDados.map(t => t.id)]);
await win.carregarTarefas();
console.log('Missão: última realização antiga, tarefa reaberta, aprovação pendente, isolamento e histórico paginado: PASS');

const dataReal = win.Date.now;
try {
    let agoraPrazo = Date.parse('2026-02-02T04:15:00Z');
    win.Date.now = () => agoraPrazo;
    const basePrazo = {categoria:'abertura', titulo:'Prazo QA', subitens:[]};
    const pendentePrazo = {...basePrazo, id:'prazo-pendente', status:'pendente', horario_limite_alerta:'00:05'};
    const noturnaPrazo = {...basePrazo, id:'prazo-noturno', status:'em_andamento', hora_inicio:'2026-02-02T02:30:00Z',
        suiri_inicio_previsto:'23:00', horario_limite_alerta:'01:30'};
    const pausadaPrazo = {...basePrazo, id:'prazo-pausa', status:'em_andamento', hora_inicio:'2026-02-02T02:30:00Z',
        suiri_pausa_inicio:'2026-02-02T03:00:00Z', suiri_prazo_execucao:'2026-02-02T03:15:00Z'};
    const concluidaAgenda = {...basePrazo, id:'agenda-concluida', status:'concluida', hora_fim:'2026-02-01T02:45:00Z',
        recorrente:true, suiri_intervalo_reinicio_dias:30, horario_reinicio:'07:15'};
    pendentePrazo.prioridade = 1;
    noturnaPrazo.prioridade = '2';
    concluidaAgenda.prioridade = '1';
    win.desenharTarefas([pendentePrazo, noturnaPrazo, pausadaPrazo, concluidaAgenda]);
    const prioridades = [pendentePrazo, noturnaPrazo, pausadaPrazo, concluidaAgenda].map(t =>
        [cardMissao(t).dataset.prioridade, cardMissao(t).querySelector('.missao-prioridade').textContent]);
    assert.deepEqual(prioridades, [['1','Urgente'], ['2','Moderada'], ['3','Leve'], ['1','Urgente']]);
    click('#so-urgentes');
    assert.equal(cardMissao(pendentePrazo).hidden,false);
    assert.equal(cardMissao(noturnaPrazo).hidden,true);
    assert.equal(cardMissao(concluidaAgenda).hidden,true);
    click('#limpar-turno');
    assert.equal(cardMissao(noturnaPrazo).hidden,false);
    assert.equal(cardMissao(concluidaAgenda).hasAttribute('data-em-aberto'), false);
    assert.deepEqual([sel('#ver-abertas span').textContent, sel('#ver-concluidas span').textContent], ['3','1']);
    assert.equal(cardMissao(concluidaAgenda).hidden,true);
    click('#ver-concluidas');
    assert.equal(cardMissao(pendentePrazo).hidden,true);
    assert.equal(cardMissao(concluidaAgenda).hidden,false);
    assert.equal(el('so-urgentes').hidden,true);
    click(cardMissao(concluidaAgenda).querySelector('.suiri-missao-titulo-abrir'));
    assert.equal(cardMissao(concluidaAgenda).querySelector('details').open,true);
    win.desenharTarefas([pendentePrazo, noturnaPrazo, pausadaPrazo, concluidaAgenda]);
    assert.ok(cardMissao(concluidaAgenda).querySelector('details').open);
    click('#ver-abertas');
    assert.equal(cardMissao(concluidaAgenda).hidden,true);
    assert.equal(el('so-urgentes').hidden,false);
    win.definirPainelLateral(true);
    click('#so-urgentes');
    assert.equal(el('painel-tarefa').hidden,false);
    assert.equal(el('painel-tarefa').querySelector('h3').textContent, pendentePrazo.titulo);
    assert.equal(cardMissao(pendentePrazo).hasAttribute('data-selecionada'),true);
    assert.equal(cardMissao(pendentePrazo).querySelector('.missao-ficha'),null);
    win.desenharTarefas([pendentePrazo, noturnaPrazo, pausadaPrazo, concluidaAgenda]);
    assert.equal(el('painel-tarefa').querySelectorAll('.missao-ficha').length,1);
    input('buscar-tarefa','sem-correspondencia');
    assert.equal(el('painel-tarefa').hidden,true);
    assert.equal(el('painel-tarefa').childElementCount,0);
    click('#limpar-turno');
    win.definirPainelLateral(false);
    assert.equal(el('painel-tarefa').hidden,true);
    assert.equal(cardMissao(pendentePrazo).querySelectorAll('.missao-ficha').length,1);
    console.log('Turno: lista por situação, detalhe lateral, atualização e retorno ao celular passaram.');
    assert.equal(sel('[aria-controls="lista-tarefas-abertura"] .missao-prioridade').textContent, '1 urgente');
    assert.equal(sel('[aria-controls="lista-tarefas-concluidas-main"] .missao-prioridade'), null);
    assert.equal(cardMissao(pendentePrazo).querySelector('.suiri-prazo-aviso'), null);
    assert.equal(cardMissao(noturnaPrazo).querySelector('.suiri-prazo-aviso').hidden, true);
    assert.equal(cardMissao(pausadaPrazo).querySelector('.suiri-prazo-aviso'), null);
    assert.match(cardMissao(concluidaAgenda).textContent, /Próxima reabertura · 02\/03\/2026 às 07:15/);
    agoraPrazo = Date.parse('2026-02-02T04:30:00Z');
    win.atualizarPrazoVisivelSuiri();
    assert.equal(cardMissao(pendentePrazo).classList.contains('tarefa-atrasada-alerta'), false);
    assert.equal(cardMissao(noturnaPrazo).classList.contains('tarefa-atrasada-alerta'), true);
    assert.match(cardMissao(noturnaPrazo).querySelector('.suiri-prazo-aviso').textContent, /limite às 01:30/);
} finally {
    win.Date.now = dataReal;
    await win.carregarTarefas();
}
console.log('Missão: alerta após início, prazo à meia-noite, pausa e próxima reabertura passaram.');

const prepararRotinas = fila.then(async () => {
    for (const arquivo of ['06_PONTUACAO_TAREFAS', '15_EXECUCAO_E_EDICAO_DE_TAREFAS', '27_AGENDA_DE_ROTINAS']) {
        await db.exec(fs.readFileSync(`banco/${arquivo}.sql`, 'utf8'));
    }
    await db.exec(fs.readFileSync('supabase/migrations/20261219154809_execucao_missoes_por_participante.sql', 'utf8'));
});
fila = prepararRotinas.then(() => {}, () => {});
await prepararRotinas;
win.toggleFormDelegar();
input('input-tarefa', 'Rotina QA do Ao vivo');
assert.equal(el('select-prioridade').selectedOptions[0].textContent, 'Leve');
input('select-prioridade', '1');
input('input-inicio-previsto', '08:20');
input('input-horario-limite-alerta', '10:30');
const intervaloReinicio = el('select-intervalo-reinicio');
assert.equal(intervaloReinicio.value, '1');
assert.deepEqual(Array.from(intervaloReinicio.options, opcao => Number(opcao.value)),
    Array.from({length:30}, (_, indice) => indice + 1));
input('select-intervalo-reinicio', '30');
win.adicionarCampoSubitem();
const campoMissao = sel('#form-nova-tarefa .input-subitem-dinamico');
campoMissao.value = 'Conferir materiais';
sel('#form-nova-tarefa .subitem-opcional').checked = true;
await win.criarTarefa();
const {rows: [rotinaAoVivo]} = await db.query("select * from tarefas where titulo='Rotina QA do Ao vivo'");
assert.equal(rotinaAoVivo.suiri_inicio_previsto, '08:20:00');
assert.equal(rotinaAoVivo.suiri_intervalo_reinicio_dias, 30);
assert.equal(rotinaAoVivo.subitens[0].opcional, true);
win.editarTarefaCompleta(rotinaAoVivo.id);
assert.equal(el('select-prioridade').value, '1');
input('select-prioridade', '2');
assert.equal(el('input-inicio-previsto').value, '08:20');
assert.equal(intervaloReinicio.value, '30');
el('check-tarefa-itens-obrigatorios').checked = false;
input('input-instrucao', 'Orientação da operação');
win.adicionarCampoSubitem();
win.document.querySelectorAll('#form-nova-tarefa .input-subitem-dinamico')[1].value = 'Item que ficará pendente';
await win.criarTarefa();

const hojeOperacao = win.dataLocal();
await win.carregarTarefas();
const emServico = 'lista-tarefas-em-servico';
const toggleServico = sel('[aria-controls="lista-tarefas-em-servico"]');
if (!el(emServico).classList.contains('oculto')) win.toggleCategoriaTarefas(emServico, toggleServico);
const acionarTarefa = botao => vm.runInContext(
    '(function () { return ' + botao.getAttribute('onclick') + ' })', domContext()
).call(botao);
const pegar = cardMissao(rotinaAoVivo).querySelector('.btn-iniciar');
assert.equal(pegar.textContent, 'Pegar');
assert.equal(sel('[aria-controls="lista-tarefas-abertura"] .missao-prioridade'), null);
assert.equal(win.verificarPontoParaOperar(), true, 'O livro ponto não muda com as ações de execução');
const inicioTarefa = acionarTarefa(pegar);
assert.match(el('confirmar-operacao-titulo').textContent, /iniciar esta tarefa/);
assert.equal(el('confirmar-operacao-detalhe').textContent, 'Rotina QA do Ao vivo');
assert.equal(el('confirmar-operacao-itens').children.length, 2);
click('[data-operacao-confirmar]');
await inicioTarefa;
assert.equal(el(emServico).classList.contains('oculto'), false);
assert.equal(toggleServico.getAttribute('aria-expanded'), 'true');
assert.ok(el(emServico).contains(cardMissao(rotinaAoVivo)));
const foco = () => el('suiri-missao-foco');
assert.equal(foco().open, true);
assert.equal(el('suiri-missao-foco-titulo').textContent, 'Rotina QA do Ao vivo');
assert.deepEqual([...foco().querySelectorAll('.suiri-missao-foco-checklist h3')].map(h=>h.textContent), ['Instruções e observações', 'Subtarefas']);
assert.match(foco().querySelector('.missao-instrucao').textContent, /Orientação da operação/);
assert.equal(win.document.querySelectorAll('#lista-tarefas .missao-turno').length, 3);
assert.equal(el('suiri-missao-rapida').hidden, false);
for (const alvo of [foco(), el('suiri-missao-rapida'), cardMissao(rotinaAoVivo)]) {
    assert.equal(alvo.dataset.prioridade, '2');
    assert.equal(alvo.querySelector('.missao-prioridade').textContent, 'Moderada');
}
assert.equal(foco().querySelector('.suiri-missao-faixa.extras').getAttribute('aria-valuemax'), '2');
assert.equal(foco().querySelector('.suiri-missao-faixa.obrigatorias'), null);
const avulsoProgresso = win.document.createElement('div');
avulsoProgresso.innerHTML = `
    <div data-progresso-tarefa="pessoa1:missao1"><span class="suiri-missao-faixa extras"><span style="--fracao:0"></span></span></div>
    <div data-progresso-tarefa="pessoa2:missao1"><span class="suiri-missao-faixa extras"><span style="--fracao:.5"></span></span></div>`;
const anteriorProgresso = win.suiriMissaoFoco.capturarProgresso(avulsoProgresso);
const [barraPessoa1, barraPessoa2] = avulsoProgresso.querySelectorAll('.suiri-missao-faixa > span');
let barrasAnimadas = 0;
barraPessoa1.animate = () => barrasAnimadas++;
barraPessoa2.animate = () => assert.fail('Progresso sem alteração foi animado.');
barraPessoa1.style.setProperty('--fracao', '1');
win.suiriMissaoFoco.animarProgresso(avulsoProgresso, anteriorProgresso);
assert.equal(barrasAnimadas, 1);
assert.ok(barraPessoa1.hasAttribute('data-avancou'));
assert.equal(barraPessoa2.hasAttribute('data-avancou'), false);
win.document.documentElement.dataset.visual = 'leve';
click('[data-missao-voltar]');
assert.equal(foco().open, false);
click(cardMissao(rotinaAoVivo).querySelector('.suiri-missao-titulo-abrir'));
assert.equal(foco().open, true);
assert.equal(sel('[data-missao-pausa]').textContent, 'Pausar tarefa');
assert.ok(cardMissao(rotinaAoVivo).querySelector('details').open);
assert.equal(cardMissao(rotinaAoVivo).querySelectorAll('.missao-itens input[type="checkbox"]').length, 0);
const botoesItens = () => [...cardMissao(rotinaAoVivo).querySelectorAll('.missao-acao-item')];
assert.deepEqual(botoesItens().map(b => b.textContent), ['Iniciar', 'Iniciar']);
assert.equal(botoesItens()[0].dataset.acao, 'iniciar_item');
assert.equal(foco().querySelector('.missao-item-opcional').textContent, 'Opcional');
await acionarTarefa(botoesItens()[0]);
assert.deepEqual(botoesItens().map(b => b.textContent), ['Finalizar', 'Iniciar']);
assert.equal(botoesItens()[0].dataset.acao, 'concluir_item');
assert.ok(cardMissao(rotinaAoVivo).querySelector('details').open);
await win.acaoTarefaSuiri(rotinaAoVivo.id, 'pausar');
assert.match(cardMissao(rotinaAoVivo).textContent, /Retomar/);
assert.doesNotMatch(cardMissao(rotinaAoVivo).textContent, /Finalizar/);
await win.acaoTarefaSuiri(rotinaAoVivo.id, 'retomar');
assert.deepEqual(botoesItens().map(b => b.textContent), ['Finalizar', 'Iniciar']);
await acionarTarefa(botoesItens()[0]);
assert.deepEqual(botoesItens().map(b => b.textContent), ['Refazer', 'Iniciar']);
assert.equal(botoesItens()[0].dataset.acao, 'reabrir_item');
assert.equal(foco().querySelector('.suiri-missao-faixa.extras').getAttribute('aria-valuenow'), '1');
for (const alvo of [foco(), el('suiri-missao-rapida'), cardMissao(rotinaAoVivo)]) {
    assert.ok(alvo.querySelector('.suiri-missao-faixa.extras > [data-em-curso]'));
}
assert.ok(foco().querySelector('.suiri-item-concluido .missao-item-marca'));
await acionarTarefa(foco().querySelector('[data-acao="reabrir_item"]'));
assert.deepEqual(botoesItens().map(b => b.textContent), ['Iniciar', 'Iniciar']);
assert.equal(foco().querySelector('.suiri-missao-faixa.extras').getAttribute('aria-valuenow'), '0');
assert.equal(foco().querySelector('[data-avancou], [data-em-curso], .suiri-item-concluido'), null);
await acionarTarefa(botoesItens()[0]);
await acionarTarefa(botoesItens()[0]);
const finalizarTarefa = cardMissao(rotinaAoVivo).querySelector('.missao-acoes .btn-concluir');
assert.equal(finalizarTarefa.textContent, 'Finalizar tarefa');
const tentativaFinalizacao = acionarTarefa(finalizarTarefa);
assert.match(el('confirmar-operacao-titulo').textContent, /finalizar esta tarefa/);
assert.match(el('confirmar-operacao-itens').textContent, /Concluído.*Item que ficará pendente.*Pendente/);
click('[data-operacao-cancelar]');
await tentativaFinalizacao;
assert.equal((await db.query('select status from tarefas where id=$1', [rotinaAoVivo.id])).rows[0].status, 'em_andamento');
await win.carregarPainelAoVivo();
assert.doesNotMatch(el('lista-historico-diario').textContent, /Rotina QA do Ao vivo/);
await como(db, muralStaff.id, 'update tarefas set ajudantes=array[$2::uuid] where id=$1', [rotinaAoVivo.id, muralStaff.id]);
await como(db, adminMissao, `update tarefas set status='concluida', hora_fim=$2 where id=$1`,
    [rotinaAoVivo.id, hojeOperacao + 'T10:03:00-03:00']);
await como(db, adminMissao, "update tarefas set status='pendente', assumido_por=null, ajudantes='{}', hora_inicio=null, hora_fim=null where id=$1", [rotinaAoVivo.id]);
await win.carregarTarefas();
assert.equal(foco().open, false);
await win.carregarPainelAoVivo();
const detalheAoVivo = [...win.document.querySelectorAll('#lista-historico-diario details')]
    .find(registro => registro.querySelector('summary').textContent.includes('Rotina QA do Ao vivo'));
assert.ok(detalheAoVivo);
assert.doesNotMatch(detalheAoVivo.textContent, /Administrador/);
assert.match(detalheAoVivo.textContent, /Funcionária/);
assert.equal(detalheAoVivo.open, false);
// Banco antigo conserva o comportamento legado; o cadastro migrado distingue
// execução atual de histórico, inclusive se a participação for desativada.
const verificarHistoricoAdmin = async participa => {
    vm.runInContext('mapaPerfis[' + JSON.stringify(adminMissao) + '].suiri_participa_missoes = ' + participa, domContext());
    await win.carregarPainelAoVivo();
    const detalhe = [...win.document.querySelectorAll('#lista-historico-diario details')]
        .find(registro => registro.querySelector('summary').textContent.includes('Rotina QA do Ao vivo'));
    assert.match(detalhe.textContent, /Administrador/);
    assert.match(detalhe.textContent, /Funcionária/);
};
await verificarHistoricoAdmin(true);
await verificarHistoricoAdmin(false);
vm.runInContext('delete mapaPerfis[' + JSON.stringify(adminMissao) + '].suiri_participa_missoes', domContext());
await win.carregarPainelAoVivo();
const detalheRestaurado = [...win.document.querySelectorAll('#lista-historico-diario details')]
    .find(registro => registro.querySelector('summary').textContent.includes('Rotina QA do Ao vivo'));
assert.doesNotMatch(detalheRestaurado.textContent, /Administrador/);
detalheRestaurado.open = true;
assert.match(detalheRestaurado.textContent, /Conferir materiais/);
assert.match(detalheRestaurado.textContent, /Feita às.*Duração de/);
assert.match(detalheRestaurado.textContent, /Item que ficará pendente.*Opcional/s);
assert.deepEqual([...detalheRestaurado.querySelectorAll('li')].map(item => item.dataset.estado), ['concluida', 'nao-iniciada']);
await win.carregarPainelAoVivo();
assert.equal(sel('#lista-historico-diario details').open, true);
const formPeriodo = el('suiri-historico-form');
assert.match(el('suiri-titulo-janela').textContent, /06:00 às 20:00/);
formPeriodo.elements.inicio.value = '12:00';
formPeriodo.elements.fim.value = '18:00';
await submit('suiri-historico-form');
await win.carregarPainelAoVivo();
assert.match(el('suiri-titulo-janela').textContent, /12:00 às 18:00/);
assert.doesNotMatch(el('lista-historico-diario').textContent, /Rotina QA do Ao vivo/);
click('#suiri-historico-restaurar');
await win.carregarPainelAoVivo();
assert.match(el('lista-historico-diario').textContent, /Rotina QA do Ao vivo/);
await db.query('delete from suiri_historico_tarefas where tarefa_id=$1', [rotinaAoVivo.id]);
await db.query('delete from tarefas where id=$1', [rotinaAoVivo.id]);
const {rows: [missaoCelebracao]} = await como(db, adminMissao, `
    insert into tarefas (empresa_id,titulo,criado_por,assumido_por,status,hora_inicio)
    values ($1,'Conclusão para celebrar',$2,null,'pendente',null) returning id
`, [empresaMissao, adminMissao]);
await como(db, adminMissao, "update tarefas set status='em_andamento',assumido_por=$2,hora_inicio=now() where id=$1", [missaoCelebracao.id,adminMissao]);
await win.carregarTarefas();
const conclusaoCelebracao = win.concluirTarefa(missaoCelebracao.id);
click('[data-operacao-confirmar]');
await conclusaoCelebracao;
assert.match(sel('.toast-celebracao').textContent, /Parabéns|Mais uma tarefa feita|Mandou bem/);
await db.query('delete from suiri_historico_tarefas where tarefa_id=$1', [missaoCelebracao.id]);
await db.query('delete from tarefas where id=$1', [missaoCelebracao.id]);
await win.carregarTarefas();
console.log('Ao vivo e Missão: Pegar expande, subtarefas iniciam, finalizam e reabrem, e a tarefa exige confirmação: PASS');

win.abrirModalTarefaAutonoma();
input('input-autonoma-titulo', 'Autônoma da gestão');
win.adicionarCampoSubitemAutonomo();
sel('#container-campos-subitens-autonoma .input-subitem-dinamico').value = 'Revisar salão';
await win.salvarTarefaAutonoma();
await win.carregarTarefas();
const {rows: [autonomaAdmin]} = await db.query("select id from tarefas where titulo='Autônoma da gestão'");
assert.equal(win.suiriMissaoFoco.abrir(autonomaAdmin.id), true);
assert.equal(sel('[data-missao-finalizar]').disabled, true);
assert.equal(cardMissao(autonomaAdmin).querySelector('.missao-acoes .btn-concluir'), null);
await win.concluirTarefa(autonomaAdmin.id);
assert.equal(el('confirmar-operacao-suiri').open, false);
await acionarTarefa(foco().querySelector('[data-acao="iniciar_item"]'));
await acionarTarefa(foco().querySelector('[data-acao="concluir_item"]'));
assert.equal(sel('[data-missao-finalizar]').disabled, false);
await responderOperacao('[data-missao-finalizar]', /finalizar esta tarefa/);
await esperar(() => !foco().open);
await fila;
assert.equal((await db.query('select status from tarefas where id=$1', [autonomaAdmin.id])).rows[0].status,'concluida');
assert.equal((await db.query('select id from avisos where tarefa_autonoma_id=$1', [autonomaAdmin.id])).rows.length,0);
await db.query('delete from suiri_historico_tarefas where tarefa_id=$1', [autonomaAdmin.id]);
await db.query('delete from tarefas where id=$1', [autonomaAdmin.id]);
console.log('Autônoma do administrador exige checklist e finaliza sem segundo aprovador: PASS');

const staffFoco = users[emailsTeste.staff];
const {rows: [missaoMista, missaoParalela]} = await db.query(`insert into tarefas
    (empresa_id, titulo, status, criado_por, assumido_por, hora_inicio, subitens, instrucao)
    values ($1,'Separar materiais','pendente',$2,null,null,$3,'Conferir <caixas> no depósito'),
           ($1,'Repor o balcão','pendente',$2,null,null,'[]',null)
    returning id`, [empresaMissao, adminMissao, JSON.stringify([
    {id: 'obrigatoria', texto: 'Separar caixas'},
    {id: 'extra', texto: 'Organizar etiquetas', opcional: true}
])]);
await win.carregarTarefas();
const pegarDesatualizado = acionarTarefa(cardMissao(missaoParalela).querySelector('.btn-iniciar'));
assert.equal(el('confirmar-operacao-suiri').open, true);
await como(db, staffFoco.id, `update tarefas set status='em_andamento', assumido_por=$1, hora_inicio=$2
    where id=any($3::uuid[])`, [staffFoco.id, hojeOperacao + 'T10:00:00-03:00', [missaoMista.id, missaoParalela.id]]);
click('[data-operacao-confirmar]');
await pegarDesatualizado;
assert.equal((await db.query('select assumido_por from tarefas where id=$1',[missaoParalela.id])).rows[0].assumido_por, staffFoco.id);
assert.equal(foco().open, false);
const {rows: [pontoFoco]} = await db.query(`insert into livro_ponto
    (empresa_id, perfil_id, data_registro, status_turno, horario_entrada)
    values ($1,$2,$3,'presente',now()) returning id`, [empresaMissao, staffFoco.id, hojeOperacao]);
await win.carregarTarefas();
await win.carregarPainelAoVivo();
const aoVivoFoco = [...win.document.querySelectorAll('.suiri-missao-ao-vivo-item')]
    .find(item => item.getAttribute('aria-label') === 'Separar materiais');
assert.ok(aoVivoFoco);
assert.equal(aoVivoFoco.querySelector('.obrigatorias').getAttribute('aria-valuemax'), '1');
assert.equal(aoVivoFoco.querySelector('.extras').getAttribute('aria-valuemax'), '1');
assert.equal(el('suiri-missao-rapida').hidden, true);
assert.match(cardMissao(missaoMista).textContent, /Unir-se/);
assert.match(cardMissao(missaoMista).textContent, /Editar tarefa/);
assert.doesNotMatch(cardMissao(missaoMista).textContent, /Reiniciar Tarefa|Pausar|Finalizar tarefa/);
assert.equal(cardMissao(missaoMista).querySelector('.missao-acao-item'), null);
assert.doesNotMatch(cardMissao(missaoParalela).textContent, /Pausar|Finalizar tarefa/);
await win.concluirTarefa(missaoParalela.id);
assert.equal(el('confirmar-operacao-suiri').open, false);
await acionarTarefa(cardMissao(missaoMista).querySelector('button[onclick*="entrarComoAjudante"]'));
const equipeFoco = (await db.query('select assumido_por, ajudantes from tarefas where id=$1',[missaoMista.id])).rows[0];
assert.deepEqual(equipeFoco, {assumido_por: staffFoco.id, ajudantes: [adminMissao]});
assert.equal(win.suiriMissaoFoco.abrir(missaoMista.id), true);
assert.ok(foco().querySelector('.missao-acao-item'));
assert.equal(sel('[data-missao-finalizar]').hidden, true);
assert.equal(sel('[data-missao-pausa]').hidden, true);
assert.equal(sel('[data-missao-finalizar]').disabled, true);
assert.match(sel('.suiri-missao-foco-status').textContent, /Ajudante/);
assert.doesNotMatch(cardMissao(missaoMista).textContent, /Unir-se|Pausar|Finalizar tarefa/);
click('[data-missao-voltar]');

// Uma entrada adiada deve acrescentar apenas quem pediu, sem trocar o responsável.
Object.defineProperty(win.navigator, 'onLine', {value:false, configurable:true});
await win.entrarComoAjudante(missaoParalela.id);
assert.equal(win.obterFilaOffline().at(-1).tipo, 'tarefa_unir');
assert.equal(win.suiriMissaoFoco.abrir(missaoParalela.id), false);
Object.defineProperty(win.navigator, 'onLine', {value:true, configurable:true});
await win.processarFilaOffline();
await fila;
assert.equal(win.obterFilaOffline().length, 0);
assert.deepEqual((await db.query('select assumido_por, ajudantes from tarefas where id=$1',[missaoParalela.id])).rows[0],
    {assumido_por: staffFoco.id, ajudantes: [adminMissao]});
await win.concluirTarefa(missaoParalela.id);
assert.equal(el('confirmar-operacao-suiri').open, false);
console.log('Missão em andamento: disputa por Pegar e Unir-se offline preservam o responsável: PASS');

const quadroFoco = () => sel(`#grade-colaboradores-painel details[data-colaborador="${staffFoco.id}"]`);
const historicoFoco = () => [...el('lista-historico-diario').querySelectorAll('details')]
    .find(item => item.querySelector('summary').textContent.includes('Separar materiais'));
assert.equal(quadroFoco().open, false);
click('[data-painel="pausa"]');
assert.ok(quadroFoco().hidden);
assert.ok(historicoFoco());
click('[data-painel="ativos"]');
assert.equal(quadroFoco().hidden,false);
click('[data-painel="todos"]');
click(quadroFoco().querySelector('summary'));
await esperar(() => quadroFoco().querySelector('.colab-missao-detalhes'));
assert.equal(quadroFoco().querySelectorAll('.colab-missao-detalhes').length, 2);
assert.equal(quadroFoco().querySelector('.missao-instrucao').textContent, 'Conferir <caixas> no depósito');
assert.match(quadroFoco().textContent, /Sem subtarefas registradas/);
assert.equal(quadroFoco().querySelector('.colab-missao-detalhes button'), null);
click(historicoFoco().querySelector('summary'));
for (const [acao, estado, rotulo] of [
    ['iniciar_item', 'iniciada', 'Em execução'],
    ['concluir_item', 'concluida', 'Concluída'],
    ['reabrir_item', 'nao-iniciada', 'Não iniciada']
]) {
    await como(db, staffFoco.id, "select suiri_acao_tarefa_v1($1,$2,'obrigatoria')", [missaoMista.id, acao]);
    await win.carregarTarefas({atualizarPainel:false});
    await win.carregarPainelAoVivo();
    for (const painel of [quadroFoco(), historicoFoco()]) {
        assert.equal(painel.open, true);
        const itens = [...painel.querySelectorAll('.linha-tempo-subitens li')];
        assert.deepEqual(itens.map(item => item.dataset.estado), [estado, 'nao-iniciada']);
        assert.equal(itens[0].querySelector('span').textContent, rotulo);
        assert.match(itens[1].textContent, /Não iniciada.*Opcional/s);
    }
}
click(quadroFoco().querySelector('summary'));
await win.carregarPainelAoVivo();
assert.equal(quadroFoco().open, false);
assert.equal(historicoFoco().open, true);

await abrir(staffFoco);
await win.carregarTarefas();
assert.equal(win.suiriMissaoFoco.abrir(missaoMista.id), true);
assert.equal(sel('[data-missao-finalizar]').disabled, true);
const seletorFoco = sel('.suiri-missao-escolha select');
assert.equal(seletorFoco.options.length, 2);
seletorFoco.value = missaoParalela.id;
seletorFoco.dispatchEvent(new win.Event('change'));
assert.match(foco().textContent, /Repor o balcão.*Sem subtarefas/s);
seletorFoco.value = missaoMista.id;
seletorFoco.dispatchEvent(new win.Event('change'));
await acionarTarefa(sel('#suiri-missao-foco [data-subitem="obrigatoria"]'));
await acionarTarefa(sel('#suiri-missao-foco [data-subitem="obrigatoria"]'));
assert.equal(sel('[data-missao-finalizar]').disabled, false);
assert.equal(foco().querySelector('.suiri-missao-faixa.obrigatorias').getAttribute('aria-valuenow'), '1');
assert.equal(foco().querySelector('.suiri-missao-faixa.extras').getAttribute('aria-valuenow'), '0');
await responderOperacao('[data-missao-finalizar]', /finalizar esta tarefa/);
await esperar(() => !foco().open);
assert.match(el('suiri-missao-rapida').getAttribute('aria-label'), /Repor o balcão/);
await db.query('delete from suiri_historico_tarefas where tarefa_id=$1', [missaoMista.id]);
await db.query('delete from tarefas where id in ($1,$2)', [missaoMista.id, missaoParalela.id]);
await db.query('delete from livro_ponto where id=$1', [pontoFoco.id]);
await abrir(users[emailsTeste.admin]);
console.log('Foco e progresso ao vivo: telas de funcionário e gestão, múltiplas missões e opcionais sem bloquear a finalização: PASS');

// Pontos sintéticos no Atlântico usados pelo GPS simulado.
const coordenadasQA = {latitude: 0.5, longitude: 0.5, accuracy: 8};
function simularGPS(obterCoordenadas) {
    Object.defineProperty(win.navigator, 'geolocation', {
        configurable: true,
        value: {getCurrentPosition: sucesso => sucesso({coords: obterCoordenadas(), timestamp: Date.now()})}
    });
}
const abrirEmpresa = () => win.abrirModalPerfilEmpresa();
const modalEmpresaFechado = () => el('modal-perfil-empresa').classList.contains('oculto');

abrirEmpresa();
simularGPS(() => coordenadasQA);
click('#empresa-usar-localizacao');
await esperar(() => el('empresa-localizacao-status').textContent.includes('Precisão estimada de 8 m'));
assert.equal(el('empresa-localizacao').value, '0.500000, 0.500000');
input('empresa-ponto-raio', '100');
await win.salvarDadosEmpresa();
assert.equal(modalEmpresaFechado(), false);
assert.match(el('empresa-localizacao-status').textContent, /habilitado no banco/);
assert.equal(el('empresa-localizacao').value, '0.500000, 0.500000');
assert.equal(el('empresa-ponto-raio').value, '100');

await db.exec(fs.readFileSync('banco/03_LOCALIZACAO_EMPRESA.sql', 'utf8'));
await win.salvarDadosEmpresa();
assert.equal(modalEmpresaFechado(), true);
await abrir(users[emailsTeste.admin]);
abrirAjuste('empresa');
assert.ok(!el('suiri-config-empresa').hidden);
await win.carregarDadosEmpresa();
abrirEmpresa();
assert.equal(el('empresa-localizacao').value, '0.5, 0.5');
assert.equal(el('empresa-ponto-raio').value, '100');
input('empresa-ponto-raio', '200');
await win.salvarDadosEmpresa();
assert.equal(modalEmpresaFechado(), true);
await win.carregarDadosEmpresa();
abrirEmpresa();
assert.equal(el('empresa-ponto-raio').value, '200');
win.fecharModalPerfilEmpresa();
console.log('Localização da empresa: GPS, aviso antes da migração, persistência e edição de raio: PASS');

nav('gestao');assert.equal(el('suiri-bloco-pagar').hidden,true);
click('[data-atalho-suiri="pagar"]');assert.equal(el('suiri-bloco-pagar').hidden,false);assert.equal(el('comercial-suiri').hidden,true);
click('[data-atalho-suiri="comercial"]');await esperar(()=>el('comercial-status').textContent==='');
{
 const filtro=el('comercial-situacao'), seletor=el('suiri-seletor-modal');
 const abrirFiltro=()=>click(filtro.nextElementSibling);
 abrirFiltro();assert.ok(seletor.open);
 click([...seletor.querySelectorAll('button.suiri-seletor-opcao')].find(b=>b.textContent==='Em atraso'));
 assert.equal(filtro.value,'atrasada');assert.ok(!seletor.open);
 abrirFiltro();click([...seletor.querySelectorAll('button.suiri-seletor-opcao')].find(b=>b.textContent==='Em aberto'));
 assert.equal(filtro.value,'aberto');
 const sum=sel('#comercial-suiri details summary');assert.equal(sum.dataset.suiriExpansao,'botao');
 click(sum);await esperar(()=>sum.getAttribute('aria-expanded')==='true');click(sum);await esperar(()=>sum.getAttribute('aria-expanded')==='false');
 console.log('Gestão comercial: seleção modal altera filtro real; expansão sem triângulo nativo PASS');
}
click('[data-comercial-tab="contatos"]');click('[data-suiri-acao="novo-contato"]');
sel('#form-contato-suiri [name="nome"]').value="Cliente d'Água <teste>";await submit('form-contato-suiri');await esperar(()=>el('suiri-contatos-lista').textContent.includes("Cliente d'Água"));assert.equal(el('suiri-contatos-lista').querySelector('teste'),null);console.log('customer / escape text: PASS');
click('[data-suiri-acao="nova-venda"]');const id=(await db.query('select id from suiri_contatos')).rows[0].id;el('venda-cliente').value=id;const row=el('venda-itens');row.querySelector('[name="descricao"]').value="Vinho d'Água";row.querySelector('[name="quantidade"]').value='3';row.querySelector('[name="valor"]').value='12,34';await submit('form-venda-suiri');await esperar(()=>el('suiri-total-receber').textContent.includes('37,02'));console.log('sale total 37,02 / automatic menu: PASS');
click('[data-comercial-tab="receber"]');click('[data-suiri-acao="receber"]');input('receber-valor','10,00');await submit('form-receber-suiri');await esperar(()=>el('suiri-total-receber').textContent.includes('27,02'));console.log('partial payment / balance 27,02: PASS');
{
    const periodoAntes=el('comercial-periodo').value;
    const preferencia=JSON.stringify(win.suiriVisao.ler('comercial'));
    input('comercial-busca','sem resultado');
    assert.equal(sel('#suiri-vendas-lista article'),null);
    click('[data-resumo-venda="atrasada"]');
    assert.equal(el('comercial-situacao').value,'atrasada');
    assert.equal(el('comercial-periodo').value,'todos');
    assert.ok(el('comercial-consulta').hidden);
    click('#comercial-exportar');
    assert.equal(el('comercial-consulta').hidden,false);
    assert.ok(el('comercial-opcoes').open);
    click('[data-resumo-venda="aberto"]');
    assert.match(el('suiri-vendas-lista').textContent,/27,02/);
    click('#comercial-restaurar');
    assert.equal(el('comercial-busca').value,'sem resultado');
    assert.equal(el('comercial-periodo').value,periodoAntes);
    assert.equal(JSON.stringify(win.suiriVisao.ler('comercial')),preferencia);
    input('comercial-busca','');
    console.log('Gestão: saldos, pagamento parcial e retorno à consulta sem alterar a preferência PASS');
}
click('[data-suiri-acao="csv"]');await esperar(()=>calls.some(x=>x.download));click('[data-suiri-acao="pdf-comercial"]');await esperar(()=>calls.some(x=>x.pdf));assert.match(calls.find(x=>x.pdf).pdf,/27,02/);console.log('CSV trigger / PDF report content: PASS (renderer mocked)');
win.abrirModalGerenciarCardapio();input('cardapio-texto','Água mineral; 5,00\nSuco de uva - R$ 12,50');click('[data-suiri-acao="preview-cardapio"]');assert.match(el('cardapio-preview').textContent,/2 itens válidos/);click('#btn-importar-cardapio');await esperar(()=>el('lista-itens-cardapio-gerenciar').textContent.includes('Suco de uva'));console.log('text menu preview and save: PASS');
nav('configuracoes');win.aplicarTemaSuiri('escuro');assert.equal(win.document.documentElement.dataset.tema,'escuro');win.aplicarTemaSuiri('claro');assert.equal(win.document.documentElement.dataset.tema,'claro');assert.equal(win.document.documentElement.dataset.theme,'light');console.log('manual light/dark: V4 setting, reference CSS and both selectors synchronized PASS');
{
    const login = el('visual-login'), ajustes = el('suiri-visual');
    const selecionado = painel => painel.querySelector('[data-suiri-visual]:checked').value;
    const pessoal = () => JSON.parse(win.localStorage.getItem('suiri:empresa:aparencia:v1:' + users[emailsTeste.admin].id)).valor;
    assert.equal(pessoal().tema, 'claro');
    const cenas = () => [...win.document.querySelectorAll('[data-suiri-cena]')];
    for (const painel of [login, ajustes]) {
        assert.deepEqual([...painel.querySelectorAll('label strong')].map(n => n.textContent), ['Ametista','Atlântico','Âmbar']);
        assert.equal(selecionado(painel), 'leve');
    }
    assert.equal(cenas().length, 4);
    assert.ok(cenas().every(c => c.querySelector('svg .se-aviao')));
    click('#suiri-abrir-cenas');
    assert.ok(el('config-visual').open);
    for (const [estilo, nome, elemento] of [['elegante-1','Atlântico','.se-barco'], ['elegante-2','Âmbar','.se-placa'], ['leve','Ametista','.se-aviao']]) {
        const painel = estilo === 'elegante-1' ? ajustes : login;
        click(painel.querySelector('input[value="' + estilo + '"]'));
        assert.equal(selecionado(login), estilo);
        assert.equal(selecionado(ajustes), estilo);
        assert.equal(win.document.documentElement.dataset.visual, estilo);
        assert.equal(sel('.suiri-assinatura-rodape span').textContent, nome);
        assert.equal(pessoal().visual, estilo);
        assert.equal(win.localStorage.getItem('suiri_visual'), null);
        assert.ok(cenas().every(c => c.dataset.suiriCena === estilo && c.querySelector(elemento)));
        const ids = cenas().flatMap(c => [...c.querySelectorAll('[id]')].map(n => n.id));
        assert.equal(ids.length, new Set(ids).size);
    }
    assert.equal(win.document.documentElement.dataset.tema, 'claro');
    const animacoes = login.querySelector('[data-suiri-movimento]');
    assert.equal(animacoes.checked, true);
    click(animacoes);
    assert.equal(pessoal().movimento, 'reduzido');
    assert.equal(win.localStorage.getItem('suiri_movimento'), null);
    assert.equal(ajustes.querySelector('[data-suiri-movimento]').checked, false);
    assert.equal(win.suiriMissaoFoco.capturarProgresso(avulsoProgresso).size, 0);
    click(ajustes.querySelector('[data-suiri-movimento]'));
    assert.equal(win.document.documentElement.dataset.movimento, 'ativo');
    assert.equal(animacoes.checked, true);
    click('#fechar-aparencia-login');
    assert.equal(el('config-visual').open, false);
    console.log('Três cenários, prévias, padrão Ametista, persistência, animações e sincronização entre acesso e ajustes PASS');
}
// The released backend keeps the existing ranking visible until the module migration is installed.
await esperar(() => !el('suiri-ranking').hidden && el('suiri-ranking-ajustes').hidden);
for (const arquivo of ['06_PONTUACAO_TAREFAS','09_CONFIGURACAO_MODULOS','10_RANKING_POR_EMPRESA']) {
    await db.exec(fs.readFileSync('banco/' + arquivo + '.sql','utf8'));
}
nav('perfil');
win.suiriAbrirRanking();
await esperar(() => el('suiri-ranking-posicao').textContent.includes('ainda não marcou pontos'));
assert.equal(el('suiri-progresso-xp').hidden, true);
el('suiri-desempenho').close();
nav('configuracoes');
await esperar(() => !el('suiri-ranking-habilitado').disabled);
assert.equal(el('suiri-ranking-habilitado').checked, true);
click('#suiri-ranking-habilitado');
await esperar(() => el('suiri-ranking').hidden && !el('suiri-ranking-habilitado').disabled);
await abrir(users[emailsTeste.staff]);
nav('perfil');
await fila;
assert.equal(el('suiri-ranking').hidden, true);
assert.equal(el('suiri-ranking-ajustes').hidden, true);
await abrir(users[emailsTeste.other]);
nav('perfil');
await esperar(() => !el('suiri-ranking').hidden);
await abrir(users[emailsTeste.admin]);
nav('configuracoes');
await esperar(() => !el('suiri-ranking-habilitado').disabled);
assert.equal(el('suiri-ranking-habilitado').checked, false);
click('#suiri-ranking-habilitado');
await esperar(() => !el('suiri-ranking').hidden && !el('suiri-ranking-habilitado').disabled);
console.log('Ranking na interface: esquema legado, configuração pelo administrador e isolamento passaram.');

await db.exec(fs.readFileSync('banco/11_VINCULOS_E_ACESSO_POR_EMPRESA.sql', 'utf8'));
const membroTeste = users[emailsTeste.staff];
await abrir(membroTeste);
await esperar(() => !win.inicializacaoSuiri);
assert.equal(el('tela-app').classList.contains('oculto'), false);
await db.query('update suiri_private.vinculos_empresa set ativo = false where usuario_id = $1', [membroTeste.id]);
await win.iniciarApp();
assert.equal(el('tela-app').classList.contains('oculto'), true);
assert.match(el('msg-erro').textContent, /Seu vínculo com esta empresa não está ativo/);
assert.equal(el('vinculo-pendente').classList.contains('oculto'), true);
await db.query('update suiri_private.vinculos_empresa set ativo = true where usuario_id = $1', [membroTeste.id]);
await win.iniciarApp();
assert.equal(el('tela-app').classList.contains('oculto'), false);
await abrir(users[emailsTeste.admin]);
console.log('Sessão por empresa: perfil existente, vínculo inativo e retomada após reativação passaram.');

await db.exec(fs.readFileSync('banco/12_DEPENDENCIAS_MODULOS.sql', 'utf8'));
nav('empresa');
await esperar(() => el('suiri-ranking-config-status').textContent.includes('Depende de Tarefas.'));
assert.equal(el('suiri-ranking-habilitado').disabled, false);
console.log('Ajustes do ranking mostram a dependência de Tarefas: PASS');

await db.exec(fs.readFileSync('banco/18_PROGRESSO_DAS_TAREFAS.sql', 'utf8'));
nav('perfil');
win.suiriAbrirRanking();
await esperar(() => el('suiri-total-xp').textContent === '0 XP de carreira' && !el('suiri-progresso-xp').hidden);
assert.equal(el('suiri-nivel-xp').textContent, 'Nível 1');
assert.equal(el('suiri-conquistas-xp').hidden, true);
const registrarXpTeste = pontos => db.query(`
    insert into suiri_private.pontos_execucao (empresa_id, perfil_id, execucao, fim, pontos_centavos)
    values ($1, $2, gen_random_uuid(), '2020-01-15T12:00:00Z', $3)
`, [empresaMissao, adminMissao, pontos]);
await registrarXpTeste(3025);
click('#suiri-ranking-atualizar');
await esperar(() => el('suiri-total-xp').textContent === '30,25 XP de carreira');
assert.equal(el('suiri-nivel-xp').textContent, 'Nível 2');
assert.equal(el('suiri-barra-xp').value, 5.25);
assert.equal(el('suiri-barra-xp').max, 50);
assert.match(el('suiri-conquistas-xp').textContent, /Primeiro XP · 25 XP/);
assert.match(el('suiri-ranking-posicao').textContent, /ainda não marcou pontos/);
await registrarXpTeste(11975);
click('#suiri-ranking-atualizar');
await esperar(() => el('suiri-nivel-xp').textContent === 'Nível 4');
assert.equal(el('suiri-barra-xp').hidden, false);
assert.equal(el('suiri-barra-xp').max, 100);
assert.match(el('suiri-conquistas-xp').textContent, /150 XP/);
await registrarXpTeste((123750 - 150) * 100);
click('#suiri-ranking-atualizar');
await esperar(() => el('suiri-nivel-xp').textContent === 'Nível 100');
assert.equal(el('suiri-barra-xp').max, 2500);
await registrarXpTeste((497500 - 123750) * 100);
click('#suiri-ranking-atualizar');
await esperar(() => el('suiri-nivel-xp').textContent === 'Nível 200');
assert.equal(el('suiri-barra-xp').value, 0);
assert.equal(el('suiri-barra-xp').max, 5000);
await abrir(users[emailsTeste.other]);
nav('perfil');
await esperar(() => !el('suiri-ranking').hidden);
assert.equal(el('suiri-progresso-xp').hidden, true);
win.suiriAbrirRanking();
await esperar(() => !el('suiri-progresso-xp').hidden);
assert.equal(el('suiri-total-xp').textContent, '0 XP de carreira');
await abrir(users[emailsTeste.admin]);
console.log('Janela de desempenho: ranking legado, XP acumulado, níveis, conquistas e isolamento passaram.');

await db.exec(fs.readFileSync('banco/19_CONFIGURACAO_RECOMPENSAS.sql', 'utf8'));
nav('empresa');
const gamificacao = el('suiri-config-gamificacao');
gamificacao.open = true;
await esperar(() => !gamificacao.querySelector('[type=submit]').disabled);
const premiacao = gamificacao.querySelector('[data-premiacao]');
const escolherModo = modo => {
    const seletor = gamificacao.querySelector('[name=modo]');
    seletor.value = modo;
    seletor.dispatchEvent(new win.Event('change'));
};
escolherModo('recompensas');
assert.equal(premiacao.hidden, false);
assert.equal(gamificacao.querySelectorAll('[data-nome]').length, 5);
const dinheiroRegras = gamificacao.querySelector('[name=dinheiro]');
dinheiroRegras.value = 'solicitacao';
dinheiroRegras.dispatchEvent(new win.Event('change'));
gamificacao.querySelector('[name=valor]').value = '5.00';
gamificacao.querySelector('[data-nome]').value = 'Folga combinada';
gamificacao.querySelector('[data-pontos]').value = '950';
click(gamificacao.querySelector('[data-remover]'));
const custoRefeicao = gamificacao.querySelector('[data-pontos]');
custoRefeicao.value = '310';
click(gamificacao.querySelector('[data-adicionar]'));
Array.from(gamificacao.querySelectorAll('[data-nome]')).at(-1).value = 'Café da manhã';
Array.from(gamificacao.querySelectorAll('[data-pontos]')).at(-1).value = '160';
click(gamificacao.querySelector('[type=submit]'));
await esperar(() => gamificacao.querySelector('[role=status]').textContent === 'Configuração salva.');
const configSalva = (await db.query('select configuracao from suiri_private.recompensas_empresa')).rows[0].configuracao;
assert.equal(configSalva.centavos_por_100, 500);
assert.equal(configSalva.catalogo[0].pontos, 310);
assert.equal(configSalva.catalogo.length, 5);
assert.equal(configSalva.catalogo.at(-1).nome, 'Café da manhã');
assert.ok(configSalva.catalogo.every(item => !item.nome.startsWith('Folga')));
escolherModo('ranking');
assert.equal(premiacao.hidden, true);
click(gamificacao.querySelector('[type=submit]'));
await esperar(() => gamificacao.querySelector('[role=status]').textContent === 'Configuração salva.');
nav('perfil');
await db.query(`
    insert into suiri_private.pontos_execucao (empresa_id, perfil_id, execucao, fim, pontos_centavos)
    values ($1, $2, gen_random_uuid(), now(), 250)
`, [empresaMissao, adminMissao]);
win.suiriAbrirRanking();
await esperar(() => el('suiri-ranking-posicao').textContent.includes('Sua posição: 1º'));
assert.equal(el('suiri-progresso-xp').hidden, true);
assert.equal(el('suiri-ranking-titulo').textContent, 'Mural dos Campeões');
assert.doesNotMatch(el('suiri-ranking').textContent, /\b(?:pts|pontos)\b/);
console.log('Configuração de recompensas: exemplos, edição, exclusão, criação, conversão e modo só ranking passaram.');

await db.exec(fs.readFileSync('banco/13_MODELOS_E_SETORES_EMPRESA.sql','utf8'));
await win.iniciarApp();
nav('empresa');
await esperar(() => el('suiri-modelo-empresa').options.length === 11);
el('suiri-modelo-empresa').value = 'mercado';
el('suiri-modelo-empresa').dispatchEvent(new win.Event('change', {bubbles:true}));
await submit('suiri-form-modelo');
await esperar(() => el('suiri-setores-status').textContent.includes('Modelo aplicado'));
assert.equal(el('suiri-nav').children[1].dataset.telaSuiri, 'central');
assert.equal(el('suiri-nav').children[2].dataset.telaSuiri, 'gestao');
const cozinha = sel('#suiri-lista-setores input[aria-label="Nome de Cozinha"]');
cozinha.value = 'Produção da cozinha';
cozinha.form.dispatchEvent(new win.Event('submit', {bubbles:true,cancelable:true}));
await esperar(() => el('suiri-setores-status').textContent === 'Setor renomeado.');
for (const id of ['admin-select-novo-setor','select-setor-tarefa','select-setor-aviso','filtro-setor-relatorio']) {
    assert.equal(el(id).querySelector('option[value="cozinha"]').textContent, 'Produção da cozinha');
}
input('suiri-novo-setor','Eventos');
await submit('suiri-form-novo-setor');
await esperar(() => el('suiri-setores-status').textContent === 'Setor adicionado.');
assert.ok([...el('select-setor-tarefa').options].some(o => o.text === 'Eventos'));
console.log('Modelos no site e APK: navegação, criação e renomeação de setores passaram.');

await db.exec(fs.readFileSync('banco/16_NAVEGACAO_POR_EMPRESA.sql', 'utf8'));
const ordemNav = () => [...win.document.querySelectorAll('#suiri-nav [data-tela-suiri]')].map(btn => btn.dataset.telaSuiri);
const ordemModelo = ['operacao','central','gestao','relatorios','painel','admin','perfil'];
nav('empresa');
await esperar(() => !sel('#suiri-form-navegacao fieldset').hidden);
assert.deepEqual(ordemNav(), ordemModelo);
assert.ok(sel('[data-atalho="operacao"] input').disabled);
assert.ok(sel('[data-atalho="perfil"] input').disabled);
click('[data-atalho="gestao"] [data-passo="-1"]');
click('[data-atalho="admin"] input');
click('[data-atalho="painel"] input');
assert.deepEqual(ordemNav(), ordemModelo);
await submit('suiri-form-navegacao');
await esperar(() => sel('#suiri-form-navegacao [role="status"]').textContent === 'Atalhos salvos.');
const personalizada = ['gestao','operacao','central','relatorios','perfil'];
assert.deepEqual(ordemNav(), personalizada);
const adminOutra = users[emailsTeste.other];
await abrir(adminOutra);
assert.deepEqual(ordemNav(), ['operacao','central','painel','gestao','relatorios','admin','perfil']);
nav('empresa');
await esperar(() => !sel('#suiri-form-navegacao fieldset').hidden);
click('[data-atalho="relatorios"] input');
await submit('suiri-form-navegacao');
await esperar(() => !ordemNav().includes('relatorios'));
await abrir(users[emailsTeste.staff]);
assert.deepEqual(ordemNav(), ['operacao','central','perfil']);
nav('configuracoes');
assert.ok(el('suiri-ajustes-navegacao').hidden);
assert.ok(el('suiri-menu-empresa').hidden);
nav('empresa');
assert.ok(el('conteudo-minha-empresa').classList.contains('oculto'));
nav('gestao');
assert.ok(el('conteudo-gestao-compras-contas').classList.contains('oculto'));
await abrir(users[emailsTeste.admin]);
assert.deepEqual(ordemNav(), personalizada);
nav('admin');
assert.ok(!el('conteudo-admin').classList.contains('oculto'));
assert.deepEqual(ordemNav(), personalizada);
nav('empresa');
click('#suiri-atalhos-padrao');
await esperar(() => sel('#suiri-form-navegacao [role="status"]').textContent === 'Ordem padrão restaurada.');
assert.deepEqual(ordemNav(), ordemModelo);
console.log('Navegação: edição da ordem, visibilidade, isolamento entre duas empresas, permissões e restauração passaram.');

// Central de configurações: os formulários mantêm as permissões e abrem na seção correta.
await db.exec(fs.readFileSync('banco/04_CATEGORIAS_COMPRAS.sql', 'utf8'));
await db.exec(fs.readFileSync('banco/17_HORARIOS_DA_EMPRESA.sql', 'utf8'));
await db.exec(fs.readFileSync('banco/26_LIVRE_PONTO_E_CARGOS.sql', 'utf8'));
await abrir(users[emailsTeste.admin]);
await win.suiriCategorias.carregar();
await win.carregarDadosEmpresa();
nav('admin');
const colaboradorConfig = users[emailsTeste.staff].id;
el('select-inspecionar-colab').value = colaboradorConfig;
await win.selecionarFuncionarioAdmin(colaboradorConfig);
abrirAjuste('equipe');
el('suiri-config-colaborador').value = colaboradorConfig;
el('suiri-config-colaborador').dispatchEvent(new win.Event('change'));
assert.ok(el('suiri-config-equipe').open);
assert.equal(el('suiri-config-colaborador').value, colaboradorConfig);
assert.equal(el('select-inspecionar-colab').value,colaboradorConfig);
assert.ok(el('select-inspecionar-colab').hidden);
assert.match(sel('#suiri-config-equipe .suiri-ficha-cabecalho').textContent,/Funcionária/);
assert.equal(sel('#suiri-config-equipe [onclick*="excluirColaboradorModal"]').closest('details').querySelector('summary').textContent,'Gerenciamento de acesso');
assert.ok(el('suiri-config-equipe').contains(el('admin-box-permissoes')));
assert.ok(el('suiri-config-equipe').contains(el('bloco-contrato-salario-inspecao')));
assert.ok(!el('admin-box-permissoes').classList.contains('oculto'));
const pontoConfig = el('suiri-config-livre-ponto');
assert.equal(pontoConfig.checked, true);
click(pontoConfig);
await esperar(() => el('inspecao-livre-ponto').textContent.includes('desativado'));
await win.carregarPainelAoVivo();
assert.match(el('grade-colaboradores-painel').textContent, /Dispensado de ponto/);
assert.doesNotMatch(el('grade-colaboradores-painel').textContent, /Administrador/);
await como(db, adminMissao, 'update perfis set is_socio=true where id=$1', [colaboradorConfig]);
await win.carregarPainelAoVivo();
assert.doesNotMatch(el('grade-colaboradores-painel').textContent, /Funcionária/);
assert.ok(![...el('filtro-historico-colab').options].some(o => o.value === colaboradorConfig));
await como(db, adminMissao, 'update perfis set is_socio=false where id=$1', [colaboradorConfig]);
click(pontoConfig);
await esperar(() => el('inspecao-livre-ponto').textContent.includes('ativo'));
const editorCargo = sel('#suiri-config-equipe details form');
editorCargo.querySelector('input').value = 'Atendimento de salão';
click(editorCargo.querySelector('button[type=submit]'));
await esperar(() => editorCargo.querySelector('[role="status"]').textContent === 'Cargo salvo.');
assert.ok([...el('suiri-cargo-personalizado').options].some(o => o.text === 'Atendimento de salão'));
assert.ok(el('suiri-config-categorias').contains(sel('[data-gerir-categorias="produto"]')));
assert.ok(el('suiri-config-categorias').contains(sel('[data-gerir-categorias="fornecedor"]')));
const categoriaConfig = sel('[data-gerir-categorias="produto"]');
assert.equal(categoriaConfig.hidden, false);
categoriaConfig.querySelector('[data-nome-categoria]').value = 'Itens de teste';
click(categoriaConfig.querySelector('.btn-secundario'));
await esperar(() => categoriaConfig.querySelector('[role="status"]').textContent === 'Categoria salva.');
assert.ok([...el('select-categoria-pedido').options].some(o => o.text === 'Itens de teste'));
el('check-is-gerente').checked = true;
await win.salvarConfiguracaoCargo();
await esperar(() => !win.inicializacaoSuiri);
assert.equal((await db.query('select is_gerente from perfis where id=$1', [colaboradorConfig])).rows[0].is_gerente, true);
el('check-is-gerente').checked = false;
await win.salvarConfiguracaoCargo();
await esperar(() => !win.inicializacaoSuiri);
const formHorarios = el('suiri-form-horarios');
assert.equal(formHorarios.elements.suiri_historico_inicio.value, '06:00');
assert.equal(formHorarios.elements.suiri_entrada_prevista.value, '09:30');
formHorarios.elements.suiri_historico_inicio.value = '07:00';
formHorarios.elements.suiri_entrada_prevista.value = '10:00';
await submit('suiri-form-horarios');
await esperar(() => formHorarios.querySelector('[role="status"]').textContent === 'Horários salvos.');
await win.carregarPainelAoVivo();
assert.match(el('suiri-titulo-janela').textContent, /07:00 às 23:30/);
const outroHorario = (await como(db, users[emailsTeste.other].id, 'select suiri_historico_inicio from empresas')).rows[0];
assert.equal(outroHorario.suiri_historico_inicio, '06:00:00');
assert.equal((await como(db, colaboradorConfig, "update empresas set suiri_historico_inicio='08:00' returning id")).rows.length, 0);
await assert.rejects(como(db, adminMissao, "update empresas set suiri_historico_inicio='23:40'"), {code: '23514'});
await abrir(users[emailsTeste.staff]);
nav('configuracoes');
assert.ok(el('suiri-config-equipe').hidden);
assert.equal(el('equipe-lista').childElementCount,0);
assert.ok(el('suiri-config-consumo-equipe').hidden);
assert.ok(sel('[data-area-equipe="consumo-equipe"]').hidden);

assert.ok(el('suiri-config-funcionamento').classList.contains('suiri-sem-acesso'));
await abrir(users[emailsTeste.admin]);
nav('configuracoes');
assert.equal(el('suiri-form-horarios').elements.suiri_historico_inicio.value, '07:00');
console.log('Configurações: edição da equipe, categorias, horários, permissões e isolamento passaram.');

// Exercise original supplier/payment, purchase and report functions.
nav('gestao');click('[data-comercial-tab="contatos"]');input('contato-filtro','fornecedor');click('[data-suiri-acao="novo-contato"]');sel('#form-contato-suiri [name="nome"]').value='Destilaria de teste';await submit('form-contato-suiri');await esperar(()=>el('sugestoes-fornecedores').innerHTML.includes('Destilaria'));console.log('supplier and payable autocomplete: PASS');
input('input-conta-fornecedor-gestao','Destilaria de teste');input('input-conta-valor-gestao','100');input('input-conta-vencimento-gestao',win.dataLocal());await win.salvarContaPagarGestao();
await win.carregarContasPagar();
assert.equal((await db.query('select * from contas_pagar')).rows.length,1);
win.filtrarContasHojeGestao();
assert.equal(el('filtro-visualizacao-contas-gestao').value,'ate_hoje');
assert.match(el('suiri-bloco-pagar').querySelector('.suiri-filtros-resumo').textContent,/Vencidas e de hoje/);
assert.match(el('container-itens-gestao-contas').textContent,/Destilaria de teste[\s\S]*100,00[\s\S]*Vence hoje/);
console.log('Contas: fornecedor, valor e filtro pelo alerta de vencimento PASS');
input('input-pedido','Copo de vidro');await win.criarPedidoCompra();assert.equal((await db.query('select * from pedidos_compra')).rows.length,1);await win.carregarPedidosCompra();assert.match(el('lista-pedidos').textContent,/Copo de vidro/);console.log('legacy purchase request and Central authorized team list: PASS');
async function abrirDetalhesRelatorio(){
    const detalhes=[...el('area-resultados-relatorio').querySelectorAll('.suiri-relatorio-preguicoso')];
    for(const d of detalhes){d.open=true;await esperar(()=>d.dataset.carregado==='1');for(const g of d.querySelectorAll('.suiri-historico-grupo')){g.open=true;await esperar(()=>g.querySelector('tbody'));}}
}
nav('relatorios');input('data-inicio',win.dataLocal());input('data-fim',win.dataLocal());input('tipo-relatorio','pedidos');await win.gerarRelatorio();assert.equal(el('area-resultados-relatorio').querySelector('tbody'),null);await abrirDetalhesRelatorio();assert.match(el('area-resultados-relatorio').textContent,/Copo de vidro/);console.log('purchase report date range: PASS');
assert.match(el('area-resultados-relatorio').textContent,/Reposição por período/);
const adminRel = users[emailsTeste.admin].id;
const staffRel = users[emailsTeste.staff].id;
const empresaRel = (await db.query('select empresa_id from perfis where id=$1',[adminRel])).rows[0].empresa_id;
const setoresRel = (await db.query('select id,setor from perfis where id in ($1,$2)',[adminRel,staffRel])).rows;
await db.query("update perfis set setor = case when id=$1 then 'frente' else 'cozinha' end where id in ($1,$2)",[adminRel,staffRel]);
const valesRel = (await db.query("insert into vales(empresa_id,perfil_id,data_vale,valor,pago,observacao) values ($1,$2,'2026-07-14',53,false,'Apenas frente'),($1,$3,'2026-07-14',91,true,'Apenas cozinha'),($1,$2,'2026-07-13',10,false,'Comparação') returning id",
    [empresaRel,adminRel,staffRel])).rows;
const comprasRel = (await db.query(`
    insert into itens_comprados(empresa_id,perfil_id,registrado_por,data_compra,descricao_item,valor_unitario,porcentagem_desconto,valor_final)
    values ($1,$2,$2,'2026-07-14','2× Água de coco',20,30,14),
           ($1,$3,$2,'2026-07-14','Apenas cozinha',15,30,10.50),
           ($1,$2,$2,'2026-07-13','Consumo dia anterior',10,30,7),
           ($1,$2,$2,'2026-07-14','Registro antigo',null,null,5)
    returning id
`, [empresaRel,adminRel,staffRel])).rows;
await win.carregarDadosEmpresa();
nav('relatorios');input('tipo-relatorio','financeiro');input('data-inicio','2026-07-14');input('data-fim','2026-07-14');
el('filtro-setor-relatorio').add(new win.Option('Frente','frente'));
input('filtro-setor-relatorio','frente');
el('relatorios-comparar').checked=true;
await win.gerarRelatorio();await abrirDetalhesRelatorio();
assert.match(el('area-resultados-relatorio').textContent,/Apenas frente/);
assert.doesNotMatch(el('area-resultados-relatorio').textContent,/Apenas cozinha|91,00/);
assert.match(el('area-resultados-relatorio').textContent,/43,00 vs. anterior/);
assert.match(el('area-resultados-relatorio').textContent,/Histórico de 6 meses/);
assert.match(el('area-resultados-relatorio').textContent,/63,00/);
let arquivoRel;
win.suiriAndroid = {salvarArquivo:async (blob,nome,tipo)=>{
    const bytes = await new Promise((resolve,reject)=>{
        const reader = new win.FileReader();
        reader.onload=()=>resolve(Buffer.from(reader.result));
        reader.onerror=()=>reject(reader.error);
        reader.readAsArrayBuffer(blob);
    });
    arquivoRel={bytes,nome,tipo};
    return true;
}};
input('relatorios-formato','analitico');
click('#relatorios-excel');await esperar(()=>arquivoRel);
assert.match(arquivoRel.nome,/\.xlsx$/);
assert.match(arquivoRel.tipo,/spreadsheetml/);
assert.equal(arquivoRel.bytes.readUInt32LE(0),0x04034b50);
assert.match(arquivoRel.bytes.toString(),/Apenas frente/);
assert.doesNotMatch(arquivoRel.bytes.toString(),/Apenas cozinha/);
await esperar(()=>!el('relatorios-excel').disabled);
delete win.suiriAndroid;

const abrirLink = win.open;
let linkWhatsapp;
win.open = (url, alvo) => {
    assert.equal(alvo, '_blank');
    linkWhatsapp = new URL(url);
};
click('#relatorios-whatsapp');
assert.equal(linkWhatsapp.origin + linkWhatsapp.pathname, 'https://wa.me/');
assert.deepEqual([...linkWhatsapp.searchParams.keys()], ['text']);
const mensagemConsumo = linkWhatsapp.searchParams.get('text');
assert.match(mensagemConsumo,/Relatório de consumo/);
assert.match(mensagemConsumo,/14\/07\/2026 · 2× Água de coco/);
assert.match(mensagemConsumo,/Sem desconto: R\$\s*20,00 \| Com desconto: R\$\s*14,00 \(30%\)/);
assert.match(mensagemConsumo,/Total com desconto: R\$\s*19,00/);
assert.match(mensagemConsumo,/Totais referentes aos valores disponíveis/);
assert.doesNotMatch(mensagemConsumo,/Apenas cozinha|Consumo dia anterior|Apenas frente|Vales em aberto/);
await esperar(()=>!el('relatorios-whatsapp').disabled);

input('tipo-relatorio','consumo');
await win.gerarRelatorio();
await abrirDetalhesRelatorio();assert.match(el('area-resultados-relatorio').textContent,/2× Água de coco/);
assert.doesNotMatch(el('area-resultados-relatorio').textContent,/Vales em aberto|Apenas cozinha/);
let mensagemNativa;
win.suiriAndroid = {compartilharWhatsApp:async text=>{mensagemNativa=text;return true;}};
linkWhatsapp = undefined;
click('#relatorios-whatsapp');
await esperar(()=>!el('relatorios-whatsapp').disabled);
assert.equal(mensagemNativa,mensagemConsumo);
assert.equal(linkWhatsapp,undefined);
delete win.suiriAndroid;

const comprasLongas = (await db.query(`
    insert into itens_comprados(empresa_id,perfil_id,registrado_por,data_compra,descricao_item,valor_unitario,porcentagem_desconto,valor_final)
    select $1,$2,$2,'2026-07-14','Produto longo ' || lpad(n::text,3,'0') || repeat(' maçã',10),10,30,7
    from generate_series(1,60) n returning id
`, [empresaRel,adminRel])).rows;
await win.gerarRelatorio();
click('#relatorios-whatsapp');
assert.equal(el('relatorios-resumo-whatsapp').open,true);
assert.equal(linkWhatsapp,undefined);
assert.match(el('relatorios-resumo-texto').value,/Produto longo 060/);
assert.match(el('relatorios-resumo-texto').value,/Total com desconto: R\$\s*439,00/);
await esperar(()=>!el('relatorios-whatsapp').disabled);
await db.query('delete from itens_comprados where id=any($1::uuid[])',[comprasLongas.map(c=>c.id)]);

input('data-fim','2026-07-15');
assert.ok(el('relatorio-pdf-container').classList.contains('oculto'));
assert.equal(el('relatorios-resumo-whatsapp').open,false);
assert.equal(el('relatorios-resumo-texto').value,'');
click('#relatorios-whatsapp');
assert.equal(linkWhatsapp,undefined);
input('tipo-relatorio','pedidos');
await win.gerarRelatorio();
click('#relatorios-whatsapp');
assert.match(linkWhatsapp.searchParams.get('text'),/Pedidos de reposição[\s\S]*Itens listados:/);
await esperar(()=>!el('relatorios-whatsapp').disabled);
win.open = abrirLink;

input('data-fim','2026-07-15');
assert.ok(el('relatorio-pdf-container').classList.contains('oculto'));
input('tipo-relatorio','financeiro');input('data-inicio','2026-07-14');input('data-fim','2026-07-14');
const filtroMulti=el('filtro-setor-relatorio');
if(![...filtroMulti.options].some(o=>o.value==='cozinha'))filtroMulti.add(new win.Option('Cozinha','cozinha'));
win.suiriVisao.gravarSelecao(filtroMulti,['frente','cozinha']);
await win.gerarRelatorio();await abrirDetalhesRelatorio();
assert.match(el('area-resultados-relatorio').textContent,/Apenas frente/);
assert.match(el('area-resultados-relatorio').textContent,/Apenas cozinha/);
assert.ok(el('relatorios-opcoes').hidden);
click('#relatorios-compartilhar');
assert.equal(el('relatorios-saida').hidden,false);
click('#relatorios-ajustar');
assert.equal(el('relatorios-opcoes').hidden,false);
assert.equal(el('relatorios-saida').hidden,true);
click('[data-periodo-rel="hoje"]');
assert.equal(el('data-inicio').value,win.dataLocal());
assert.equal(el('data-fim').value,win.dataLocal());
assert.ok(el('relatorio-pdf-container').classList.contains('oculto'));
click('[data-periodo-rel="mes"]');
assert.equal(el('relatorios-periodo-atalho').value,'mes');
await win.irParaRelatorioFuncionario(staffRel,'produtividade');
assert.equal(win.suiriVisao.selecao(el('filtro-func-relatorio')),staffRel);
assert.equal(win.suiriVisao.selecao(filtroMulti),'todos');
assert.equal(el('tipo-relatorio').value,'produtividade');
assert.ok(!el('relatorio-pdf-container').classList.contains('oculto'));
input('filtro-func-relatorio','todos');
console.log('Relatórios: período rápido, descarte do resultado anterior, exportação e desempenho individual PASS');
console.log('Relatório combinado: múltiplos setores e histórico preguiçoso PASS');
el('relatorios-comparar').checked=false;
input('filtro-setor-relatorio','todos');
input('relatorios-formato','resumido');
for(const p of setoresRel)await db.query('update perfis set setor=$2 where id=$1',[p.id,p.setor]);
await db.query('delete from vales where id=any($1::uuid[])',[valesRel.map(v=>v.id)]);
await db.query('delete from itens_comprados where id=any($1::uuid[])',[comprasRel.map(c=>c.id)]);
await win.carregarDadosEmpresa();
console.log('Relatórios: setor aplicado ao histórico, comparação, Excel analítico e limpeza de resultados conferidos.');
const adminId=users[emailsTeste.admin].id;
await db.query("insert into suiri_contatos(empresa_id,tipo,nome) select empresa_id,'cliente','Cliente de volume '||s from perfis cross join generate_series(1,1001)s where perfis.id=$1",[adminId]);
await win.carregarComercialSuiri();assert.equal(Number(el('suiri-total-clientes').textContent),1002);console.log('commercial pagination beyond 1000 records: PASS');
await abrir(users[emailsTeste.staff]);assert.equal(win.document.querySelectorAll('#suiri-nav [data-tela-suiri]').length,3);nav('admin');assert.ok(el('conteudo-admin').classList.contains('oculto'));console.log('staff 3 tabs / admin forbidden: PASS');
const funcionarioGPS = users[emailsTeste.staff].id;
let localPonto = {...coordenadasQA, latitude: coordenadasQA.latitude + 0.001};
simularGPS(() => localPonto);
const empresaGPS = (await como(db, users[emailsTeste.admin].id, 'select id from empresas')).rows[0].id;
const [missaoDispensa, missaoAjudaDispensa] = (await como(db, adminRel, `
    insert into tarefas(empresa_id,titulo,criado_por,assumido_por,status,hora_inicio)
    values ($1,'Pegar com dispensa de ponto',$2,null,'pendente',null),
           ($1,'Ajudar com dispensa de ponto',$2,null,'pendente',null) returning id
`, [empresaGPS, adminRel])).rows;
await como(db, adminRel, "update tarefas set status='em_andamento',assumido_por=$2,hora_inicio=now() where id=$1", [missaoAjudaDispensa.id,adminRel]);
function editarComoAdmin(sql, parametros) {
    const alteracao = fila.then(() => como(db, adminRel, sql, parametros));
    fila = alteracao.then(() => {}, () => {});
    return alteracao;
}
const alterarLivrePonto = ativo => editarComoAdmin('update perfis set suiri_livre_ponto=$1 where id=$2', [ativo, funcionarioGPS]);
await win.carregarStatusPonto();
await win.carregarTarefas();
assert.equal(win.verificarPontoParaOperar(), false);
await win.iniciarTarefa(missaoDispensa.id);
await win.entrarComoAjudante(missaoAjudaDispensa.id);
assert.equal((await db.query('select status from tarefas where id=$1', [missaoDispensa.id])).rows[0].status, 'pendente');
assert.deepEqual((await db.query('select ajudantes from tarefas where id=$1', [missaoAjudaDispensa.id])).rows[0].ajudantes, []);

await alterarLivrePonto(false);
await win.carregarStatusPonto();
assert.ok(el('cartao-registro-ponto').classList.contains('oculto'));
assert.ok(el('btn-ponto-encerrar-anterior').classList.contains('oculto'));
assert.ok(el('btn-ponto-entrada').classList.contains('oculto'));
nav('operacao');
const pegarDispensado = win.iniciarTarefa(missaoDispensa.id);
assert.match(el('confirmar-operacao-titulo').textContent, /iniciar esta tarefa/);
click('[data-operacao-confirmar]');
await pegarDispensado;
assert.equal((await db.query('select assumido_por from tarefas where id=$1', [missaoDispensa.id])).rows[0].assumido_por, funcionarioGPS);
if (el('suiri-missao-foco').open) click('[data-missao-voltar]');
await win.entrarComoAjudante(missaoAjudaDispensa.id);
assert.deepEqual((await db.query('select ajudantes from tarefas where id=$1', [missaoAjudaDispensa.id])).rows[0].ajudantes, [funcionarioGPS]);
if (el('suiri-missao-foco').open) click('[data-missao-voltar]');
input('input-autonoma-titulo', 'Tarefa autônoma com dispensa de ponto');
await win.salvarTarefaAutonoma();
const {rows: [autonomaDispensa]} = await db.query("select id from tarefas where titulo='Tarefa autônoma com dispensa de ponto' and criado_por=$1", [funcionarioGPS]);
assert.ok(autonomaDispensa);
assert.equal((await db.query('select id from livro_ponto where perfil_id=$1', [funcionarioGPS])).rows.length, 0);
const removidasDispensa = await editarComoAdmin('delete from tarefas where id=any($1::uuid[]) returning id',
    [[missaoDispensa.id, missaoAjudaDispensa.id, autonomaDispensa.id]]);
assert.equal(removidasDispensa.rows.length, 3);
await alterarLivrePonto(true);
await win.carregarStatusPonto();
await win.carregarTarefas();
assert.ok(!el('cartao-registro-ponto').classList.contains('oculto'));
assert.equal(win.verificarPontoParaOperar(), false);
console.log('Livro ponto: dispensa permite pegar, ajudar e iniciar tarefa autônoma. A regra volta ao reativar o ponto.');

await como(db, users[emailsTeste.admin].id,
    'update empresas set ponto_raio_m = 75 where id = $1', [empresaGPS]);
await responderOperacao('#btn-ponto-entrada', /entrar no turno/, false);
assert.equal((await db.query('select id from livro_ponto where perfil_id = $1', [funcionarioGPS])).rows.length, 0);
assert.equal(el('suiri-mensagem-entrada').open, false);
await responderOperacao('#btn-ponto-entrada', /entrar no turno/);
await esperar(() => el('toast-container').textContent.includes('fora da área'));
assert.equal((await db.query('select id from livro_ponto where perfil_id = $1', [funcionarioGPS])).rows.length, 0);
assert.equal(el('suiri-mensagem-entrada').open, false);
localPonto = coordenadasQA;
await responderOperacao('#btn-ponto-entrada', /entrar no turno/);
await esperar(() => !el('btn-ponto-saida').classList.contains('oculto'));
assert.equal(el('suiri-mensagem-entrada').open, true);
assert.equal(el('suiri-mensagem-entrada-titulo').textContent, 'Entrada registrada');
assert.ok(sel('#suiri-mensagem-entrada blockquote').textContent.length > 20);
click('[data-mensagem-entrada-fechar]');
assert.equal(el('suiri-mensagem-entrada').open, false);
localPonto = {...coordenadasQA, latitude: coordenadasQA.latitude + 0.01};
el('toast-container').replaceChildren();
await responderOperacao('#btn-ponto-saida', /sair do turno/);
await esperar(() => el('toast-container').textContent.includes('fora da área'));
await esperar(() => !el('btn-ponto-saida').disabled);
assert.equal((await db.query('select horario_saida from livro_ponto where perfil_id = $1', [funcionarioGPS])).rows[0].horario_saida, null);
localPonto = coordenadasQA;
await db.exec(fs.readFileSync('banco/20_MOMENTOS_DE_DESCANSO.sql', 'utf8'));
const turnoGPS = (await db.query('select id from livro_ponto where perfil_id = $1', [funcionarioGPS])).rows[0].id;
const registrarDescanso = (id, iniciar, quantidade) => como(db, id,
    'select suiri_registrar_descanso_v1($1,$2,$3)', [turnoGPS, iniciar, quantidade]);
await assert.rejects(() => registrarDescanso(users[emailsTeste.other].id, true, 0), {code: '22023'});
await assert.rejects(() => como(db, funcionarioGPS,
    "update livro_ponto set suiri_descansos = '[{\"inicio\":\"2020-01-01\"}]' where id = $1", [turnoGPS]));
await win.carregarStatusPonto();
assert.equal(el('btn-ponto-descanso').classList.contains('oculto'), false);
await responderOperacao('#btn-ponto-descanso', /iniciar o momento de descanso/);
await esperar(() => el('status-ponto').textContent.includes('Em descanso'));
await assert.rejects(() => registrarDescanso(funcionarioGPS, true, 0), {code: '40001'});
await assert.rejects(() => como(db, funcionarioGPS, `
    insert into tarefas (empresa_id, titulo, criado_por, assumido_por, status, autonoma, hora_inicio)
    values ($1, 'Tarefa no descanso', $2, $2, 'em_andamento', true, now())
`, [empresaGPS, funcionarioGPS]), {code: '22023'});
assert.equal(win.verificarPontoParaOperar(), false);
await alterarLivrePonto(false);
await win.carregarStatusPonto();
assert.ok(el('cartao-registro-ponto').classList.contains('oculto'));
assert.ok(!el('btn-ponto-encerrar-anterior').classList.contains('oculto'));
assert.equal(win.verificarPontoParaOperar(), false);
await alterarLivrePonto(true);
await win.carregarStatusPonto();
await responderOperacao('#btn-ponto-descanso', /finalizar o momento de descanso/);
await esperar(() => el('btn-ponto-descanso').textContent === 'Pausar turno');
await responderOperacao('#btn-ponto-descanso', /iniciar o momento de descanso/);
await esperar(() => el('status-ponto').textContent.includes('Em descanso'));
await alterarLivrePonto(false);
await win.carregarStatusPonto();
await responderOperacao('#btn-ponto-encerrar-anterior', /sair do turno/);
await esperar(() => el('btn-ponto-encerrar-anterior').classList.contains('oculto'));
await alterarLivrePonto(true);
await win.carregarStatusPonto();
await esperar(() => el('status-ponto').textContent.includes('Concluído'));
const pontoGPS = (await db.query(`
    select horario_saida, ponto_geolocalizacao, suiri_descansos,
        (suiri_descansos->1->>'fim')::timestamptz =
            greatest(horario_saida, (suiri_descansos->1->>'inicio')::timestamptz) as descanso_encerrado
    from livro_ponto where perfil_id = $1
`, [funcionarioGPS])).rows[0];
assert.ok(pontoGPS.horario_saida);
assert.equal(pontoGPS.ponto_geolocalizacao, null);
assert.equal(pontoGPS.suiri_descansos.length, 2);
assert.equal(pontoGPS.descanso_encerrado, true);
await win.atualizarNotificacoesSuiri();
const avisosPonto = el('alertas-lista').textContent;
assert.match(avisosPonto, /Funcionária iniciou o expediente/);
assert.match(avisosPonto, /Funcionária finalizou o expediente/);
assert.equal(avisosPonto.match(/Funcionária pausou o expediente/g)?.length, 2);
assert.equal(avisosPonto.match(/Funcionária retornou da pausa/g)?.length, 1);
console.log('Ponto pela interface: raio atualizado, entrada e saída dentro e fora da área: PASS');

await abrir(users[emailsTeste.admin]);
await db.query(`
    update livro_ponto set horario_entrada = $1::date + time '08:00',
        horario_saida = $1::date + time '16:00', suiri_descansos = jsonb_build_array(
            jsonb_build_object('inicio', $1::date + time '12:00', 'fim', $1::date + time '13:00'))
    where perfil_id = $2
`, [win.dataLocal(), funcionarioGPS]);
nav('relatorios');
input('data-inicio', win.dataLocal());
input('data-fim', win.dataLocal());
input('tipo-relatorio', 'frequencia');
await win.gerarRelatorio();
await abrirDetalhesRelatorio();
const linhaJornada = [...el('area-resultados-relatorio').querySelectorAll('tr')].find(linha => linha.textContent.includes('Funcionária'));
assert.deepEqual([...linhaJornada.cells].slice(-2).map(celula => celula.textContent), [
    win.formatarTempoDuracao(60), win.formatarTempoDuracao(420)
]);
console.log('Descanso: confirmações, encerramento automático e relatório de horas trabalhadas passaram.');
await win.carregarDadosEmpresa();
abrirEmpresa();
input('empresa-localizacao', '');
input('empresa-ponto-raio', '');
await win.salvarDadosEmpresa();
assert.equal(modalEmpresaFechado(), true);
await win.carregarDadosEmpresa();
abrirEmpresa();
assert.equal(el('empresa-localizacao').value, '');
assert.equal(el('empresa-ponto-raio').value, '');
win.fecharModalPerfilEmpresa();
await abrir(users[emailsTeste.staff]);
const bad=await win.executarOuOffline('vale_insert',{valor:1},async()=>({error:{code:'42501',message:'Sem permissão'}}));assert.ok(bad.error);assert.equal(win.obterFilaOffline().length,0);console.log('server rejection is not offline success: PASS');
const menuGesto = el('suiri-menu-lateral');
function toque(target, tipo, pontos) {
    const evento = new win.Event(tipo, {bubbles:true,cancelable:true});
    const campo = tipo === 'touchend' ? 'changedTouches' : 'touches';
    Object.defineProperty(evento, campo, {value:pontos.map(([clientX,clientY,identifier=1]) => ({clientX,clientY,identifier}))});
    target.dispatchEvent(evento);
    return evento;
}
function gesto(target, inicio, fim, movimentos = []) {
    toque(target, 'touchstart', [inicio]);
    for (const ponto of movimentos) toque(target, 'touchmove', [ponto]);
    return toque(target, 'touchend', [fim]);
}
const tarefasGesto = el('secao-tarefas');
gesto(tarefasGesto, [235,400], [65,405]);
assert.equal(menuGesto.open,false);
assert.ok(!el('conteudo-operacional').classList.contains('oculto'));
gesto(tarefasGesto, [65,400], [235,405]);
assert.equal(menuGesto.open,true);
assert.ok(!el('conteudo-operacional').classList.contains('oculto'));
assert.equal(gesto(el('suiri-menu-ajustes'), [160,300], [101,324]).defaultPrevented,true);
assert.equal(menuGesto.open,false);

gesto(tarefasGesto, [65,400], [235,560], [[69,450]]);
assert.equal(gesto(tarefasGesto, [65,400], [95,402]).defaultPrevented,false);
assert.equal(menuGesto.open,false);
assert.equal(gesto(el('btn-tarefa-autonoma'), [65,400], [124,424]).defaultPrevented,true);
assert.equal(menuGesto.open,true);
menuGesto.close();
toque(tarefasGesto, 'touchstart', [[65,400],[75,410,2]]);
toque(tarefasGesto, 'touchend', [[235,405]]);
assert.equal(menuGesto.open,false);
toque(tarefasGesto, 'touchstart', [[65,400]]);
toque(tarefasGesto, 'touchcancel', []);
toque(tarefasGesto, 'touchend', [[235,405]]);
assert.equal(menuGesto.open,false);
const listaRolavel = win.document.createElement('div');
listaRolavel.style.overflowX = 'auto';
Object.defineProperties(listaRolavel,{scrollWidth:{value:300},clientWidth:{value:150}});
tarefasGesto.append(listaRolavel);
gesto(listaRolavel, [65,400], [235,405]);
assert.equal(menuGesto.open,false);
listaRolavel.remove();

win.localStorage.setItem('suiri_gesto_menu','nao');
gesto(tarefasGesto, [65,400], [235,405]);
assert.equal(menuGesto.open,false);
click('#suiri-menu-abrir');
assert.equal(menuGesto.open,true);
menuGesto.close();
win.localStorage.removeItem('suiri_gesto_menu');
el('suiri-desempenho').showModal();
gesto(tarefasGesto, [65,400], [235,405]);
assert.equal(menuGesto.open,false);
el('suiri-desempenho').close();
nav('configuracoes');
gesto(el('conteudo-configuracoes'), [65,400], [235,405]);
assert.equal(menuGesto.open,true);
assert.ok(!el('conteudo-configuracoes').classList.contains('oculto'));
menuGesto.close();

nav('operacao');
const raizVisual = win.document.documentElement;
raizVisual.dataset.visual = 'elegante-2';
let transicaoTeste;
win.document.startViewTransition = atualizar => {
    let finalizar;
    const finished = new Promise(resolve=>{finalizar=resolve;});
    transicaoTeste = {atualizar, finalizar, direcao:raizVisual.dataset.suiriDeslize, cancelada:false};
    const atual = transicaoTeste;
    return {ready:Promise.resolve(), finished, skipTransition(){atual.cancelada = true;finalizar();}};
};
gesto(tarefasGesto, [65,400], [235,405]);
assert.equal(transicaoTeste,undefined);
click('#suiri-nav [data-tela-suiri="perfil"]');
assert.equal(transicaoTeste.direcao,'avancar');
transicaoTeste.atualizar();
assert.ok(!el('conteudo-perfil').classList.contains('oculto'));
transicaoTeste.finalizar();
await Promise.resolve();
assert.equal(raizVisual.dataset.suiriDeslize,undefined);
click('#suiri-menu-abrir');
click('#suiri-nav [data-tela-suiri="operacao"]');
assert.equal(transicaoTeste.direcao,'voltar');
nav('operacao');
assert.equal(transicaoTeste.cancelada,true);
transicaoTeste.atualizar();
assert.ok(!el('conteudo-operacional').classList.contains('oculto'));
const matchMediaOriginal = win.matchMedia;
win.matchMedia = consulta => ({matches:consulta === '(prefers-reduced-motion: reduce)'});
transicaoTeste = undefined;
gesto(tarefasGesto, [65,400], [235,405]);
assert.equal(menuGesto.open,true);
click('#suiri-nav [data-tela-suiri="perfil"]');
assert.equal(transicaoTeste,undefined);
assert.ok(!el('conteudo-perfil').classList.contains('oculto'));
win.matchMedia = matchMediaOriginal;
delete win.document.startViewTransition;
raizVisual.dataset.visual = 'leve';
console.log('Menu: deslize para a direita, exclusões de gesto, preferência e transições por botão passaram.');
const consultasAntesDoCadastro = consultasCnpj;
await abrir();win.alternarModoCadastro();input('nome-cadastro','Novo funcionário');input('email',emailsTeste.novo);input('senha',crypto.randomUUID() + 'Aa!');await submit('form-login');input('input-onboarding-cnpj',cnpjFormatado);await win.confirmarValidacaoCNPJeCriarConta();
assert.ok(!el('onboarding-empresa-encontrada').classList.contains('oculto'));
assert.equal(el('onboarding-grupo-modelo').hidden, false);
assert.match(el('onboarding-modelo-sugestao').textContent, /restaurante/i);
assert.equal(el('onboarding-modelo-empresa').value, '', 'A sugestão não deve decidir pelo usuário.');
el('onboarding-modelo-empresa').value = 'padaria';
await win.confirmarValidacaoCNPJeCriarConta();
await esperar(()=>win.document.querySelectorAll('#suiri-nav [data-tela-suiri]').length===3);
assert.equal(consultasCnpj - consultasAntesDoCadastro, 1);
assert.equal(users[emailsTeste.novo].user_metadata.suiri_empresa.modelo, 'padaria');
assert.equal((await como(db, users[emailsTeste.novo].id, 'select public.suiri_setores_empresa_v1() as ajustes')).rows[0].ajustes.modelo, 'mercado');
console.log('Cadastro em dois passos: sugestão pelo CNAE, escolha manual e modelo da empresa existente passaram.');
// Submit as staff, review in another session, then use the approved catalog price.
await abrir(users[emailsTeste.staff]);
await esperar(()=>el('btn-consumo-pendencias').classList.contains('oculto'));
assert.ok(el('btn-consumo-pendencias').classList.contains('oculto'));
assert.equal(el('secao-meu-consumo').closest('main').id,'conteudo-central');
const unicoForm = el('form-meu-consumo');
for (const caminho of ['#cabecalho-topo-usuario [data-abrir-consumo]', '#resultados-funcao button']) {
    if (caminho.startsWith('#resultados')) {
        click('#suiri-menu-abrir');
        input('buscar-funcao','lançar meu consumo');
        assert.equal(el('resultados-funcao').childElementCount,1);
    }
    click(caminho);
    assert.ok(el('consumo-rapido').open);
    assert.equal(sel('#consumo-rapido form'),unicoForm);
    assert.equal(el('consumo-rapido').ownerDocument.activeElement,el('input-meu-consumo-desc'));
    assert.equal(sel('#consumo-rapido [name=perfil_id]'),null);
    click('#fechar-consumo');
    assert.equal(unicoForm.closest('main').id,'conteudo-central');
}
console.log('Atalho, busca e retorno de Meu consumo sem duplicar o formulário PASS');
assert.equal(el('secao-compras').closest('main').id,'conteudo-central');
assert.equal(el('atalho-vale-missao').closest('main').id,'conteudo-central');
nav('central');click('[data-central-secao="solicitacoes"]');
assert.ok(!el('central-secao-solicitacoes').hidden);
assert.ok(el('central-secao-avisos').hidden);
assert.ok(el('central-aprovacoes-consumo').classList.contains('oculto'));
await win.carregarPedidosCompra();assert.equal(el('lista-pedidos').childElementCount,0);
click('.turno-voltar');
click('#cabecalho-topo-usuario [data-abrir-consumo]');
input('input-meu-consumo-desc','Coca-Cola Lata');
input('input-meu-consumo-valor','6,50');
assert.ok(sel('[data-consumo-passo="-1"]').disabled);
click('[data-consumo-passo="1"]');
assert.equal(el('input-meu-consumo-qtd').value,'2');
assert.match(el('meu-consumo-total').textContent,/9,10/);
await submit('form-meu-consumo');
await esperar(()=>el('meu-consumo-historico').textContent.includes('Em análise'));
assert.ok(el('consumo-recentes').hidden);
assert.ok(el('pendencias-equipe').hidden);
assert.equal(el('consumo-rapido').open,false);
assert.equal(unicoForm.closest('main').id,'conteudo-central');
nav('central');click('[data-central-secao="solicitacoes"]');
assert.equal((await db.query("select * from itens_comprados where descricao_item ilike '%coca-cola%'")).rows.length,0);
input('input-meu-consumo-desc','Coca-Cola Lata');
assert.equal(el('input-meu-consumo-valor').value,'6,50');

await abrir(users[emailsTeste.admin]);
await esperar(()=>el('badge-consumo-pendencias').textContent==='1');
nav('central');click('[data-central-secao="avisos"]');
assert.ok(!el('central-aprovacoes-consumo').classList.contains('oculto'));
assert.equal(el('central-aprovacoes-contador').textContent,'1');
click('#central-aprovacoes-consumo');
await esperar(()=>sel('.consumo-revisao-item'));
const revisao=sel('.consumo-revisao-item');
revisao.querySelector('[name=preco]').value='7,00';
revisao.querySelector('[name=qtd]').value='3';
revisao.querySelector('[name=qtd]').dispatchEvent(new win.Event('input',{bubbles:true}));
assert.match(revisao.querySelector('output').textContent,/14,70/);
revisao.querySelector('[value=aprovar]').click();
await esperar(()=>el('badge-consumo-pendencias').classList.contains('oculto'));
click('#modal-consumo-pendencias [data-fechar-suiri]');nav('perfil');
await esperar(()=>el('lista-perfil-financeiro').textContent.includes('Nenhum vale'));
assert.match(el('perfil-financeiro-resultado').textContent,/Consumo registrado\s*R\$\s*0,00/);
assert.doesNotMatch(el('lista-perfil-financeiro').textContent,/Coca-Cola/);
await abrir(users[emailsTeste.staff]);
await esperar(()=>el('meu-consumo-historico').textContent.includes('Aprovado'));
await esperar(()=>sel('#consumo-itens-recentes button'));
assert.equal(el('consumo-itens-recentes').childElementCount,1);
click('#cabecalho-topo-usuario [data-abrir-consumo]');
click('#consumo-itens-recentes button');
assert.equal(el('input-meu-consumo-qtd').value,'3');
assert.equal(el('input-meu-consumo-valor').value,'7,00');
assert.match(el('meu-consumo-total').textContent,/14,70/);
assert.equal((await db.query("select id from itens_comprados where descricao_item ilike '%coca-cola%'")).rows.length,1);
click('#fechar-consumo');
input('input-meu-consumo-qtd','1');
console.log('Repetir consumo traz quantidade e preço aprovados sem gravar antes do envio PASS');
input('input-meu-consumo-desc','coca');
click('#dropdown-autocomplete-consumo button');
assert.equal(el('input-meu-consumo-valor').value,'7,00');
assert.equal(el('input-meu-consumo-valor').readOnly,true);
await submit('form-meu-consumo');
await esperar(()=>el('input-meu-consumo-desc').value==='');
const consumos=(await db.query("select valor_final from itens_comprados where descricao_item ilike '%coca-cola%' order by valor_final")).rows;
assert.deepEqual(consumos.map(x=>Number(x.valor_final)),[4.9,14.7]);
nav('perfil');
await esperar(() => !el('perfil-financeiro-resultado').hidden);
assert.match(el('perfil-financeiro-resultado').textContent,/Consumo registrado\s*R\$\s*19,60/);
assert.match(el('perfil-financeiro-resultado').textContent,/Histórico de 6 meses/);
assert.match(el('lista-perfil-financeiro').textContent,/Coca-Cola/);
const seletorMesPessoal = el('perfil-financeiro-mes');
const mesPessoalAtual = seletorMesPessoal.value;
seletorMesPessoal.value = win.suiriRelatoriosDados.isoMes(win.suiriRelatoriosDados.mes(mesPessoalAtual+'-01')-1).slice(0,7);
seletorMesPessoal.dispatchEvent(new win.Event('change'));
await esperar(() => !el('perfil-financeiro-resultado').hidden);
assert.match(el('perfil-financeiro-resultado').textContent,/Consumo registrado\s*R\$\s*0,00/);
assert.doesNotMatch(el('lista-perfil-financeiro').textContent,/Coca-Cola/);
nav('operacao');

console.log('staff consumption, discount, management notification, review, official price and direct repeat purchase: PASS');

Object.defineProperty(win.navigator,'onLine',{value:false,configurable:true});
input('input-meu-consumo-desc','Água de coco 300 ml');
input('input-meu-consumo-valor','7,50');
await submit('form-meu-consumo');
assert.equal(win.obterFilaOffline().at(-1).tipo,'consumo_rpc');
Object.defineProperty(win.navigator,'onLine',{value:true,configurable:true});
await win.processarFilaOffline();
assert.equal(win.obterFilaOffline().length,0);
await esperar(()=>el('meu-consumo-historico').textContent.includes('Água de coco'));
console.log('new consumption saved offline and queued for review on reconnect: PASS');
await abrir(users[emailsTeste.novo]);
const offlineUser=users[emailsTeste.novo].id;
await esperar(()=>!el('btn-ponto-entrada').classList.contains('oculto'));
Object.defineProperty(win.navigator,'onLine',{value:false,configurable:true});
await responderOperacao('#btn-ponto-entrada', /entrar no turno/);await esperar(()=>win.obterFilaOffline().length===1 && !el('btn-ponto-saida').classList.contains('oculto'));
assert.equal(el('suiri-mensagem-entrada-titulo').textContent, 'Entrada salva no aparelho');
assert.match(sel('[data-mensagem-entrada-status]').textContent, /Aguardando sincronização/);
click('[data-mensagem-entrada-fechar]');
await responderOperacao('#btn-ponto-saida', /sair do turno/);await esperar(()=>win.obterFilaOffline().length===2 && el('status-ponto').textContent.includes('Aguardando sincronização'));
Object.defineProperty(win.navigator,'onLine',{value:true,configurable:true});await win.processarFilaOffline();assert.equal(win.obterFilaOffline().length,0);
const pontosOffline=(await db.query('select * from livro_ponto where perfil_id=$1',[offlineUser])).rows;assert.equal(pontosOffline.length,1);assert.ok(pontosOffline[0].horario_saida);console.log('offline clock in/out then replay: one complete record PASS');
const parsed=win.parseCardapioSuiri('Água; 1.234,56\nágua; 7,00\nLinha sem preço');assert.equal(parsed.itens.length,1);assert.equal(parsed.itens[0].valor_padrao,7);assert.deepEqual([...parsed.erros],[3]);console.log('menu decimal comma / thousands / dedupe / invalid line: PASS');
// Actual handlers against the in-memory database; no live account is accessed.
await abrir(users[emailsTeste.admin]);nav('configuracoes');
await esperar(() => !win.inicializacaoSuiri && !el('suiri-ranking-habilitado').disabled);
await fila;
let promptUsado=false;win.prompt=()=>{promptUsado=true;throw Error('Não usar prompt para exclusão.');};
click('[data-suiri-acao="excluir-empresa"]');assert.ok(el('confirmar-exclusao-suiri').open);
const antesInvalido=win.qaChamadas.length;
input('exclusao-confirmacao','CNPJ-INEXISTENTE');await submit('form-exclusao-suiri');
assert.ok(el('confirmar-exclusao-suiri').open);assert.match(el('exclusao-status').textContent,/A confirmação não confere.*código ou CNPJ.*Nenhuma exclusão foi iniciada/);
assert.equal(win.qaChamadas.length,antesInvalido);assert.equal(el('exclusao-confirmacao').getAttribute('aria-invalid'),'true');
click('#exclusao-cancelar');assert.ok(!el('confirmar-exclusao-suiri').open);assert.equal(win.qaChamadas.length,antesInvalido);
console.log('deletion: wrong CNPJ stays open; mismatch and cancel perform no RPC: PASS');
click('[data-suiri-acao="excluir-conta"]');input('exclusao-confirmacao','excluir minha conta');await submit('form-exclusao-suiri');
await esperar(()=>el('exclusao-status').textContent.includes('administrador'));
assert.ok(el('confirmar-exclusao-suiri').open);assert.equal(el('exclusao-executar').disabled,false);
assert.equal((await db.query('select * from auth.users where id=$1',[users[emailsTeste.admin].id])).rows.length,1);
click('#exclusao-cancelar');console.log('deletion: real last-admin rejection remains visible and preserves account: PASS');
const rpcReal=new vm.Script('cliente.rpc.bind(cliente)').runInContext(domContext());
const pedidosExclusao=[];let liberarExclusao;let modo='ausente';
win.qaRpcExclusao=async(name,params)=>{
 pedidosExclusao.push({name,params});
 if(name==='suiri_arquivos_exclusao')return modo==='storage'?{error:{message:'Falha ao consultar as fotos'}}:{data:[],error:null};
 if(name==='suiri_excluir_empresa'){
  if(modo==='ausente')return{error:{code:'PGRST202',message:'Função indisponível no cache do servidor'}};
  if(modo==='pendente')return await new Promise(resolve=>{liberarExclusao=resolve;});
 }
 return rpcReal(name,params);
};
new vm.Script('cliente.rpc=window.qaRpcExclusao').runInContext(domContext());
click('[data-suiri-acao="excluir-empresa"]');input('exclusao-confirmacao',cnpjFormatado);await submit('form-exclusao-suiri');
await esperar(()=>el('exclusao-status').textContent.includes('não foi encontrada'));assert.ok(el('confirmar-exclusao-suiri').open);
assert.equal(pedidosExclusao.find(x=>x.name==='suiri_excluir_empresa').params.p_confirmacao,'EXCLUIR ' + documentosTeste.principal);
modo='storage';await submit('form-exclusao-suiri');await esperar(()=>el('exclusao-status').textContent.includes('Falha ao consultar as fotos'));
assert.ok(el('confirmar-exclusao-suiri').open);assert.equal(el('exclusao-executar').disabled,false);
console.log('deletion: formatted CNPJ reaches RPC; RPC and file errors persist for retry: PASS');
modo='pendente';await submit('form-exclusao-suiri');await esperar(()=>!!liberarExclusao);
assert.equal(el('exclusao-executar').disabled,true);assert.equal(el('exclusao-cancelar').disabled,true);
const qtd=pedidosExclusao.length;await submit('form-exclusao-suiri');assert.equal(pedidosExclusao.length,qtd);
const escape=new win.Event('cancel',{cancelable:true});el('confirmar-exclusao-suiri').dispatchEvent(escape);assert.ok(escape.defaultPrevented);
liberarExclusao({error:{message:'Recusa de teste'}});await esperar(()=>!el('exclusao-executar').disabled);
assert.ok(el('confirmar-exclusao-suiri').open);click('#exclusao-cancelar');
win.qaRpcRestaurado=rpcReal;new vm.Script('cliente.rpc=window.qaRpcRestaurado').runInContext(domContext());
assert.equal(promptUsado,false);console.log('deletion: pending request blocks double submit, cancel and Escape: PASS');
await abrir(users[emailsTeste.novo]);nav('configuracoes');let saidas=0;win.fazerLogoff=async()=>{saidas++;};
click('[data-suiri-acao="excluir-conta"]');input('exclusao-confirmacao','excluir   minha conta');await submit('form-exclusao-suiri');
await esperar(()=>saidas===1);await esperar(()=>!el('confirmar-exclusao-suiri').open);
assert.equal((await db.query('select * from auth.users where id=$1',[users[emailsTeste.novo].id])).rows.length,0);
assert.equal((await db.query('select * from perfis where id=$1',[users[emailsTeste.novo].id])).rows.length,0);
console.log('deletion: correct phrase deletes local Auth/profile then signs out: PASS');
// A concessão feita no formulário também vale para um funcionário sem cargo gerencial.
await db.exec(fs.readFileSync('banco/33_PERMISSOES_INDIVIDUAIS.sql', 'utf8'));
await abrir(users[emailsTeste.admin]);
abrirAjuste('equipe');
const destinatarioPermissoes = users[emailsTeste.staff].id;
el('suiri-config-colaborador').value = destinatarioPermissoes;
el('suiri-config-colaborador').dispatchEvent(new win.Event('change'));
for (const cargo of ['check-is-admin','check-is-socio','check-is-gerente']) el(cargo).checked = false;
win.toggleBoxPermissoes();
for (const campo of win.document.querySelectorAll('.perm-socio-check')) campo.checked = campo.value === 'inspecao';
await win.salvarConfiguracaoCargo();
await esperar(() => !win.inicializacaoSuiri);
assert.deepEqual((await db.query('select suiri_permissoes_individuais from perfis where id=$1', [destinatarioPermissoes])).rows[0].suiri_permissoes_individuais,['inspecao']);
await abrir(users[emailsTeste.staff]);
assert.deepEqual(ordemNav().sort(),['central','operacao','painel','perfil']);
nav('painel');
await esperar(() => el('grade-colaboradores-painel').children.length > 0);
assert.equal(el('grade-colaboradores-painel').querySelector('[onclick*="MensagemDireta"]'), null);
nav('gestao');
nav('relatorios');
nav('admin');
assert.ok(!el('conteudo-painel-ao-vivo').classList.contains('oculto'));
for (const tela of ['conteudo-gestao-compras-contas','conteudo-relatorios','conteudo-admin']) {
    assert.ok(el(tela).classList.contains('oculto'));
}
await como(db, users[emailsTeste.admin].id, "update perfis set suiri_permissoes_individuais='[]' where id=$1", [destinatarioPermissoes]);
await win.suiriConferirAcessos();
assert.deepEqual(ordemNav().sort(),['central','operacao','perfil']);
assert.ok(el('conteudo-painel-ao-vivo').classList.contains('oculto'));
console.log('Permissões na ficha: funcionário, Painel ao vivo isolado e retirada do acesso na sessão aberta: PASS');

await abrir(users[emailsTeste.admin]);nav('configuracoes');saidas=0;win.fazerLogoff=async()=>{saidas++;};
click('[data-suiri-acao="excluir-empresa"]');input('exclusao-confirmacao',documentosTeste.principal);await submit('form-exclusao-suiri');
await esperar(()=>saidas===1);await esperar(()=>!el('confirmar-exclusao-suiri').open);
assert.equal((await db.query('select * from empresas where cnpj=$1', [documentosTeste.principal])).rows.length,0);
assert.equal((await db.query('select * from empresas where cnpj=$1', [documentosTeste.outraEmpresa])).rows.length,1);
assert.equal((await db.query('select * from auth.users where id=$1',[users[emailsTeste.other].id])).rows.length,1);
console.log('deletion: CNPJ alone deletes local company and accounts; other company survives: PASS');

assert.deepEqual(errors,[]);console.log('uncaught DOM errors: 0');await fila;await new Promise(r=>setTimeout(r,350));await fila;
fs.writeFileSync('validacao/dom-calls.json',JSON.stringify(calls));win.close();await db.close();
