"""Chromium + SDK do projeto. Todos os pedidos de rede são interceptados."""
import base64
import hashlib
import json
import os
import time
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
from playwright.sync_api import sync_playwright

def b64(b):
    return base64.urlsafe_b64encode(b).decode().rstrip('=')

def encode(obj):
    return b64(json.dumps(obj).encode())

base = 'https://localhost/Suiri-empresa/'
uid = '11111111-1111-4111-8111-111111111111'
user = dict(id=uid, email='pessoa@example.test', identities=[dict(provider='google')],
            app_metadata=dict(provider='google'), user_metadata=dict(full_name='Ana Teste'))
session = dict(user=user, token_type='bearer', expires_in=3600, refresh_token='ficticio',
               access_token='.'.join([encode(dict(alg='HS256', typ='JWT')),
                                      encode(dict(exp=int(time.time())+3600, sub=uid)), b64(b'teste')]))
errors = []
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROME_BIN'), args=['--disable-gpu'])
    def start(mode, env='producao'):
        pg = browser.new_page(locale='pt-BR', viewport={'width':360,'height':800}, service_workers='block')
        pg.set_default_timeout(4800)
        pg.on('pageerror', lambda exc:errors.append(str(exc)))
        calls = []
        def serve(route):
            req = route.request
            u = urlsplit(req.url)
            if u.hostname in ('localhost','alternativo.test'):
                path = u.path.removeprefix('/Suiri-empresa/') or 'index.html'
                if path == 'suiri-config.js':
                    cfg=json.loads(Path(path).read_text().split('Object.freeze(')[1].split(');')[0])
                    assert cfg['googleWebClientId'].endswith('.apps.googleusercontent.com')
                    cfg.update(cadastroGlobal=mode not in ('legado','blocked'),ambiente=env,siteAuth=base,supabaseUrl='https://local.test',supabaseKey='public-test')
                    return route.fulfill(content_type='application/javascript',body='window.suiriConfig='+json.dumps(cfg))
                if Path(path).is_file():
                    return route.fulfill(path=path)
            if u.hostname != 'local.test':
                return route.abort()
            headers = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*, authorization',
                       'Access-Control-Allow-Methods':'POST,GET,OPTIONS'}
            if req.method == 'OPTIONS':
                return route.fulfill(headers=headers)
            calls.append((u.path,parse_qs(u.query),req.post_data_json if req.post_data else None))
            def reply(data):
                return route.fulfill(headers=headers,json=data)
            if u.path == '/auth/v1/authorize':
                target = base+('#error=access_denied&error_description=internal' if mode=='denied' else '?code=mock')
                return route.fulfill(content_type='text/html',body=f'<script>location.replace({json.dumps(target)})</script>')
            if u.path == '/auth/v1/token':
                return reply(session)
            if u.path == '/auth/v1/user':
                return reply(user)
            if u.path.endswith('/suiri_versao'):
                return reply(4)
            if u.path.endswith('/perfis'):
                return reply([dict(id=uid,empresa_id='org',is_admin=True)] if mode in ('blocked','allowed','returning') else [])
            if u.path.endswith('/suiri_acesso_empresa_v1'):
                return reply(dict(usuario_id=uid,empresa_id='org' if mode in ('allowed','returning') else 'outra',is_admin=False))
            if u.path.endswith('/suiri_regiao_v1'):
                return route.fulfill(headers=headers,content_type='application/json',body='null')
            if u.path.endswith('/suiri_entrada_equipe_v1'):
                assert req.post_data_json=={'acao':'pedir','referencia':'SUI12AB3456CD'}
                return reply(dict(recebido=True))
            if u.path.endswith('/suiri_ver_convite_v1'):
                return reply('Restaurante')
            return reply([])
        pg.route('**/*',serve)
        pg.route_web_socket('**/*', lambda ws: None)
        if mode in ('native','returning'):
            pg.add_init_script("""window.SuiriAndroidNative=new Proxy({
              googleSignIn:(id,hash)=>{window.attempt={id,hash}}
            },{get:(o,k)=>o[k]||(()=>false)})""")
        pg.goto((base.replace('localhost','alternativo.test') if mode=='alias' else base)+('#convite='+'a'*64 if mode=='invite' else ''))
        return pg,calls
    for mode in ['web','alias','blocked','denied','invite','native','allowed','returning','legado']:
        user['identities']=[dict(provider='google')]
        if mode=='returning':
            user['identities'].insert(0,dict(provider='email'))
        pg,calls = start(mode)
        pg.wait_for_selector('#google-suiri')
        if mode=='web':
            for width in [320,360,430]:
                pg.set_viewport_size({'width':width,'height':800})
                assert pg.evaluate('document.documentElement.scrollWidth<=innerWidth')
            if os.getenv('LOGIN_SCREEN'):
                pg.screenshot(path=os.environ['LOGIN_SCREEN'])
            pg.context.set_offline(True)
            pg.click('#google-suiri')
            assert 'internet' in pg.inner_text('#msg-erro') and not calls
            pg.context.set_offline(False)
        if mode in ('native','returning'):
            pg.click('#google-suiri')
            pg.wait_for_function('window.attempt')
            pg.evaluate("suiriGoogleResultado('errado','ignorar')")
            assert pg.is_disabled('#google-suiri') and not calls
            pg.evaluate("suiriGoogleResultado(attempt.hash,'')")
            pg.wait_for_selector('#google-suiri:enabled')
            assert pg.is_hidden('#msg-erro')
            pg.click('#google-suiri')
            pg.wait_for_function('window.suiriGoogleResultado !== undefined')
            pg.evaluate('suiriGoogleResultado(attempt.hash,null)')
            pg.wait_for_selector('#msg-erro:visible')
        pg.click('#google-suiri')
        if mode in ('native','returning'):
            pg.wait_for_function('window.suiriGoogleResultado !== undefined')
            pg.evaluate("suiriGoogleResultado(attempt.hash,'id-token')")
        if mode=='denied':
            pg.wait_for_selector('#msg-erro:visible')
            assert 'internal' not in pg.inner_text('#msg-erro') and pg.url==base
            assert not any(p.endswith('/token') for p,q,d in calls)
        else:
            pg.wait_for_function("typeof usuarioAtual!=='undefined' && usuarioAtual?.id")
            if mode=='invite':
                pg.wait_for_selector('#suiri-convite-conta:visible')
                assert not any(p.endswith('/perfis') for p,q,d in calls)
            elif mode in ('web','alias','native'):
                pg.wait_for_selector('#global-referencia:visible')
                assert pg.is_hidden('#tela-app') and pg.input_value('#global-tipo')=='equipe'
                assert pg.is_hidden('#global-pais') and pg.is_hidden('#global-registro')
                assert 'pessoa@example.test' in pg.inner_text('#global-suiri')
                assert pg.get_by_text('Escolher outra conta Google').is_visible()
                pg.fill('#global-referencia','SUI-12AB-3456CD')
                pg.click('#global-suiri button[type=submit]')
                pg.wait_for_function("document.querySelector('#global-suiri [role=status]').textContent.includes('administrador receberá')")
                assert not any(p.endswith('/suiri_vincular_empresa') for p,q,d in calls)
                assert pg.is_hidden('#tela-app')
            elif mode in ('allowed','returning'):
                pg.wait_for_selector('#tela-app:not(.oculto)',state='attached')
                assert pg.evaluate("empresaAtualId==='org' && perfilAtual.is_admin===false")
            else:
                pg.wait_for_selector('#msg-erro:visible')
                assert pg.is_hidden('#tela-app') and pg.is_visible('#vinculo-pendente')==(mode!='blocked')
                if mode=='legado':assert 'Conta Google conectada' in pg.inner_text('#msg-erro')
            (params,body), = [(q,d) for p,q,d in calls if p.endswith('/token')]
            if mode in ('native','returning'):
                assert params['grant_type']==['id_token'] and body['provider']=='google'
                assert body['id_token']=='id-token' and pg.evaluate('attempt.id===suiriConfig.googleWebClientId')
                assert hashlib.sha256(body['nonce'].encode()).hexdigest()==pg.evaluate('attempt.hash')
                assert pg.evaluate('!window.suiriGoogleResultado')
            else:
                query, = [q for p,q,d in calls if p.endswith('/authorize')]
                assert query['provider']==['google'] and query['redirect_to']==[base] and query['prompt']==['select_account']
                assert params['grant_type']==['pkce'] and body['auth_code']=='mock'
                assert query['code_challenge']==[b64(hashlib.sha256(body['code_verifier'].encode()).digest())]
                assert pg.url==base and not pg.evaluate("Object.keys(sessionStorage).some(x=>x.includes('suiri-google'))")
        if mode=='returning':
            # A verificação de acesso também roda em segundo plano. A versão é consultada uma vez por abertura.
            assert sum(p.endswith('/suiri_versao') for p,q,d in calls)==1
            assert any(p.endswith('/suiri_acesso_empresa_v1') for p,q,d in calls)
            pg.reload()
            pg.wait_for_selector('#tela-app:not(.oculto)',state='attached')
            assert pg.evaluate("empresaAtualId==='org' && perfilAtual.is_admin===false")
            assert sum(p.endswith('/token') for p,q,d in calls)==1
        assert not errors,errors
        pg.close()
        print('OK',mode)
    for env in ['revisao','demo','teste']:
        pg,calls=start('web',env)
        assert not pg.locator('#google-suiri').count()
        pg.close()
        print('OK',env)
    browser.close()
