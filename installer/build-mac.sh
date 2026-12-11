#!/bin/bash
# Arma Plugin Uninstaller para Mac y lo empaqueta en un .dmg.
#   bash installer/build-mac.sh arm64   → Apple Silicon (M1, M2, M3, M4…)
#   bash installer/build-mac.sh x64     → Intel
# Lo usa GitHub Actions; también funciona en una Mac con Node.js instalado.
set -euo pipefail
cd "$(dirname "$0")/.."

ARCH="${1:-arm64}"
case "$ARCH" in
  arm64) NAME="apple-silicon"; APPDIR="dist/mac-arm64" ;;
  x64)   NAME="intel";         APPDIR="dist/mac" ;;
  *) echo "Arquitectura desconocida: $ARCH" >&2; exit 1 ;;
esac
VERSION=$(node -p "require('./package.json').version")
APP="$APPDIR/Plugin Uninstaller.app"

export CSC_IDENTITY_AUTO_DISCOVERY=false
npx electron-builder --mac dir "--$ARCH" --publish never

# Firma local (ad-hoc): sin esto, macOS dice que la app "está dañada".
codesign --force --deep --sign - "$APP"
codesign --verify --deep --strict "$APP"

# Prueba: la app armada arranca y escanea
"$APP/Contents/MacOS/Plugin Uninstaller" --selftest="$PWD/selftest.json"
cat selftest.json; echo

# .dmg con acceso directo a Aplicaciones
STAGE=$(mktemp -d)
cp -R "$APP" "$STAGE/"
ln -s /Applications "$STAGE/Applications"
DMG="dist/Plugin-Uninstaller-$VERSION-mac-$NAME.dmg"
hdiutil create -volname "Plugin Uninstaller" -srcfolder "$STAGE" -ov -format UDZO "$DMG"
hdiutil verify "$DMG"
echo "Listo: $DMG"
