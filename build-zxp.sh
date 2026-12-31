#!/bin/bash
# Gera dist/VE_HUB-<versão>.zxp assinado.
#
# Requer:
#   ZXPSIGN   caminho do ZXPSignCmd (https://github.com/Adobe-CEP/CEP-Resources/tree/master/ZXPSignCMD)
#   VB_CERT   certificado .p12   (padrão: ../VE_BINDS-signing/vinyedits.p12)
#   VB_PASS   senha do .p12      (padrão: lida de ../VE_BINDS-signing/password.txt)
#
# Se o certificado não existir, cria um autoassinado (guarde-o: as próximas versões
# devem ser assinadas com o MESMO certificado).
set -euo pipefail
cd "$(dirname "$0")"

: "${ZXPSIGN:?Defina ZXPSIGN com o caminho do ZXPSignCmd}"
SIGN_DIR="$(cd .. && pwd)/VE_BINDS-signing"
VB_CERT="${VB_CERT:-$SIGN_DIR/vinyedits.p12}"

if [ ! -f "$VB_CERT" ]; then
  mkdir -p "$(dirname "$VB_CERT")"
  VB_PASS="${VB_PASS:-$(openssl rand -hex 16)}"
  printf '%s' "$VB_PASS" > "$SIGN_DIR/password.txt"
  chmod 600 "$SIGN_DIR/password.txt"
  "$ZXPSIGN" -selfSignedCert BR SP "Viny Edits" "Viny Edits" "$VB_PASS" "$VB_CERT" -validityDays 7300
  echo "Certificado criado em $VB_CERT"
fi
VB_PASS="${VB_PASS:-$(cat "$SIGN_DIR/password.txt")}"

VERSION=$(sed -n 's/.*ExtensionBundleVersion="\([^"]*\)".*/\1/p' CSXS/manifest.xml)
OUT="dist/VE_HUB-$VERSION.zxp"
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT

# só o que o Premiere precisa
cp -R CSXS client host bin helper mogrt README.md "$STAGE/"
find "$STAGE" -name '.DS_Store' -delete
rm -rf "$STAGE"/helper/layout "$STAGE"/helper/test-*.mjs      # testes e fotos do guia ficam só no repositório

mkdir -p dist
rm -f "$OUT"
# Sem -tsa: o ZXPSignCmd 4.1.x usa um OpenSSL antigo que não valida os carimbos de tempo atuais
# (KnownIssue2024 no repositório da Adobe). A assinatura vale enquanto o certificado for válido (20 anos).
"$ZXPSIGN" -sign "$STAGE" "$OUT" "$VB_CERT" "$VB_PASS"
"$ZXPSIGN" -verify "$OUT"
echo "OK: $OUT"
