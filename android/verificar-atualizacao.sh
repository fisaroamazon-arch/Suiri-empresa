#!/usr/bin/env bash
set -euo pipefail

anterior=${1:?Informe o APK atualmente publicado}
candidato=${2:?Informe o APK da nova versão}
sdk=${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}
tools="$sdk/build-tools/35.0.0"

identificar() {
  "$tools/aapt2" dump badging "$1" | awk -F"'" '/^package: name=/{print $2, $4}'
}

certificados() {
  "$tools/apksigner" verify --print-certs "$1" |
    awk '/^Signer #[0-9]+ certificate SHA-256 digest:/ {print $NF}' | sort
}

dados_antigo=$(identificar "$anterior")
dados_novo=$(identificar "$candidato")
read -r pacote_antigo versao_antiga <<< "$dados_antigo"
read -r pacote_novo versao_nova <<< "$dados_novo"
if [[ -z "$pacote_antigo" || "$pacote_antigo" != "$pacote_novo" ]]; then
  printf '%s\n' 'O identificador do novo APK difere do APK publicado.' >&2
  exit 1
fi
if [[ ! "$versao_antiga" =~ ^[0-9]+$ || ! "$versao_nova" =~ ^[0-9]+$ || "$versao_nova" -le "$versao_antiga" ]]; then
  printf '%s\n' 'O código da nova versão precisa ser maior que o do APK publicado.' >&2
  exit 1
fi

certs_antigos=$(certificados "$anterior")
certs_novos=$(certificados "$candidato")
if [[ -z "$certs_antigos" || "$certs_antigos" != "$certs_novos" ]]; then
  printf '%s\n' 'O certificado de assinatura difere do APK publicado.' >&2
  exit 1
fi
printf '%s\n' 'O pacote, a versão e a assinatura permitem a atualização do APK.'
