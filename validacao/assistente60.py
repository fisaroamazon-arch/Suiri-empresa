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
  await page.evaluate('''()=>{window.cliente={auth:{getUser:async()=>({data:{user:{id:'u'}}})},from(table){if(table!=='contas_pagar')throw Error('err');const ops=[];return {select(){return this},eq(k,v){ops.push([k,v]);return this},lt(k,v){ops.push([k,v]);return this},order(){return this},range(){window.ops=ops;return {data:[{fornecedor_descricao:'Teste',valor:'12.30',data_vencimento:'2026-01-10'}]}}}}}}''')
  await page.click('[data-lia-example*=contas]')
  assert '12,30' in await page.inner_text('#lia-result')
  ops=await page.evaluate('window.ops')
  assert ['empresa_id','e'] in ops and ['status','pendente'] in ops and any(k=='data_vencimento' for k,v in ops)
  await page.evaluate('()=>{window.podeSuiri=()=>false;window.ops=null}')
  await page.click('#lia-send')
  assert 'Sem permissão' in await page.inner_text('#lia-result')
  assert await page.evaluate('window.ops') is None
  await page.click('#lia-new-chat')
  await page.evaluate("document.documentElement.dataset.tema='escuro'")
  await page.wait_for_timeout(500)
  await page.screenshot(path='dark60.png')
  for w in [320,360,390,768]:
   await page.set_viewport_size({'width':w,'height':740})
   for name in ['chat','vision','models']:
    await page.click('[data-page='+name+']')
    print(w,name,await page.evaluate("document.querySelector('.lia-body').scrollWidth-document.querySelector('.lia-body').clientWidth"))
  assert not errors, errors
  await b.close()
asyncio.run(main())
