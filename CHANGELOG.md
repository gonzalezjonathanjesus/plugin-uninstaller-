# Cambios

## 1.4.1

- Arreglado: al desinstalar, macOS pedía dos veces la contraseña del Llavero antes de la huella. La contraseña guardada ahora se guarda con la herramienta `security` de macOS en lugar de safeStorage de Electron, que dependía de la firma de la app (distinta en cada versión) y disparaba esos avisos.
- Se borra sola la credencial que había guardado la 1.4.0.

## 1.4.0

- **Touch ID y una sola vez por sesión.** La primera vez escribís la contraseña de la Mac; la app la comprueba y la guarda cifrada en el Llavero. Desde ahí, cada vez que abrís la app, la primera desinstalación pide Touch ID y el resto de la sesión no pide nada más.
- Si cambiás la contraseña de la Mac, la guardada se borra sola y se vuelve a pedir una vez.
- Nuevo: *Ver → Olvidar contraseña guardada*.
- Ya no se usa el diálogo de administrador de macOS, que pedía la contraseña en cada desinstalación.

## 1.3.3

- Ventana principal más transparente en Liquid Glass: el velo sobre el material del sistema bajó de 10 % a 4 % en modo claro y de 14 % a 6 % en oscuro.

## 1.3.2

- Al apuntar el botón de desinstalar, la cruz ahora se ve blanca sobre el círculo rojo (antes quedaba roja sobre rojo y desaparecía).

## 1.3.1

- Paneles más legibles: el vidrio del panel es un poco más opaco y, mientras está abierto, todo lo de atrás se desenfoca.
- La versión del plugin muestra la versión visible ("1.7.1") en lugar del número de compilación ("67329") que traen algunos Audio Units.

## 1.3.0

- **Transparencia real:** la ventana deja ver el escritorio a través del material del sistema, con un velo mínimo que sigue el modo claro u oscuro de la Mac.
- **Color de acento de la Mac:** filtros, botones principales, selección y foco usan el acento elegido en *Ajustes del Sistema → Apariencia*, y cambian en vivo.
- **Barra rediseñada al estilo macOS Tahoe:** título suelto, cada grupo de controles en su propia cápsula de vidrio, más aire respecto a los botones de la ventana y alineada con ellos.
- **Touch ID desde la primera vez:** en Macs con Touch ID, el permiso de administrador lo pide el propio macOS con la huella y la opción "Usar contraseña". No se guarda ninguna contraseña.
- Diálogo de contraseña compacto, para Macs sin Touch ID.
- Menú nativo: *Ver → Re-escanear (⌘R), Buscar (⌘F), Tema*. Copiar y pegar funciona en la búsqueda.
- Ícono propio.
- Instaladores armados y probados automáticamente en GitHub (Mac Apple Silicon, Mac Intel y Windows beta).

## 1.2.0

- Temas Liquid Glass (predeterminado) y Clásico, con la misma estructura.
- Contraseña de administrador una vez por sesión.

## 1.1.0

- La contraseña se recuerda mientras la app está abierta.

## 1.0.0

- Primera versión: detecta plugins AU, VST2, VST3, CLAP y AAX, los agrupa por nombre y los desinstala con sus rastros (recibos del instalador, preferencias, cachés y carpetas de soporte). Todo va a la Papelera.
