import asyncio, pathlib, os, base64
from playwright.async_api import async_playwright
async def main():
 async with async_playwright() as p:
  b=await p.chromium.launch(executable_path=os.environ['CHROME_BIN'],args=['--no-sandbox'])
  page=await b.new_page(viewport={'width':390,'height':820})
  errors=[]
  page.on('pageerror',lambda e: errors.append(str(e)))
  page.set_default_timeout(6000)
  html=pathlib.Path('index.html').read_text()
  css=''.join('<style>'+pathlib.Path(n).read_text()+'</style>' for n in ['style.css','turno.css','visual-suiri.css','marca.css','android/android-web.css','app-liquid.css'])
  start=html[html.index('<dialog id="lia-dialog"'):html.index('<script src="app-liquid.js')]
  start=start.replace('icon-512x512.png','data:image/png;base64,'+base64.b64encode(pathlib.Path('android/play/icone.png').read_bytes()).decode())
  await page.set_content('<html data-tema="claro"><head>'+css+'</head><body><button id="lia-config"></button><button id="lia-launch">abrir</button><button id="lia-central"></button>'+start+'</body></html>')
  await page.evaluate("""()=>{window.usuarioAtual={id:'u'};window.perfilAtual={id:'u',empresa_id:'e',is_admin:true};window.empresaAtualId='e';window.podeSuiri=()=>true;window.suiriConfig={};window.SuiriAndroidNative={liquidClear(){},voiceStop(){},voiceTake(){return ''},voiceStatus(){return '{"phase":"idle"}'},liquidStatus(){return JSON.stringify({engine:true,free:47e9,wifi:false,online:true,ram:12e9,models:['essential','plus','advanced','vision'].map((id,i)=>({id,installed:i===0,mb:[219,730,1150,1420][i],compatible:true}))})},liquidDownload(id,key,paid){window.call=[id,paid];return true;},liquidTake(){return '{"answer":"ok"}'}}}""")
  await page.add_script_tag(path='app-liquid.js')
  await page.click('#lia-launch')
  await page.fill('#lia-input','Leia a foto deste boleto')
  assert 'Vision' in await page.inner_text('#lia-pick')
  await page.click('#lia-use')
  assert await page.is_visible('#lia-get-vision')
  await page.click('[data-page=chat]')
  await page.fill('#lia-input','Compare dois planos de atendimento')
  await page.wait_for_timeout(200)
  await page.screenshot(path='chat60.png')
  await page.click('[data-page=models]')
  await page.screenshot(path='models60.png')
  await page.click('#lia-model-advanced [data-download]')
  await page.screenshot(path='confirm60.png')
  await page.click('#lia-yes')
  assert await page.evaluate('window.call')==['advanced',True]
  await page.click('[data-page=chat]')
  await page.evaluate('''()=>{window.serverAdmin=true;window.cliente={rpc:async(name)=>name==='suiri_ia_acesso_v1'?{data:{is_admin:window.serverAdmin,usuario_id:'u',empresa_id:'e',areas:['chat','bills','tasks']}}:{error:true},auth:{getUser:async()=>({data:{user:{id:'u'}}})},from(table){if(table!=='contas_pagar')throw Error('err');const ops=[];return {select(){return this},eq(k,v){ops.push([k,v]);return this},lt(k,v){ops.push([k,v]);return this},order(){return this},range(){window.ops=ops;return {data:[{fornecedor_descricao:'Teste',valor:'12.30',data_vencimento:'2026-01-10'}]}}}}}}''')
  await page.evaluate('''()=>{
    const base=cliente.rpc;window.grant=[];window.rev=null;
    cliente.rpc=async(n,p)=>{
     if(n==='suiri_ia_gerir_v1'){
      if(p.p_usuario){window.grant=p.p_areas;window.rev=window.grant.length?'v':null;}
      return {data:[{id:'f',nome:'Ana',setor:'Cozinha',areas:window.grant,revisao:window.rev}]};
     }
     return usuarioAtual.id==='u'?base(n):{data:{is_admin:false,usuario_id:'f',empresa_id:'e',areas:window.grant,revisao:window.rev}};
    };
    cliente.auth.getUser=async()=>({data:{user:usuarioAtual}});
    window.alert=msg=>window.alerted=msg;
   }''')
  await page.click('#lia-manage')
  await page.select_option('#lia-person','f')
  await page.check('#lia-enable')
  await page.check('#lia-areas [value=bills]')
  await page.screenshot(path='access60.png')
  await page.click('#lia-save')
  await page.wait_for_function("window.grant.includes('bills')")
  await page.click('#lia-access-close')
  await page.click('[data-lia-example*=contas]')
  assert '12,30' in await page.inner_text('#lia-result')
  assert not await page.is_visible('#lia-read')
  ops=await page.evaluate('window.ops')
  assert ['empresa_id','e'] in ops and ['status','pendente'] in ops and any(k=='data_vencimento' for k,v in ops)
  await page.evaluate('()=>{window.podeSuiri=()=>false;window.ops=null}')
  await page.click('#lia-send')
  assert 'Sem permissão' in await page.inner_text('#lia-result')
  assert await page.evaluate('window.ops') is None
  await page.evaluate('()=>{window.podeSuiri=()=>true;window.serverAdmin=false}')
  await page.click('#lia-send')
  assert 'Sem permissão' in await page.inner_text('#lia-result')
  assert await page.evaluate('window.ops') is None
  await page.evaluate('()=>{window.serverAdmin=true}')
  await page.click('#lia-send')
  assert '12,30' in await page.inner_text('#lia-result')
  await page.click('#lia-new-chat')
  await page.evaluate("document.documentElement.dataset.tema='escuro'")
  await page.wait_for_timeout(500)
  await page.screenshot(path='dark60.png')
  for w in [320,360,390,768]:
   await page.set_viewport_size({'width':w,'height':740})
   for name in ['chat','vision','models']:
    await page.click('[data-page='+name+']')
    print(w,name,await page.evaluate("document.querySelector('.lia-body').scrollWidth-document.querySelector('.lia-body').clientWidth"))
  await page.click('[data-page=chat]')
  await page.click('[data-lia-example*=contas]')
  assert '12,30' in await page.inner_text('#lia-result')
  await page.evaluate('()=>{window.perfilAtual={id:"f",empresa_id:"e",is_admin:false,is_gerente:true,is_socio:true};window.usuarioAtual={id:"f"};window.ops=null}')
  await page.wait_for_selector('#lia-dialog',state='hidden')
  assert '12,30' not in await page.text_content('#lia-dialog')
  await page.click('#lia-launch')
  await page.wait_for_selector('#lia-dialog[open]')
  assert not await page.is_visible('#lia-manage')
  assert not await page.is_visible('[data-lia-example*=caixa]')
  await page.click('[data-lia-example*=contas]')
  await page.wait_for_function("document.querySelector('#lia-result').textContent.includes('12,30')")
  await page.evaluate("()=>{window.grant=['chat'];window.rev='v2';window.ops=null}")
  await page.click('#lia-send')
  await page.wait_for_function("document.querySelector('#lia-result').textContent.includes('Sem permissão')")
  assert await page.evaluate('window.ops') is None
  await page.click('#lia-close')
  await page.click('#lia-launch')
  await page.wait_for_selector('#lia-dialog[open]')
  assert not await page.is_visible('.lia-quick')
  assert not await page.is_visible('[data-page=vision]')
  for q in ['Contas vencidas','Ponto','Quanto entrou no caixa?','Quem fez a limpeza?','Compras pendentes','Leia a foto desse boleto','Crie uma tarefa: exemplo']:
   await page.fill('#lia-input',q)
   await page.click('#lia-send')
   assert 'Sem permissão' in await page.inner_text('#lia-result'),q
   assert await page.evaluate('window.ops') is None
  await page.click('#lia-close')
  await page.evaluate("()=>{window.grant=[];window.rev=null}")
  await page.click('#lia-launch')
  await page.wait_for_function('window.alerted!==undefined')
  assert not await page.is_visible('#lia-dialog')
  print('SUIRI-PRIV: perfil sem admin, servidor, troca de usuário e sete pedidos bloqueados')
  assert not errors, errors
  await b.close()
asyncio.run(main())
