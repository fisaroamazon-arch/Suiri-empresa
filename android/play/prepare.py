"""Stage the Google Play build without changing the website or the direct APK."""
from pathlib import Path
import hashlib, json, os, re, shutil, subprocess, sys
from xml.etree import ElementTree as ET

root=Path(sys.argv[1]).resolve()
root.mkdir(exist_ok=False)
play=Path('android/play')
assets=root/'assets'
public=assets/'public'
demo=assets/'demo'
def execute(*args):
    subprocess.run(args,check=True)

def edit(path,old,new):
    code=path.read_text()
    if code.count(old)!=1: raise ValueError((path,old[:60]))
    path.write_text(code.replace(old,new))

def cut(path,a,b,new=''):
    code=path.read_text()
    start=code.index(a)
    path.write_text(code[:start]+new+code[code.index(b,start):])

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

execute('python3','android/preparar-assets.py','.',public,'--ambiente','producao','--revisao','play-4.4.62')
shutil.copytree('android/res',root/'res')
shutil.copytree('android/src',root/'src')
shutil.copytree('android/push',root/'push')
icon=play/'icone.png'
assert sha(icon)=='3e839a0ec2e843bbbd0070de1283e4f3a2650fe459ce33dfdcc2de98562cbd82'
shutil.copy(icon,public/'icon-512x512.png')
execute('convert',icon,'-resize','192x192',public/'icon-192x192.png')
for density,dp in [('mdpi',48),('hdpi',72),('xhdpi',96),('xxhdpi',144),('xxxhdpi',192)]:
    target=root/'res'/('mipmap-'+density+'-v4')
    for name,side,size in [('ic_launcher',dp,int(dp*.96)),('ic_launcher_round',dp,int(dp*.95)),('ic_launcher_foreground',dp*9//4,dp*3//2)]:
        execute('convert',icon,'-resize',f'{size}x{size}','-gravity','center','-background','none','-extent',f'{side}x{side}','-strip',target/(name+'.png'))
gradle=root/'push/build.gradle'
for a,b in [('8.8.2','8.11.1'),('compileSdk 35','compileSdk 36'),('targetSdk 35','targetSdk 36')]:edit(gradle,a,b)
# Stage base and feature as sibling modules for Play Feature Delivery.
baseModule=root/'push/app'
baseModule.mkdir()
(baseModule/'build.gradle').write_text(gradle.read_text().replace(" version '8.11.1'",'')
    .replace("compileSdk 36","compileSdk 36\n    dynamicFeatures = [':motor']")
    .replace("['../src', 'src']", "['../../src', '../src']")
    .replace("['../res']", "['../../res']")
    .replace("srcFile 'AndroidManifest.xml'", "srcFile '../AndroidManifest.xml'"))
gradle.write_text("plugins { id 'com.android.application' version '8.11.1' apply false\n id 'com.android.dynamic-feature' version '8.11.1' apply false }\n")
with (root/'push/settings.gradle').open('a') as settings:
    settings.write("\ninclude ':app', ':motor'\n")
ns='http://schemas.android.com/apk/res/android'
ET.register_namespace('android',ns)
name='{'+ns+'}name'
manifest=ET.parse('android/AndroidManifest.xml')
m=manifest.getroot()
assert m.attrib.pop('package')=='br.com.suiri.empresa'
app=m.find('application')
app.set(name,'com.google.android.play.core.splitcompat.SplitCompatApplication')
(root/'res/values').mkdir(parents=True,exist_ok=True)
(root/'res/values/motor.xml').write_text('<resources><string name="motor_title">Motor opcional da Suíri IA</string></resources>')

app.set('{'+ns+'}label','Suíri Empresa')
for child in list(m):
    if child.get(name)=='android.permission.REQUEST_INSTALL_PACKAGES':m.remove(child)
for child in list(app):
    if child.get(name,'').endswith('AtualizacaoProvider'):app.remove(child)
ET.SubElement(app,'activity',{name:'br.com.suiri.empresa.DemoActivity','{'+ns+'}exported':'false'})
manifest.write(root/'AndroidManifest.xml',encoding='utf-8')
src=root/'src/br/com/suiri/empresa'
for f in ('AtualizacaoProvider.java','AtualizacaoSuiri.java'):(src/f).unlink()
shutil.copy(play/'DemoActivity.java',src)
main=src/'MainActivity.java'
edit(main,'    private boolean atualizandoApp;','')
cut(main,'    private void resultadoAtualizacao','    private void registerPush')
cut(main,'        @JavascriptInterface public boolean possuiAtualizacaoOficial','        @JavascriptInterface public void palette','''        @JavascriptInterface public void abrirDemonstracao() { abrirPerfilDemo(false); }
        @JavascriptInterface public void abrirPerfilDemo(boolean equipe) {
            runOnUiThread(() -> {
                if (!isFinishing() && web.getUrl() != null && isLocal(Uri.parse(web.getUrl())))
                    startActivity(new Intent(MainActivity.this, DemoActivity.class).putExtra("equipe",equipe));
            });
        }

''')
edit(main,'        web.loadUrl(ORIGIN + "/index.html");','''        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::onBackPressed);
        }
        web.loadUrl(ORIGIN + "/index.html");''')
bridge=public/'android/android-web.js'
cut(bridge,"        document.addEventListener('DOMContentLoaded', async () => {\n            if (!nativo.iniciarPermissoes", "        window.addEventListener('suiri-android-permissoes', () => { if (dialogo.open)")
cut(bridge,'    if (nativo.possuiAtualizacaoOficial',"    window.addEventListener('suiri-android-notificacoes'",'''    document.addEventListener('DOMContentLoaded', () => {
        const conta = document.querySelector('#suiri-config-conta .suiri-config-corpo');
        if (conta) {
            const links = document.getElementById('play-links').cloneNode(true);
            links.removeAttribute('id');
            conta.append(links);
        }
    });

''')
edit(public/'suiri-config.js','"downloadApk": true','"downloadApk": false')
qa_url=os.environ.get('SUIRI_REVISAO_URL','').strip().rstrip('/')
testadores=os.environ.get('SUIRI_TESTADORES_ONLINE','').strip()=='1'
if testadores and not qa_url: raise ValueError('Configure o projeto de testes antes de habilitar os testadores.')
qa_key=os.environ.get('SUIRI_REVISAO_PUBLICAVEL','').strip()
if qa_url or qa_key:
    config_path=public/'suiri-config.js'
    base=config_path.read_text()
    if not re.fullmatch(r'https://[a-z0-9]{20}\.supabase\.co',qa_url) or qa_url in base:
        raise ValueError('Use uma URL de revisão isolada da produção.')
    if not re.fullmatch(r'sb_publishable_[a-zA-Z0-9_-]+',qa_key):
        raise ValueError('A revisão aceita somente a chave publicável.')
    edit(config_path,'"downloadApk": false','"downloadApk": false, "revisao": '+json.dumps({'url':qa_url,'chave':qa_key,'testadores':testadores}))
cut(public/'app-empresa.js',"${window.suiriConfig?.downloadApk &&",'<div class="suiri-ajuste"><div><strong>Modo de cor')
idx=public/'index.html'
edit(idx,'<form id="form-login">','''<div id="play-demo" style="text-align:center;margin:12px 0 18px">
                <button type="button" class="btn-secundario" style="width:100%" onclick="window.SuiriAndroidNative.abrirDemonstracao()">Explorar demonstração</button>
                <small>Empresa fictícia, sem cadastro. Use Gestão ou Equipe. Os dados são descartados ao sair.</small>
            </div>
            <form id="form-login">''')
edit(idx,'<div id="vinculo-pendente" class="oculto">','''<div id="play-links" style="display:flex;flex-wrap:wrap;justify-content:center;gap:16px;margin:14px auto">
                <a style="color:inherit;padding:8px 0" href="https://suiri.com.br/privacidade/empresa/">Privacidade</a>
                <a style="color:inherit;padding:8px 0" href="https://suiri.com.br/excluir-conta/empresa/">Excluir conta</a></div>
            <div id="vinculo-pendente" class="oculto">''')
data=json.loads((public/'suiri-build.json').read_text())
data['sha256']={k:sha(public/k) for k in data['sha256']}
(public/'suiri-build.json').write_text(json.dumps(data,indent=2))
shutil.copytree(public,demo)
for f in ['suiri-build.json','sw.js','vincular-familia.js','vincular-familia.html','vendor/supabase.js']:(demo/f).unlink()
(demo/'suiri-config.js').write_text('window.suiriConfig=Object.freeze({ambiente:"demo",versaoApp:"4.4.62",supabaseUrl:"https://demo.invalid",supabaseKey:"demo",downloadApk:false});')
idx=demo/'index.html'
edit(idx,'vendor/supabase.js','demo.js')
edit(idx,'if (!window.SuiriAndroidNative && \'serviceWorker\' in navigator','if (false && \'serviceWorker\' in navigator')
edit(idx,'Abrindo o Suíri Empresa…','Preparando o Café Lagoa…')
edit(idx,'</head>','''<style>#tela-login .card-login>*:not(#msg-erro),#tela-login #play-demo{display:none!important}</style></head>''')
cut(idx,'<div id="play-demo"','<form id="form-login">')
pg=Path('validacao/node_modules/@electric-sql/pglite')
(demo/'pg').mkdir()
for pattern in ('index.js','chunk-*.js','*.wasm','pglite.data','initdb.js'):
    for f in (pg/'dist').glob(pattern):shutil.copy(f,demo/'pg')
shutil.copy(pg/'LICENSE',demo/'pg/LICENSE.txt')
def fragment(path,a,b=None):
    code=Path('validacao/'+path).read_text()
    return code[code.index(a):code.index(b) if b else None]
adapter=fragment('dom-backend.mjs','const escId=').replace('export async','async')+fragment('supabase-mock.js','class Query','window.supabase=')
(demo/'demo.js').write_text((play/'demo.js').read_text().replace('// ADAPTER',adapter))
execute('node',play/'seed.mjs',demo)
