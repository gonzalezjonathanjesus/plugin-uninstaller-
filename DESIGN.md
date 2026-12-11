# Análisis de diseño — Plugin Uninstaller

El sistema de diseño parte de **Liquid Glass**, el lenguaje visual de Apple desde macOS 26 (Tahoe), adaptado a una herramienta de mantenimiento. **Liquid Glass es el tema predeterminado.** El tema **Clásico** no es un diseño aparte: usa la misma estructura, las mismas formas y las mismas interacciones, solo que con materiales opacos. Cualquier mejora que se haga en Glass se hereda automáticamente en Clásico.

## 1. Qué es Liquid Glass (y qué no)

Liquid Glass no consiste en "poner blur a todo". Es una **jerarquía de capas**:

| Capa | Qué contiene | Material |
|---|---|---|
| Contenido | Lo que el usuario vino a ver: la lista de plugins | Limpio, sin vidrio |
| Controles y navegación | Barra, búsqueda, filtros, botones, paneles | Vidrio que flota encima del contenido |

Las reglas de Apple que tomamos:

1. **El vidrio es para los controles, no para el contenido.** Si cada fila fuera de vidrio, la lista sería ilegible y el vidrio perdería su significado de "esto se toca".
2. **No se apila vidrio sobre vidrio.** Dentro de la barra flotante, los campos y botones son planos: van tintados, sin material propio.
3. **Formas concéntricas.** El radio interno de un elemento es el radio del que lo contiene menos el margen. Panel: 26 px → listas internas: 14 px.
4. **Cápsulas y círculos.** Los controles con texto son cápsulas. Las acciones de un solo ícono, como ✕, son círculos.
5. **El color tiene significado.** El vidrio es neutro y el tinte se reserva para lo que importa: azul para la acción principal, rojo para lo destructivo.
6. **El contenido pasa por debajo.** La barra flota y la lista se desliza por detrás, desvaneciéndose antes de tocarla (*scroll edge effect*).
7. **Se adapta.** Sigue el modo claro u oscuro del sistema, respeta "Reducir transparencia" (el vidrio pasa a ser casi opaco y sin desenfoque) y "Reducir movimiento".

## 2. El problema de UX que resuelve la app

Desinstalar un plugin a mano es **riesgoso y tedioso**: los archivos están dispersos en cinco formatos y varias carpetas, y es fácil borrar algo compartido con otro plugin. La interfaz tiene que transmitir dos cosas a la vez: **rapidez** (encontrarlo y quitarlo en segundos) y **confianza** (saber exactamente qué se va a borrar).

Esto se traduce en una pantalla principal mínima (buscar → ver → ✕) y toda la complejidad en un solo panel de confirmación, ordenado por nivel de seguridad.

## 3. Decisiones de diseño

### Pantalla principal
- **Barra al estilo Tahoe** (detalle en la sección 6): título suelto y cada grupo de controles en su propia cápsula de vidrio.
- **Búsqueda primero.** Es el control más ancho y responde a ⌘F, porque el 90 % de las veces sabés qué plugin querés quitar.
- **Filtros como control segmentado.** Muestran cuántos plugins hay de cada formato y permiten combinar varios.
- **Una fila por plugin, no por archivo.** Serum en AU + VST3 + VST2 es un solo Serum. Los formatos se muestran como cápsulas con un tinte suave y un color fijo por formato, para reconocerlos de un vistazo.
- **Filas como tarjetas suaves, sin líneas divisorias.** El resaltado al pasar el mouse sirve de separación. La fila se expande en el lugar para mostrar las rutas, con "Mostrar en Finder".
- **Encabezado de columnas fijo** bajo la barra. Las filas se desvanecen antes de llegar a él, así nunca se superponen textos.
- **✕ siempre visible pero callado.** Es gris en reposo, se vuelve rojo al pasar por la fila y se rellena de rojo al apuntarlo. Así se descubre fácil sin que una lista de 300 equis rojas grite "peligro".
- **Teclado completo.** Tab recorre las filas, Enter las expande, Esc cierra los paneles y el foco siempre es visible.

### Panel de desinstalación
- **Ordenado por certeza, de más a menos segura:** archivos del plugin → instalado por el mismo paquete → preferencias y caché → posibles restos por nombre. Lo seguro viene marcado y lo dudoso desmarcado, con su motivo explicado en cada línea.
- **Avisos en amarillo** cuando algo se comparte con otros plugins del mismo fabricante.
- **Doble confirmación solo si hace falta.** Si marcás algo dudoso, se pide una segunda confirmación. Si no, un solo clic.
- **Reversible y explícito.** El botón dice "Mover a la Papelera" y no "Eliminar", y el pie muestra cuántos elementos y cuánto espacio.
- **El botón destructivo es el único con color sólido** en el panel, para que sea claro qué hace cada acción.

