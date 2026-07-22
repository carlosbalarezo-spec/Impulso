# IMP-AG-0003 — Fase 0: auditoría y plan de integración de video

Fecha de auditoría: 2026-07-22  
Rama de trabajo: `feat/imp-ag-0003-video-orchestration`  
Baseline: `6205d54175cdf36fbd5799c7f107428596d17a47`

## Fuente efectiva

El checkout local disponible en el entorno de ejecución fue clonado desde
`https://github.com/carlosbalarezo-spec/Impulso` porque la ruta Windows
`D:\Impulso` no se expone dentro del contenedor. El `HEAD` clonado coincide con
el baseline conocido del checkout autoritativo (`6205d54`), la rama `main`
estaba limpia y no se observaron divergencias antes de crear la rama de trabajo.

## Arquitectura encontrada

- Next.js 16.2.9 con App Router, React 19.2.4 y TypeScript.
- Dashboard editorial principal en `src/app/page.tsx`.
- Route Handlers bajo `src/app/api`.
- Persistencia JSON local en `data/db.json`, encapsulada en `src/lib/db.ts`.
- Ingesta, ranking, cumplimiento y paquetes editoriales deterministas bajo
  `src/lib`.
- Pruebas de regresión ejecutadas con un runner TypeScript propio.
- No existían modelos, almacenamiento, estados, APIs, renderizadores ni UI de
  producción de video.
- No existe una capa de autenticación. Las nuevas escrituras de video deberán
  quedar protegidas por una política explícita y auditable sin presentarla como
  autenticación completa.

## Baseline reproducible

| Comprobación | Resultado |
| --- | --- |
| `npm ci --cache /tmp/impulso-npm-cache --no-audit --no-fund` | 346 paquetes instalados |
| `node --import tsx src/tests/run_tests.ts` | 30/30 pruebas aprobadas |
| `npm run build` | compilación de producción aprobada |
| `node --import tsx src/tests/audit_sources.ts` | 6/6 feeds, 257 ítems, cobertura ES/EN/DE |
| `npm run lint` | baseline rojo: 37 errores y 16 advertencias preexistentes |
| `npm audit --json` | 5 vulnerabilidades: 4 altas y 1 moderada |
| `npm test` | bloqueo ambiental de IPC de `tsx`; la invocación equivalente con `node --import tsx` pasa |

La integración no usará el lint global preexistente como prueba de aceptación
hasta sanear esa deuda fuera del alcance de IMP-AG-0003. Los archivos nuevos sí
se validarán con TypeScript, pruebas y build, y no deben aumentar el recuento de
errores.

## Herramientas del host

| Herramienta | Estado | Evidencia |
| --- | --- | --- |
| Node.js | disponible | v24.14.0 |
| npm | disponible | v11.9.0 |
| FFmpeg | disponible | v6.1.1, compilación Ubuntu con GPL y libx264 |
| FFprobe | disponible | v6.1.1 |
| Chromium/Chrome de sistema | no detectado | Remotion deberá gestionar su navegador compatible |

## Evaluación de dependencias externas

### Remotion

Decisión: **integración operativa, con versión exacta y control de licencia**.

- La documentación oficial admite integración en proyectos Next.js existentes
  y render desde APIs de Node.
- La versión verificada es 4.0.496. Todos los paquetes `remotion` y
  `@remotion/*` se fijarán exactamente a la misma versión.
- El licenciamiento cambia según tamaño de equipo y uso. La configuración
  incluirá una aceptación explícita (`IMPULSO_REMOTION_LICENSE_ACK`) y la
  documentación indicará que el operador debe validar su elegibilidad antes de
  producción.
- El render se ejecutará fuera del proceso interactivo del navegador y con
  límites de tiempo, salida y concurrencia.

### HyperFrames

Decisión: **interfaz preservada, integración operativa rechazada por ahora**.

- El repositorio oficial está licenciado Apache-2.0 y mantiene una arquitectura
  modular basada en Bun.
