#!/usr/bin/env python3
"""Empacota o site com o APK somente quando os recursos web coincidem."""
import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZIP_STORED, BadZipFile, ZipFile


def empacotar(web, apk, saida):
    manifesto = json.loads((web / 'suiri-build.json').read_text(encoding='utf-8'))
    arquivos = manifesto['sha256']
    if not {'index.html', 'app-core.js', 'suiri-config.js'}.issubset(arquivos):
        raise ValueError('O manifesto da versão está incompleto.')
    esperados = {f'assets/public/{nome}' for nome in (*arquivos, 'suiri-build.json')}
    with ZipFile(apk) as android:
        entradas_web = [nome for nome in android.namelist()
                        if nome.startswith('assets/public/') and not nome.endswith('/')]
        if (not {'AndroidManifest.xml', 'classes.dex'}.issubset(android.namelist())
                or android.testzip() is not None):
            raise ValueError('Use um APK compilado e íntegro.')
        if set(entradas_web) != esperados or len(entradas_web) != len(esperados):
            raise ValueError('Os arquivos web do APK não correspondem ao manifesto.')
        for nome, hash_esperado in arquivos.items():
            caminho = web / nome
            if not caminho.resolve().is_relative_to(web) or not caminho.is_file():
                raise ValueError(f'Recurso web inválido: {nome}')
            site = caminho.read_bytes()
            if hashlib.sha256(site).hexdigest() != hash_esperado or android.read(f'assets/public/{nome}') != site:
                raise ValueError(f'Conteúdo diferente entre site e APK: {nome}')
        if android.read('assets/public/suiri-build.json') != (web / 'suiri-build.json').read_bytes():
            raise ValueError('O APK tem um manifesto de outra versão.')

    saida.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(saida, 'w', ZIP_DEFLATED) as pacote:
        for nome in sorted((*arquivos, 'suiri-build.json')):
            pacote.write(web / nome, nome)
        pacote.write(apk, 'downloads/Suiri-Empresa.apk', compress_type=ZIP_STORED)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('web', type=Path)
    parser.add_argument('apk', type=Path)
    parser.add_argument('saida', type=Path)
    args = parser.parse_args()
    try:
        empacotar(args.web.resolve(), args.apk, args.saida)
    except (OSError, BadZipFile, ValueError, KeyError) as erro:
        parser.error(str(erro))


if __name__ == '__main__':
    main()