### Permisos
- **Con Touch ID:** la contraseña se escribe una sola vez y queda cifrada en el Llavero; en cada sesión, una huella. (El diálogo de administrador de macOS se descartó en la 1.4: pedía la contraseña en cada desinstalación).
- **Sin Touch ID:** un diálogo propio, compacto como una alerta de macOS, y la contraseña se recuerda en memoria hasta cerrar la app.

## 4. Materiales por tema

| Token | Liquid Glass (claro / oscuro) | Clásico |
|---|---|---|
| Ventana | Material del sistema (vibrancy en Mac, acrílico en Windows 11) + velo de 10 % blanco / 14 % negro | Opaca `#0f1115` |
| Controles flotantes | Blanco 45 % / gris 22 % + desenfoque 24 px | Opaca `#1a1d25` |
| Paneles | Blanco 60 % / gris oscuro 58 % + desenfoque 40 px | Opaca `#171a21` |
| Borde | Línea de 0,5 px con brillo superior (especular) | Línea de 0,5 px casi invisible |
| Acento | **El de la Mac** (Ajustes → Apariencia), en vivo | El de la Mac |
| Destructivo | Rojo del sistema `#FF3B30` / `#FF453A` | `#FF5A5F` |

El texto sobre el acento se elige por contraste: blanco sobre acentos oscuros y casi negro sobre acentos claros, como el amarillo. Sin material del sistema (Windows 10), Glass usa un fondo de degradados suaves para que el vidrio tenga qué refractar.

## 5. Cómo extenderlo

Todo está en `src/renderer/styles.css`:
- **Estructura común** (`html .…`): formas, espaciado, capas e interacciones. Esto se toca para cambiar el diseño, y los dos temas cambian juntos.
- **Materiales** (`html[data-theme='glass']` y `html[data-theme='classic']`): solo variables de color y transparencia.

## 6. Barra superior: análisis fino (v1.3)

### Qué hacía ruido en la versión anterior
1. **Una píldora gigante con píldoras adentro.** Era vidrio sobre vidrio: la barra era una cápsula de vidrio y la búsqueda, los filtros y los botones eran cápsulas tintadas dentro de ella. Tres niveles de bordes y sombras compitiendo.
2. **Pegada a los semáforos.** Había 12 px entre el botón verde y la barra, y además estaban desalineados: el centro de los semáforos quedaba unos 5 px más arriba que el de la barra.
3. **Demasiado alta.** Medía 55 px, con un logo de 28 px que repetía lo que ya muestra el Dock.
4. **El selector de tema ocupaba lugar de primera clase.** Apple pone la apariencia en un menú, no en la barra.

### Qué cambió
- **Sin barra de vidrio.** Como en Finder o Mail de Tahoe, el título va suelto sobre la ventana y **cada grupo de controles es su propia cápsula**: búsqueda, filtros, re-escanear y tema. Un solo nivel de vidrio.
- **Medidas en una grilla de 4/8 px:**
  - barra de 52 px: su centro (26 px) coincide con el centro de los semáforos;
  - controles de 30 px de alto, con 8 px entre grupos;
  - 16 px de aire entre el título y los controles;
  - 14 px de margen al borde derecho.
- **Semáforos con aire.** El título arranca en x = 88 px, que es 20 (margen) + 52 (los tres botones) + 16 de aire.
- **Jerarquía tipográfica.** Título en 13 px semibold y resumen en 11 px gris con números tabulares (los dígitos no "bailan" al filtrar). Al filtrar, el resumen dice "12 de 524 plugins".
- **Acciones como íconos.** Re-escanear y tema son círculos de 30 px con ícono y tooltip. Re-escanear gira mientras trabaja. Atajos: ⌘R y ⌘F.
- **Filtros.** El activo se rellena con el acento de la Mac. Los conteos van más livianos y se ocultan si la ventana se angosta (después se oculta el resumen), así la barra nunca se rompe.
- **Encabezado de columnas alineado** con el texto de los nombres, no con la flecha.

## 7. Diálogo de permiso: de "pesado" a alerta de macOS (v1.3)

Antes tenía 420 px de ancho, un candado emoji de 28 px, un campo de 40 px de alto y un checkbox estirado por error a todo el ancho. Ahora:
- 272 px de ancho, como las alertas de macOS;
- ícono de candado dibujado en un círculo de 44 px con el acento;
- título en 13 px y una sola línea de explicación;
- campo de 28 px con esquinas de 7 px;
- dos botones iguales a lo ancho ("Cancelar" y "Permitir", este con el acento);
- nota mínima "Se recuerda hasta que cierres la app.";
- si la contraseña es incorrecta, el panel tiembla y avisa abajo, sin cerrarse.
