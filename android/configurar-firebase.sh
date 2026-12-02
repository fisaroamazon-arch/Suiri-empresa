#!/usr/bin/env bash
set -euo pipefail

arquivo=${1:-"$HOME/storage/downloads/google-services.json"}
repositorio=fisaroamazon-arch/Suiri-empresa

if [[ ! -f "$arquivo" ]]; then
    printf '%s\n' 'Arquivo google-services.json não encontrado. Informe o caminho do arquivo baixado.' >&2
    exit 1
fi

if ! command -v python3 >/dev/null || ! command -v gh >/dev/null; then
    printf '%s\n' 'No Termux, instale os comandos com pkg install python gh.' >&2
    exit 1
fi

if ! gh auth status --hostname github.com >/dev/null 2>&1; then
    printf '%s\n' 'Entre no GitHub com gh auth login e execute o comando novamente.' >&2
    exit 1
fi

python3 - "$arquivo" "$repositorio" <<'PY'
import json
import subprocess
import sys
from pathlib import Path

arquivo, repositorio = sys.argv[1:]
try:
    dados = json.loads(Path(arquivo).read_text(encoding='utf-8'))
    if 'private_key' in dados or dados.get('type') == 'service_account':
        raise ValueError
    info = dados['project_info']
    cliente, = [c for c in dados['client']
        if c['client_info']['android_client_info']['package_name'] == 'br.com.suiri.empresa']
    valores = {
        'SUIRI_FIREBASE_PROJECT_ID': info['project_id'],
        'SUIRI_FIREBASE_SENDER_ID': str(info['project_number']),
        'SUIRI_FIREBASE_APP_ID': cliente['client_info']['mobilesdk_app_id'],
        'SUIRI_FIREBASE_API_KEY': cliente['api_key'][0]['current_key'],
    }
    if any(not isinstance(valor, str) or not valor.strip() for valor in valores.values()):
        raise ValueError
except (OSError, TypeError, ValueError, KeyError, IndexError):
    sys.exit('Use o google-services.json do aplicativo Android br.com.suiri.empresa.')

for nome, valor in valores.items():
    subprocess.run(['gh', 'variable', 'set', nome, '--repo', repositorio],
        input=valor, text=True, check=True)

print('Configuração Android adicionada ao GitHub Actions.')
PY
