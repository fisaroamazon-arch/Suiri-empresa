#!/usr/bin/env bash
set -euo pipefail

android=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
web=$(cd "${1:?Informe a pasta web gerada}" && pwd)
output=${2:?Informe o caminho do APK de teste}
manifesto="$web/suiri-build.json"
if [[ ! -f "$manifesto" ]]; then
  printf '%s\n' 'Gere a pasta web usando android/preparar-assets.py.' >&2
  exit 1
fi
ambiente=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["ambiente"])' "$manifesto")
canal=${SUIRI_ANDROID_CHANNEL:-legado}
rotulo_manifesto='Suíri Empresa — Teste'
rotulo="$rotulo_manifesto"
case "$ambiente:$canal" in
  producao:legado) pacote=br.com.suiri.empresateste ;;
  producao:previa)
    pacote=br.com.suiri.empresaprevia
    rotulo='Suíri Empresa — Prévia'
    ;;
  producao:oficial)
    pacote=br.com.suiri.empresa
    rotulo='Suíri Empresa'
    ;;
  homologacao:legado|verificacao:legado) pacote=br.com.suiri.empresahomologacao ;;
  *) printf '%s\n' 'Ambiente ou canal Android inválido.' >&2; exit 1 ;;
esac
versao_nome=${SUIRI_VERSION_NAME:-4.4.3}
if [[ "$ambiente" != producao ]]; then
  versao_nome="$versao_nome-$ambiente"
elif [[ "$canal" == previa ]]; then
  versao_nome="$versao_nome-previa"
fi
sdk=${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}
if [[ ! -d "$sdk" ]]; then
  printf '%s\n' 'Configure ANDROID_SDK_ROOT com platform Android 35 e build-tools 35.0.0.' >&2
  exit 1
fi
tools="$sdk/build-tools/35.0.0"
platform="$sdk/platforms/android-35/android.jar"
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
mkdir -p "$temp/assets/public" "$temp/res" "$temp/java" "$temp/classes" "$temp/dex"

cp -r "$web/." "$temp/assets/public/"
cp -r "$android/res/." "$temp/res/"
sed -e "s/android:label=\"$rotulo_manifesto\"/android:label=\"$rotulo\"/" \
    -e "s/android:authorities=\"br\.com\.suiri\.empresa\.alertas\"/android:authorities=\"$pacote.alertas\"/" \
    -e "s/android:authorities=\"br\.com\.suiri\.empresa\.atualizacao\"/android:authorities=\"$pacote.atualizacao\"/" \
  "$android/AndroidManifest.xml" > "$temp/AndroidManifest.xml"

if [[ "${SUIRI_ANDROID_PUSH:-0}" == 1 ]]; then
  if [[ "$ambiente" == producao ]]; then
    : "${SUIRI_FIREBASE_APP_ID:?Informe o app Android registrado no Firebase}"
    : "${SUIRI_FIREBASE_API_KEY:?Informe a chave pública do Firebase}"
    : "${SUIRI_FIREBASE_PROJECT_ID:?Informe o projeto Firebase}"
    : "${SUIRI_FIREBASE_SENDER_ID:?Informe o remetente Firebase}"
  fi

  sed -i 's/^[[:space:]]*package="br[.]com[.]suiri[.]empresa">/>/' "$temp/AndroidManifest.xml"
  cp -r "$android/push" "$temp/push"
  ln -s "$android/src" "$temp/src"
  export SUIRI_APK_PACKAGE="$pacote" SUIRI_APK_MANIFEST="$temp/AndroidManifest.xml"
  export SUIRI_APK_ASSETS="$temp/assets" SUIRI_APK_VERSION_NAME="$versao_nome"
  export SUIRI_APK_VERSION_CODE="${SUIRI_VERSION_CODE:-44300}"
  ANDROID_HOME="$sdk" ANDROID_SDK_ROOT="$sdk" gradle -p "$temp/push" --no-daemon --console=plain assembleRelease
  cp "$temp/push/build/outputs/apk/release/"*-unsigned.apk "$temp/unsigned.apk"
else
"$tools/aapt2" compile --dir "$temp/res" -o "$temp/res.zip"
"$tools/aapt2" link -I "$platform" --manifest "$temp/AndroidManifest.xml" \
  --min-sdk-version 24 --target-sdk-version 35 \
  --version-code "${SUIRI_VERSION_CODE:-44300}" --version-name "$versao_nome" \
  --rename-manifest-package "$pacote" --java "$temp/java" \
  -A "$temp/assets" -0 wav -o "$temp/unsigned.apk" "$temp/res.zip"

mapfile -t sources < <(find "$android/src" "$temp/java" -name "*.java" -print)
java -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -classpath "$platform" \
    -encoding UTF-8 -d "$temp/classes" "${sources[@]}"
mapfile -t classes < <(find "$temp/classes" -name "*.class" -print)
"$tools/d8" --lib "$platform" --min-api 24 --release --output "$temp/dex" "${classes[@]}"
python3 - "$temp/unsigned.apk" "$temp/dex/classes.dex" <<'PY'
import sys
from zipfile import ZipFile, ZIP_DEFLATED
with ZipFile(sys.argv[1], "a", compression=ZIP_DEFLATED) as apk:
    apk.write(sys.argv[2], "classes.dex")
PY
fi

"$tools/zipalign" -f 4 "$temp/unsigned.apk" "$temp/aligned.apk"

keystore=${SUIRI_TEST_KEYSTORE:?Informe o caminho do arquivo de assinatura em SUIRI_TEST_KEYSTORE}
alias_chave=${SUIRI_SIGNING_ALIAS:-suiri-teste}
if [[ "$ambiente" == producao ]]; then
  if [[ ! -f "$keystore" ]]; then
    printf '%s\n' 'O APK de produção exige o arquivo de assinatura existente.' >&2
    exit 1
  fi
  : "${SUIRI_KEYSTORE_PASSWORD:?Configure a senha da assinatura do APK de produção}"
else
  SUIRI_KEYSTORE_PASSWORD=${SUIRI_KEYSTORE_PASSWORD:-android}
fi
SUIRI_KEY_PASSWORD=${SUIRI_KEY_PASSWORD:-$SUIRI_KEYSTORE_PASSWORD}
export SUIRI_KEYSTORE_PASSWORD SUIRI_KEY_PASSWORD

if [[ ! -f "$keystore" ]]; then
  keytool -genkeypair -keystore "$keystore" -storepass:env SUIRI_KEYSTORE_PASSWORD \
    -keypass:env SUIRI_KEY_PASSWORD -alias "$alias_chave" -keyalg RSA -keysize 2048 \
    -validity 3650 -dname 'CN=Suíri Empresa Teste'
fi
"$tools/apksigner" sign --ks "$keystore" --ks-key-alias "$alias_chave" \
  --ks-pass env:SUIRI_KEYSTORE_PASSWORD --key-pass env:SUIRI_KEY_PASSWORD \
  --out "$temp/signed.apk" "$temp/aligned.apk"
"$tools/apksigner" verify --verbose "$temp/signed.apk"
if [[ "$ambiente:$canal" == producao:legado ]]; then
  bash "$android/verificar-atualizacao.sh" "$android/../downloads/Suiri-Empresa.apk" "$temp/signed.apk"
elif [[ "$ambiente:$canal" == producao:oficial && -n ${SUIRI_PREVIOUS_APK:-} ]]; then
  bash "$android/verificar-atualizacao.sh" "$SUIRI_PREVIOUS_APK" "$temp/signed.apk"
fi
mkdir -p "$(dirname "$output")"
mv "$temp/signed.apk" "$output"
