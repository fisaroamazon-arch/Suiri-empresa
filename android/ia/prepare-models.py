#!/usr/bin/env python3
"""Build-time-only acquisition of the official model release and immutable catalog.
The only large package bundled is Essential (fast-follow). Others are GGUF data.
"""
import hashlib,json,re,sys,urllib.request
from pathlib import Path
base=Path(sys.argv[1]); source=Path(sys.argv[2])
spec=[
 ('essential','Essencial','LFM2.5-350M-GGUF','657e078c94084481950a2d555a941481f715536b',[('LFM2.5-350M-QAD-Q4_0.gguf','3d10b6ab8fc91a919534b9558e266255aca0bbc7f6d015963599aa9e74e05b1d')],3.4,0.85),
 ('plus','Plus','LFM2.5-1.2B-Instruct-GGUF','93f58a02c7dcdc5acfb8c8ab849cdcd6936187fd',[('LFM2.5-1.2B-Instruct-Q4_0.gguf','2ea801949d760cdf1a2cc04a54262c22c3c0c54f0769d57760c9adeb0e59233f')],5.0,1.9),
 ('advanced','Avançado','LFM3-1.7B-GGUF','main',[('LFM3-1.7B-Q4_K_M.gguf','3793e1e6e2266919d6e015287221b41100175a98eddaba92e111aed3b05c93c4')],7.0,2.7),
 ('vision','Vision','LFM3-VL-2B-GGUF','main',[('LFM3-VL-2B-Q4_K_M.gguf',None),('mmproj-LFM3-VL-2B-F16.gguf','1d8e6e58eefc093e09d6332f081516e1ddbd5b35cfca7f35463fb270db230b1e')],10.0,3.8)
]
def get(url):
    return urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'Suiri-Android-build/4.4.58'}),timeout=120)
pack=base/'push/suiri_essencial'; asset=pack/'src/main/assets';asset.mkdir(parents=True)
(pack/'build.gradle').write_text("""plugins { id 'com.android.asset-pack' }
assetPack { packName = "suiri_essencial"; dynamicDelivery { deliveryType = "fast-follow" } }
""")
public=base/'assets/public';notice=public/'ia-licencas';notice.mkdir()
catalog=[]
for id,label,repo,rev,files,ram,available in spec:
    full='LiquidAI/'+repo
    with get(f'https://huggingface.co/api/models/{full}/revision/{rev}?blobs=true') as response: info=json.load(response)
    print('Preparing',id,repo,flush=True)
    assert 'license:lfm1.0' in info.get('tags',[]) or info.get('cardData',{}).get('license')=='lfm1.0', (id,'unexpected model license')
    sha=info['sha'];assert re.fullmatch('[0-9a-f]{40}',sha)
    if rev!='main':assert sha==rev
    siblings={x['rfilename']:x for x in info['siblings']}
    entries=[]
    for filename,expected in files:
        meta=siblings[filename]['lfs'];digest=meta['sha256'];size=meta['size']
        assert re.fullmatch('[0-9a-f]{64}',digest) and 10000000<size<1600000000
        if expected:assert expected==digest,(filename,digest)
        url=f'https://huggingface.co/{full}/resolve/{sha}/{filename}'
        entries.append(dict(name=filename,sha256=digest,size=size,url=url))
        if id=='essential':
            h=hashlib.sha256();count=0
            with get(url) as stream,(asset/filename).open('wb') as out:
                while chunk:=stream.read(1024*1024):
                    h.update(chunk);count+=len(chunk);assert count<=size;out.write(chunk)
            assert count==size and h.hexdigest()==digest
    # Historical GGUF revisions may predate the standalone license file. The
    # immutable model metadata must still explicitly identify LFM Open License v1.0.
    license_url=f'https://huggingface.co/{full}/resolve/{sha}/LICENSE' if 'LICENSE' in siblings else 'https://huggingface.co/LiquidAI/LFM2.5-350M-GGUF/resolve/main/LICENSE'
    with get(license_url) as response:license=response.read(100000)
    assert b'LFM Open License v1.0' in license and len(license)>500
    (notice/(id+'.txt')).write_bytes(license)
    catalog.append(dict(id=id,label=label,files=entries,bytes=sum(f['size'] for f in entries),ramMin=int(ram*1024**3),freeRamMin=int(available*1024**3),revision=sha))
# License for the native runtime, bundled in application assets.
(notice/'llama.cpp.txt').write_bytes((source/'LICENSE').read_bytes())
(public/'ia-modelos.json').write_text(json.dumps(catalog,ensure_ascii=False,indent=2))
gradle=base/'push/build.gradle'
s=gradle.read_text().replace("    compileSdk 36","    compileSdk 36\n    assetPacks = [':suiri_essencial']")
s=s.replace("            java.srcDirs", "            jniLibs.srcDirs = ['jniLibs']\n            java.srcDirs")
s=s.replace("dependencies {","dependencies {\n    implementation 'com.google.android.play:asset-delivery:2.3.0'")
gradle.write_text(s)
with (base/'push/settings.gradle').open('a') as f:f.write("\ninclude ':suiri_essencial'\n")
manifest=public/'suiri-build.json';data=json.loads(manifest.read_text())
for f in [public/'ia-modelos.json',*notice.iterdir()]:
    data['sha256'][f.relative_to(public).as_posix()]=hashlib.sha256(f.read_bytes()).hexdigest()
manifest.write_text(json.dumps(data,indent=2))
print(json.dumps([{'id':m['id'],'bytes':m['bytes'],'revision':m['revision']} for m in catalog]))