- A la fecha de auditoría, `@hyperframes/cli` no está publicado en npm (404) y el
  `package.json` raíz es un monorepo privado, no un paquete instalable.
- Se implementará un adaptador con estados `configuration_required` y
  `provider_unavailable`, sin clonar ni ejecutar código remoto en producción.
  La interfaz permite activarlo cuando exista una distribución versionada y
  verificable.

### video-use

Decisión: **usar un equivalente FFmpeg nativo y conservar la frontera del
adaptador**.

- El repositorio oficial es MIT y se distribuye como skill conversacional, no
  como SDK de aplicación.
- Requiere Python 3.10+, helpers invocados directamente y una clave de
  ElevenLabs para transcripción; no expone comandos de paquete estables.
- IMPULSO implementará directamente las operaciones deterministas requeridas
  (normalizar, concatenar, mezclar, subtitular, sondear y validar) con FFmpeg y
  FFprobe. No se habilitará descarga de fuentes por URL.

### Seedance

Decisión: **skill de prompt y proveedor desacoplado con importación manual**.

- La página oficial de Seedance 2.0 confirma el modelo multimodal, pero no ofrece
  en la documentación pública inspeccionada un contrato estable de API para
  integrar y verificar en CI.
- Se implementarán prompts estructurados, versión, procedencia, validación,
  presupuesto y adaptador de proveedor. Sin credenciales/configuración, el
  resultado será `configuration_required` y el flujo seguirá mediante carga
  manual validada.

## Riesgos y controles

| Riesgo | Control inicial |
| --- | --- |
| Ejecución arbitraria de procesos | `spawn` sin shell, argumentos tipados, rutas contenidas y timeouts |
| Escritura fuera del proyecto | raíz de artefactos configurable y validación contra path traversal |
| Render bloqueante en Route Handler | servicio/orquestador separable, estado persistido y recuperación de fallos |
| Costes de proveedor | presupuesto por proyecto, estimación previa y registro real/manual |
| Credenciales | sólo variables de entorno; nunca persistidas ni incluidas en logs |
| HTML/código no confiable | HyperFrames deshabilitado hasta disponer de paquete y sandbox verificables |
| Fuentes editoriales sin trazabilidad | citas dobles heredadas, snapshot de procedencia y manifiesto de exportación |
| Publicación accidental | aprobación editorial explícita; exportar no equivale a publicar |

## Plan de implementación aprobado

1. **Dominio y persistencia.** Añadir modelos versionados, repositorio JSON
   atómico, máquina de estados, artefactos, costes, historial, reanudación y
   migración segura.
2. **FFmpeg/FFprobe.** Construir un ejecutor seguro y operaciones deterministas
   para normalización, concatenación, audio, subtítulos, miniaturas y QA técnico.
3. **Prompt y proveedores.** Generar prompt estructurado desde el paquete
   editorial, validar sus invariantes y añadir proveedor manual/Seedance sin
   simular respuestas externas.
4. **Composición.** Integrar Remotion con una composición vertical real y
   mantener HyperFrames detrás de su adaptador formalmente deshabilitado.
5. **Orquestación y API.** Centralizar transiciones, idempotencia, reintentos,
   cancelación, presupuesto y autorización de escrituras; exponer Route Handlers
   validados.
6. **Dashboard.** Añadir una superficie de producción de video sin romper el
   flujo editorial existente, con estados, errores, costes, previews e importes
   manuales visibles.
7. **QA y E2E.** Cubrir transiciones, validadores, persistencia, FFmpeg, fallback
   manual y un render vertical de prueba; documentar operación y recuperación.
8. **Cierre.** Ejecutar regresión, build, auditoría, registrar deuda preexistente
   y producir el informe de cierre con hashes de commits y evidencias.

Cada punto se entregará como el incremento coherente más pequeño posible, con
pruebas relevantes y un commit intencional antes de avanzar.
