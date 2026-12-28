"""Teste offline com playwright. Executar na raiz do repositório."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from urllib.parse import urlsplit
import os
import re
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROME_BIN'),args=['--no-sandbox','--disable-gpu'])
 errs=[]
 def serve(route):
  u=urlsplit(route.request.url)
  if u.hostname!='localhost':return route.abort()
  path=Path('.'+u.path)
  if u.path=='/suiri-config.js':
   return route.fulfill(content_type='application/javascript',body='''window.suiriConfig={ambiente:'homologacao',siteAuth:'https://localhost/',supabaseUrl:'https://local.test',supabaseKey:'ficticia',cadastroGlobal:true,quiosqueServidor:true,googleWebClientId:'1-test.apps.googleusercontent.com'}''')
  if u.path=='/vendor/supabase.js':
   return route.fulfill(path='validacao/supabase-mock.js')
  if path.is_file():return route.fulfill(path=path)
  return route.abort()
 def start(lang):
  pg=b.new_page(locale=lang,viewport={'width':360,'height':800},service_workers='block')
  pg.set_default_timeout(3200)
  pg.route('**/*',serve)
  pg.on('pageerror',lambda e:errs.append(str(e)))
  pg.goto('https://localhost/index.html')
  pg.wait_for_selector('#idioma-entrada')
  return pg
 for lang,want in [('de-DE','de-DE'),('fr-CA','fr-FR'),('pt-PT','pt-PT'),('en-GB','en-US'),('es-MX','es-419'),('es-ES','es-ES'),('ja-JP','en-US'),('pt-BR','pt-BR')]:
  pg=start(lang)
  assert pg.locator('html').get_attribute('lang')==want
  for width in [320,360,430]:
   pg.set_viewport_size({'width':width,'height':800})
   assert pg.evaluate("document.documentElement.scrollWidth<=innerWidth")
   assert pg.evaluate("getComputedStyle(document.querySelector('#idioma-entrada')).backgroundImage==='none'")
   assert pg.eval_on_selector('#idioma-entrada', "e=>e.getBoundingClientRect().top>=document.querySelector('.suiri-marca-login').getBoundingClientRect().bottom")
  if lang!='pt-BR':pg.close()
 assert not errs,errs
 pg.select_option('#idioma-entrada','en-US')
 pg.wait_for_timeout(200)
 assert pg.inner_text('#btn-entrar')=='Sign in'
 pg.evaluate("""()=>{
 window.recarregarSessaoSuiri=()=>window.saved=true;
 window.testuser={id:'a',user_metadata:{full_name:'Equipe'}};
 window.supabase.createClient=()=>({auth:{signInWithOAuth:async x=>{window.provider=x.provider;return {error:true}}}});
 cliente.auth.updateUser=async x=>({data:x});
 cliente.from=()=>({select:()=>({order:async()=>({data:[{codigo:'restaurante',nome:'Restaurante'}]}),eq:()=>({maybeSingle:async()=>({data:null})})})});
 cliente.rpc=async(n,arg)=>{if(n==='suiri_versao')return {data:4}; if(n==='suiri_entrada_equipe_v1')return {data:{codigo:'SUI-1234-ABCDEF'}}; window.last=arg;return {data:'ok'}};
 }""")
 pg.click('#google-suiri')
 assert pg.evaluate('window.provider')=='google'
 pg.evaluate("async()=>{usuarioAtual=testuser;await window.iniciarApp()}")
 pg.wait_for_selector('#global-tipo')
 assert pg.input_value('#global-nome')=='Equipe'
 pg.select_option('#global-tipo','convite')
 assert pg.is_hidden('#global-pais') and pg.is_visible('#global-convite')
 pg.select_option('#global-tipo','empresa')
 pg.select_option('#global-pais','BR')
 pg.evaluate("window.consultarDadosCNPJReceita=async()=>({razao_social:'Teste Loja',cnae_fiscal:5611201})")
 pg.fill('#global-registro','11.222.333/0001-81')
 pg.locator('#global-suiri button').first.click()
 assert pg.input_value('#global-negocio')=='Teste Loja'
 assert pg.input_value('#global-setor')==''
 pg.select_option('#global-pais','FR')
 assert pg.input_value('#global-negocio')==''
 pg.select_option('#global-tipo','autonomo')
 assert pg.is_hidden('#global-registro')
 pg.fill('#global-negocio','Avisos')
 pg.select_option('#global-setor','restaurante')
 pg.click('#global-suiri button[type=submit]')
 pg.wait_for_selector('#global-codigo')
 assert pg.inner_text('#global-codigo')=='SUI-1234-ABCDEF'
 pg.click('#global-suiri button')
 pg.wait_for_function('window.saved')
 data=pg.evaluate('window.last.p')
 assert data['modelo']=='restaurante' and data['moeda']=='EUR' and 'registro' not in data and data['negocio']=='Avisos'
 pg.evaluate("suiriIdiomas.entrar({id:'b',user_metadata:{suiri_locale:'fr-FR'}})")
 assert pg.inner_text('#btn-entrar')=='Se connecter'
 pg.evaluate("suiriIdiomas.entrar({id:'c',user_metadata:{suiri_locale:'pt-BR'}})")
 assert pg.inner_text('#btn-entrar')=='Entrar'
 pg.evaluate("""()=>{
 empresaAtualId='empresa';
 cliente.rpc=async()=>({data:[{id:'a',nome:'Ana'},{id:'b',nome:'Gestão'}]});
 window.prepararAvataresSuiri=async()=>{};
 return document.getElementById('suiri-trocar-usuario').onclick()
 }""")
 pg.locator('.suiri-quiosque-conta').first.click()
 assert pg.is_hidden('#suiri-quiosque-email') and pg.is_visible('#suiri-quiosque-senha')
 assert pg.inner_text('#suiri-quiosque-nome')=='Gestão'
 pg.evaluate("""()=>{cliente.functions={invoke:async(n,p)=>{window.attempt=p.body;return {error:true}}}}""")
 pg.fill('#suiri-quiosque-senha','dummy')
 pg.click('#suiri-quiosque-form button[type=submit]')
 pg.wait_for_function('window.attempt')
 assert pg.evaluate('window.attempt.destino')=='b' and not pg.input_value('#suiri-quiosque-senha')
 pg.evaluate("""()=>{
  window.saved=false;
  cliente.functions.invoke=async()=>({data:{access_token:'mock',refresh_token:'mock'}});
  const auth={setSession:async()=>({data:{session:{access_token:'mock',refresh_token:'mock'},user:{id:'b'}}})};
  window.supabase.createClient=()=>({auth,rpc:async()=>({data:{usuario_id:'b',empresa_id:'empresa'}})});
  cliente.auth.setSession=auth.setSession;
 }""")
 pg.fill('#suiri-quiosque-senha','dummy')
 pg.click('#suiri-quiosque-form button[type=submit]')
 pg.wait_for_function('window.saved')
 assert pg.evaluate("localStorage.getItem('suiri-quiosque:empresa')")=='[]'
 pg.evaluate("""async()=>{
  cliente.rpc=async()=>({data:{pais:'FR',empresa_id:'empresa',moeda:'EUR',fuso:'Europe/Paris'}});
  await suiriGlobal.regiao('empresa')
 }""")
 assert '€' in pg.evaluate('suiriRelatoriosDados.formato(25,"brl")')
 assert pg.evaluate("suiriGlobal.instante('2026-12-26T23:30:00Z',true)")=='00:30'
 pg.evaluate("suiriIdiomas.entrar({id:'d',user_metadata:{suiri_locale:'en-US'}})")
 assert '€' in pg.evaluate('suiriGlobal.moeda(25)')
 assert pg.evaluate("suiriGlobal.data('2026-12-26')")=='12/26/2026'
 assert not errs,errs
 print('Success path, EUR, midnight, localized dates OK')
 print('Chromium OK • 8 locais, Google simulado, cadastro, convite, CNPJ, ramo, moeda, perfil e quiosque')
 b.close()
