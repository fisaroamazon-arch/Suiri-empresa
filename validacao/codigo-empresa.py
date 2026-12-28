"""Teste isolado do código em Minha empresa e Convites, com respostas simuladas."""
import os
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROME_BIN'),args=['--disable-gpu'])
    p=browser.new_page(viewport=dict(width=360,height=760),locale='pt-BR',service_workers='block')
    p.set_default_timeout(3600)
    errors=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    def serve(route):
        u=urlsplit(route.request.url)
        f=Path(u.path[1:] or 'index.html')
        if u.hostname=='localhost' and f.is_file():return route.fulfill(path=f)
        return route.abort()
    p.route('**/*',serve)
    p.route_web_socket('**/*',lambda ws:None)
    p.goto('https://localhost/')
    p.wait_for_selector('#suiri-config-convites',state='attached')
    p.evaluate("""()=>{
        document.querySelector('#tela-login').classList.add('oculto');
        document.querySelector('#tela-app').classList.remove('oculto');
        document.querySelector('#conteudo-minha-empresa').classList.remove('oculto');
        usuarioAtual={id:'ana'};perfilAtual={id:'ana',is_admin:true};empresaAtualId='loja';
        Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>window.copia=s}});
        cliente.rpc=async(n,arg)=>n==='suiri_entrada_equipe_v1'?{data:{codigo:'SUI-1234-ABCDEF',pedidos:[]}}:{data:[]};
        suiriConvites.atualizarAdmin();
    }""")
    cards=p.locator('.suiri-codigo-empresa')
    p.wait_for_function("Array.from(document.querySelectorAll('.suiri-codigo-empresa input')).filter(i=>i.value==='SUI-1234-ABCDEF').length===2")
    assert cards.count()==2
    for w in (320,360,430):
        p.set_viewport_size(dict(width=w,height=780))
        assert p.eval_on_selector('#conteudo-minha-empresa .suiri-codigo-empresa','e=>e.scrollWidth<=e.clientWidth && e.querySelector("input").scrollWidth<=e.querySelector("input").clientWidth+1')
    p.click('#conteudo-minha-empresa .suiri-codigo-empresa button')
    assert p.evaluate("window.copia==='SUI-1234-ABCDEF'")
    p.evaluate("""()=>{window.copia='';let grupo=document.querySelector('#suiri-config-convites');grupo.hidden=false;grupo.open=true;grupo.querySelector('.suiri-codigo-empresa button').click()}""")
    assert p.evaluate("window.copia==='SUI-1234-ABCDEF'")
    p.evaluate("""()=>{perfilAtual.is_admin=false;suiriConvites.atualizarAdmin()}""")
    assert cards.evaluate_all("cs=>cs.every(c=>c.hidden && !c.querySelector('input').value)")
    assert not errors,errors
    print('OK · Minha empresa e Convites, cópia, três larguras e troca de acesso')
    browser.close()
