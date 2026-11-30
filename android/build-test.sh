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
case "$ambiente" in
  producao) pacote=br.com.suiri.empresateste ;;
  homologacao|verificacao) pacote=br.com.suiri.empresahomologacao ;;
  *) printf '%s\n' 'Ambiente inválido no manifesto web.' >&2; exit 1 ;;
esac
versao_nome=${SUIRI_VERSION_NAME:-4.4.3}
if [[ "$ambiente" != producao ]]; then
  versao_nome="$versao_nome-$ambiente"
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

"$tools/aapt2" compile --dir "$temp/res" -o "$temp/res.zip"
"$tools/aapt2" link -I "$platform" --manifest "$android/AndroidManifest.xml" \
  --min-sdk-version 24 --target-sdk-version 35 \
  --version-code "${SUIRI_VERSION_CODE:-44300}" --version-name "$versao_nome" \
  --rename-manifest-package "$pacote" --java "$temp/java" \
  -A "$temp/assets" -o "$temp/unsigned.apk" "$temp/res.zip"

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
"$tools/zipalign" -f 4 "$temp/unsigned.apk" "$temp/aligned.apk"

keystore=${SUIRI_TEST_KEYSTORE:?Informe o caminho da chave de teste em SUIRI_TEST_KEYSTORE}
if [[ "$ambiente" == producao && ! -f "$keystore" ]]; then
  printf '%s\n' 'O APK de produção exige a chave de assinatura existente.' >&2
  exit 1
fi
if [[ ! -f "$keystore" ]]; then
  keytool -genkeypair -keystore "$keystore" -storepass android -keypass android \
    -alias suiri-teste -keyalg RSA -keysize 2048 -validity 3650 -dname 'CN=Suíri Empresa Teste'
fi
mkdir -p "$(dirname "$output")"
"$tools/apksigner" sign --ks "$keystore" --ks-key-alias suiri-teste --ks-pass pass:android \
    --key-pass pass:android --out "$output" "$temp/aligned.apk"
"$tools/apksigner" verify --verbose "$output"
