#!/usr/bin/env python3
"""Gera a pasta web usada pelo navegador e pelo APK."""
import argparse
import hashlib
import json
import os
import re
from pathlib import Path
from shutil import copy2
from urllib.parse import urlsplit


CONFIG_PREFIX = 'window.suiriConfig = Object.freeze('
CONFIG_SUFFIX = ');'
RECURSOS_RE = re.compile(r'(?P<atributo>(?:href|src)=")(?P<arquivo>[a-zA-Z0-9_./-]+\.(?:js|css))(?:\?[^"]*)?"')


def ler_configuracao(projeto):
    js = (projeto / 'suiri-config.js').read_text(encoding='utf-8').strip()
    if not js.startswith(CONFIG_PREFIX) or not js.endswith(CONFIG_SUFFIX):
        raise ValueError('Formato inválido em suiri-config.js.')
    return json.loads(js[len(CONFIG_PREFIX):-len(CONFIG_SUFFIX)])


def configurar(projeto, ambiente):
    producao = ler_configuracao(projeto)
    site_auth = producao['siteAuth']
    if ambiente == 'producao':
        url, chave = producao['supabaseUrl'], producao['supabaseKey']
    elif ambiente == 'verificacao':
        url, chave, site_auth = None, None, None
    else:
        url = os.environ.get('SUIRI_HOMOLOGACAO_URL', '').strip().rstrip('/')
        chave = os.environ.get('SUIRI_HOMOLOGACAO_CHAVE_PUBLICAVEL', '').strip()
        site_auth = os.environ.get('SUIRI_HOMOLOGACAO_SITE_URL', '').strip()
        if not re.fullmatch(r'https://[a-z0-9]{20}\.supabase\.co', url):
            raise ValueError('Informe a URL HTTPS de um projeto Supabase de homologação.')
        if urlsplit(url).hostname == urlsplit(producao['supabaseUrl']).hostname:
            raise ValueError('Homologação exige um projeto Supabase separado.')
        site = urlsplit(site_auth)
        if (site.scheme != 'https' or not site.hostname or site.username is not None
                or site.query or site.fragment or site.hostname == urlsplit(producao['siteAuth']).hostname):
            raise ValueError('Informe a URL HTTPS do site de homologação, em um host separado.')
    if chave is not None and not re.fullmatch(r'sb_publishable_[a-zA-Z0-9_-]+', chave):
        raise ValueError('O aplicativo precisa de uma chave publicável do Supabase.')
    return {'ambiente': ambiente, 'supabaseUrl': url, 'supabaseKey': chave,
            'siteAuth': site_auth, 'downloadApk': True,
            'cadastroGlobal': producao.get('cadastroGlobal',False) if ambiente=='producao' else os.getenv('SUIRI_CADASTRO_GLOBAL')=='1',
            'quiosqueServidor': producao.get('quiosqueServidor',False) if ambiente=='producao' else os.getenv('SUIRI_QUIOSQUE_SERVIDOR')=='1',
            'googleWebClientId': producao.get('googleWebClientId','') if ambiente=='producao' else os.getenv('SUIRI_GOOGLE_WEB_CLIENT_ID','')}


def preparar(projeto, destino, ambiente, revisao):
    if destino == projeto:
        raise ValueError('O destino deve ser uma pasta de saída diferente do projeto.')
    if destino.exists() and any(destino.iterdir()):
        raise ValueError('Use uma pasta de saída vazia.')
    if not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9.-]{0,49}', revisao):
        raise ValueError('Informe uma revisão curta, como o identificador do commit.')
    config = configurar(projeto, ambiente)
    versao_app = os.environ.get('SUIRI_VERSION_NAME')
    if versao_app:
        if not re.fullmatch(r'\d+\.\d+\.\d+', versao_app):
            raise ValueError('Use uma versão no formato 4.4.3.')
        config['versaoApp'] = versao_app
    arquivos = set(['index.html', 'manifest.json', 'sw.js', 'marca-suiri.png',
                    'vincular-familia.html', 'vincular-familia.js',
                    'icon-192x192.png', 'icon-512x512.png',
                    'android/android-web.js', 'android/android-web.css'])
    index = (projeto / 'index.html').read_text(encoding='utf-8')
    arquivos.update(m['arquivo'] for m in RECURSOS_RE.finditer(index) if m['arquivo'] != 'suiri-config.js')
    for pasta in ('vendor', 'fonts', 'wellknown', 'tema'):
        arquivos.update(p.relative_to(projeto).as_posix() for p in (projeto / pasta).rglob('*') if p.is_file())
    entradas = {nome: hashlib.sha256((projeto / nome).read_bytes()).hexdigest() for nome in sorted(arquivos)}
    identidade = json.dumps({'arquivos': entradas, 'config': config}, sort_keys=True)
    versao = revisao + '-' + hashlib.sha256(identidade.encode()).hexdigest()[:12]

    destino.mkdir(parents=True, exist_ok=True)
    for nome in entradas:
        alvo = destino / nome
        alvo.parent.mkdir(parents=True, exist_ok=True)
        copy2(projeto / nome, alvo)

    config['versao'] = versao
    (destino / 'suiri-config.js').write_text(
        CONFIG_PREFIX + json.dumps(config, ensure_ascii=False, indent=4) + CONFIG_SUFFIX + '\n',
        encoding='utf-8')
    index = RECURSOS_RE.sub(
        lambda m: f'{m["atributo"]}{m["arquivo"]}?v={versao}"', index)
    (destino / 'index.html').write_text(index, encoding='utf-8')
    manifesto = {
        'versao': versao,
        'ambiente': ambiente,
        'sha256': {nome: hashlib.sha256((destino / nome).read_bytes()).hexdigest()
                   for nome in sorted(arquivos | {'suiri-config.js'})},
    }
    (destino / 'suiri-build.json').write_text(json.dumps(manifesto, indent=2) + '\n', encoding='utf-8')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('projeto', type=Path)
    parser.add_argument('destino', type=Path)
    parser.add_argument('--ambiente', choices=('producao', 'homologacao', 'verificacao'), required=True)
    parser.add_argument('--revisao', required=True)
    args = parser.parse_args()
    try:
        preparar(args.projeto.resolve(), args.destino.resolve(), args.ambiente, args.revisao)
    except (OSError, ValueError, KeyError) as erro:
        parser.error(str(erro))


if __name__ == '__main__':
    main()
