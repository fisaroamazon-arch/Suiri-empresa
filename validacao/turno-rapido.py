"""Quiosque e confirmações em aparelho simulado. Nenhuma requisição externa."""
import os,json
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROME_BIN'),args=['--disable-gpu'])
    p=b.new_page(viewport={'width':360,'height':760},locale='pt-BR',service_workers='block')
    p.set_default_timeout(3000)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    def servir(r):
        url=urlsplit(r.request.url)
        f=Path(url.path[1:] or 'index.html')
        if url.hostname=='localhost' and f.is_file():return r.fulfill(path=f)
        return r.abort()
    p.route('**/*',servir)
    p.route_web_socket('**/*',lambda ws:None)
    p.goto('https://localhost/')
    p.wait_for_selector('#suiri-turno-inicial',state='attached')
    p.evaluate("""()=>{
      window.foi=0;window.fazerLogoff=async()=>{foi++};
      window.recarregarSessaoSuiri=()=>{window.recarregou=true};
      document.querySelector('#tela-login').classList.add('oculto');
      document.querySelector('#tela-app').classList.remove('oculto');
      window.equipe=[{id:'a',nome:'Ana Silva',avatar_url:'https://localhost/icon-192x192.png'},{id:'b',nome:'Bruno Lopes'}];
      window.ativar=i=>{
        usuarioAtual={...equipe[i],email:equipe[i].id+'@example.invalid'};
        perfilAtual={...usuarioAtual,empresa_id:'e'};
        empresaAtualId='e';
        registroPontoAtual={id:'p'+usuarioAtual.id,empresa_id:'e',perfil_id:usuarioAtual.id,horario_entrada:'hoje'};
        window.suiriConfirmandoTroca=false;
        document.body.classList.remove('suiri-sessao-transicao');
        document.querySelector('#suiri-quiosque').close();
        window.recarregou=false;
      };
      ativar(0);
      window.suiriTeste=undefined;
      window.suiriOfflineLocal=undefined;
      window.pacotes={};window.trocas=0;
      const rpc=async (nome,arg,id=usuarioAtual.id)=>{
        if(nome==='suiri_equipe_basica') return {data:equipe};
        if(nome==='suiri_acesso_empresa_v1')return {data:{usuario_id:id,empresa_id:'e'}};
        if(nome!=='suiri_troca_turno_v1')return {data:null};
        if(arg.acao==='guardar'){
          pacotes[id]=arg.carga;
          return {data:{bilhete:'ticket-'+id}};
        }
        if(arg.acao==='confirmar')return {data:{ativo:!window.fechado}};
        if(window.fechado || !pacotes[arg.destino])return {data:null};
        if(arg.acao==='consultar')return {data:{ativo:true}};
        if(arg.acao==='usar'){const pacote=pacotes[arg.destino];delete pacotes[arg.destino];return {data:{pacote}};}
        return {data:null};
      };
      const sessao=id=>({user:{id},refresh_token:'teste-'+id,access_token:id});
      cliente={rpc,auth:{
        getSession:async()=>({data:{session:sessao(usuarioAtual.id)}}),
        setSession:async s=>{window.proximo=s.access_token;trocas++;return {data:{user:{id:proximo}}}}
      }};
      window.supabase={createClient:()=>{
        let id=null;
        const login=uid=>{id=uid;return {data:{user:{id},session:sessao(id)}}};
        return {rpc:(n,a)=>rpc(n,a,id),auth:{
          signInWithPassword:async arg=> arg.password==='simulada'?login(arg.email[0]):{error:true},
          refreshSession:async arg=>arg.refresh_token.startsWith('teste-')?login(arg.refresh_token.slice(-1)):{error:true}
        }};
      }};
    }""")
    p.evaluate("document.querySelector('#btn-ponto-saida').click()")
    p.wait_for_selector('.suiri-identidade-saida img')
    assert p.inner_text('#suiri-saida-nome')=='Ana Silva'
    assert 'sair do turno' in p.inner_text('#confirmar-operacao-titulo')
    assert p.locator('.suiri-identidade-saida img').bounding_box()['width']>=140
    if os.getenv('FOTO_TESTE'):p.screenshot(path=os.getenv('FOTO_TESTE'),animations='disabled')
    p.click('[data-operacao-cancelar]')
    p.evaluate('void confirmarSaidaContaSuiri()')
    assert 'sair da conta' in p.inner_text('#confirmar-operacao-titulo')
    p.click('[data-operacao-cancelar]')
    assert p.evaluate('foi===0')
    p.evaluate("document.querySelector('#suiri-turno-inicial').checked=true;suiriTurno.login('a')")
    def abrir():
        p.evaluate("document.querySelector('#suiri-trocar-usuario').onclick()")
        p.wait_for_selector('.suiri-quiosque-conta')
    abrir()
    p.click('.suiri-quiosque-conta')
    p.fill('#suiri-quiosque-email','b@example.invalid')
    p.fill('#suiri-quiosque-senha','errada')
    p.click('#suiri-quiosque-form [type=submit]')
    assert p.evaluate('trocas===0 && !pacotes.a')
    p.fill('#suiri-quiosque-senha','simulada')
    p.check('#suiri-turno-lembrar')
    p.click('#suiri-quiosque-form [type=submit]')
    p.wait_for_function('window.recarregou')
    assert p.evaluate("proximo==='b' && !!pacotes.a && !JSON.stringify([sessionStorage,localStorage,pacotes]).includes('teste-a')")
    p.evaluate("ativar(1)")
    abrir()
    assert 'Sem senha' in p.inner_text('.suiri-quiosque-acesso')
    p.click('.suiri-quiosque-conta')
    p.wait_for_function('window.recarregou')
    assert p.evaluate("trocas===2 && proximo==='a' && !pacotes.a")
    p.evaluate("ativar(0)")
    abrir()
    assert 'Sem senha' in p.inner_text('.suiri-quiosque-acesso')
    p.evaluate("Object.defineProperty(navigator,'onLine',{value:false, configurable:true})")
    p.click('.suiri-quiosque-conta')
    assert p.evaluate("trocas===2 && usuarioAtual.id==='a'")
    assert 'internet' in p.inner_text('#suiri-quiosque')
    p.evaluate("delete navigator.onLine")
    p.evaluate('window.fechado=true')
    p.click('.suiri-quiosque-conta')
    p.wait_for_selector('#suiri-quiosque-senha')
    assert p.evaluate("trocas===2 && usuarioAtual.id==='a'")
    p.click('#fechar-quiosque')
    p.evaluate('ativar(1);void confirmarSaidaContaSuiri()')
    assert p.inner_text('.suiri-identidade-saida span')=='BL'
    if os.getenv('CONTA_TESTE'):p.screenshot(path=os.getenv('CONTA_TESTE'),animations='disabled')
    p.click('[data-operacao-confirmar]')
    p.wait_for_function('foi===1')
    assert not errors,errors
    print('OK · foto, nome, iniciais, cancelar, sair da conta, senha inválida, troca por foto, saída remota entre seleção e troca')
    b.close()
