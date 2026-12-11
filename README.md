<p align="center">
  <img src="assets/icon.png" width="112" alt="">
</p>

<h1 align="center">Plugin Uninstaller</h1>

<p align="center">
  Encontrá cualquier plugin de audio instalado y desinstalalo con todos sus rastros, en un clic.<br>
  AU, VST2, VST3, CLAP y AAX. Todo va a la Papelera: si te arrepentís, lo recuperás.
</p>

<p align="center">
  <a href="https://github.com/gonzalezjonathanjesus/plugin-uninstaller-/releases/latest/download/Plugin-Uninstaller-Mac-Apple-Silicon.dmg"><b>Mac (M1/M2/M3/M4)</b></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/gonzalezjonathanjesus/plugin-uninstaller-/releases/latest/download/Plugin-Uninstaller-Mac-Intel.dmg"><b>Mac (Intel)</b></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/gonzalezjonathanjesus/plugin-uninstaller-/releases/latest/download/Plugin-Uninstaller-Windows.exe"><b>Windows (beta)</b></a>
  <br><br>
  <a href="https://github.com/gonzalezjonathanjesus/plugin-uninstaller-/releases/latest"><img alt="Última versión" src="https://img.shields.io/github/v/release/gonzalezjonathanjesus/plugin-uninstaller-?label=versi%C3%B3n&color=7c6cff"></a>
  <a href="https://github.com/gonzalezjonathanjesus/plugin-uninstaller-/actions/workflows/instaladores.yml"><img alt="Instaladores" src="https://github.com/gonzalezjonathanjesus/plugin-uninstaller-/actions/workflows/instaladores.yml/badge.svg"></a>
</p>

<p align="center">
  <img src="docs/captura-claro.png" width="820" alt="Plugin Uninstaller con el tema Liquid Glass: barra con búsqueda, filtros por formato y la lista de plugins con sus formatos, versión y tamaño">
</p>

## Qué hace

1. **Encuentra todos tus plugins.** Revisa las carpetas estándar de AU, VST2, VST3, CLAP y AAX, para todo el sistema y para tu usuario, incluidas las subcarpetas de cada fabricante.
2. **Una fila por plugin.** Si Serum está como AU + VST3 + VST2, aparece una sola vez con sus tres formatos, el fabricante, la versión y cuánto ocupa.
3. **Desinstala con los rastros.** Además de los archivos del plugin, encuentra lo que instaló el mismo paquete (presets, librerías, carpetas de soporte), sus preferencias y cachés, y lo que coincide por nombre. Te muestra todo antes, ordenado de lo más seguro a lo más dudoso.
4. **Nada se borra para siempre.** Todo va a la Papelera. Si borrás un Audio Unit, limpia la caché de macOS para que tu DAW deje de verlo.

## Instalar

### Mac

1. Bajá el `.dmg` de tu Mac: [**Apple Silicon**](https://github.com/gonzalezjonathanjesus/plugin-uninstaller-/releases/latest/download/Plugin-Uninstaller-Mac-Apple-Silicon.dmg)
   (M1 en adelante) o [**Intel**](https://github.com/gonzalezjonathanjesus/plugin-uninstaller-/releases/latest/download/Plugin-Uninstaller-Mac-Intel.dmg).
   ¿No sabés cuál? Menú  → *Acerca de esta Mac*: si dice "Chip Apple", es Apple Silicon.
2. Arrastrá Plugin Uninstaller a **Aplicaciones**.
3. La primera vez macOS la frena, porque la app no está firmada por un desarrollador pago de Apple. Abrila, tocá **Listo**, y en *Ajustes del Sistema → Privacidad y seguridad* tocá **Abrir igualmente**. Es solo la primera vez.

### Windows (beta)

Bajá [**Plugin-Uninstaller-Windows.exe**](https://github.com/gonzalezjonathanjesus/plugin-uninstaller-/releases/latest/download/Plugin-Uninstaller-Windows.exe) y abrilo.
Si aparece "Windows protegió tu PC": **Más información → Ejecutar de todas formas**. Si el plugin tiene desinstalador oficial, la app te ofrece correrlo primero.

## Permisos

Los plugins instalados para todo el sistema necesitan permiso de administrador para moverse a la Papelera.

- **Mac con Touch ID:** la primera vez escribís la contraseña; la app la comprueba y la guarda en el Llavero de macOS. Desde ahí alcanza con la huella, una vez cada vez que abrís la app. Se borra en *Ver → Olvidar contraseña guardada*. Tené en cuenta que otro programa que corra con tu usuario podría leerla del Llavero; si preferís no guardarla, usá esa opción y la app te la pedirá una vez por sesión.
- **Mac sin Touch ID:** la contraseña se pide una vez y se recuerda solo en memoria hasta que cerrás la app.
- **Windows:** aparece el aviso de Control de cuentas de usuario.

## Diseño

Dos temas, que se cambian desde la barra o en *Ver → Tema*:

- **Liquid Glass** (predeterminado): ventana translúcida con el material del sistema, controles de vidrio flotantes, sigue el modo claro u oscuro y el color de acento de tu Mac.
- **Clásico:** la misma interfaz, oscura y opaca.

Respeta *Reducir transparencia* y *Reducir movimiento*. El análisis completo está en [DESIGN.md](DESIGN.md).

## Protecciones

- Solo se borra lo que la app encontró en el escaneo; la interfaz no puede pedir otra ruta.
- Nunca toca carpetas del sistema ni las de formato (`VST3`, `Components`, `Application Support`…), ni nada que las contenga.
- Nunca sugiere una carpeta que contenga otro plugin que sigue instalado.
- Lo dudoso aparece desmarcado y con aviso; si lo marcás, pide confirmación.

## Desarrollo

```bash
npm install
npm start          # abre la app
npm test           # pruebas
```

Cada cambio en `main` se compila y prueba en GitHub Actions. Para publicar una versión, subí `version` en `package.json` y anotá los cambios en `CHANGELOG.md`: al llegar a `main`, se crea sola la etiqueta `v<versión>` y el Release con los instaladores. Los cambios de cada versión están en [CHANGELOG.md](CHANGELOG.md).

```
src/main/         proceso principal: escaneo, rastros, papelera, permisos, menú
src/renderer/     interfaz (HTML/CSS/JS sin framework)
installer/        armado del .dmg para Mac
test/             pruebas sobre un árbol falso de plugins
```
