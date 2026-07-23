# IMP-AG-0003 — Closure Report

## 1. Executive result

IMP-AG-0003 queda implementado sobre la rama
`feat/imp-ag-0003-video-orchestration`, desde el baseline `6205d54`. Un paquete
editorial aprobado crea un manifiesto versionado, planifica tareas, conserva
artefactos y costes, genera preview y final, ejecuta 20 controles de QA, exige
decisión humana y sólo permite exportar el render final aprobado y vinculado a
su SHA-256.

La aceptación E2E real pasó con FFmpeg/FFprobe: produjo dos MP4 verticales con
H.264, AAC, subtítulos y citas visibles, registró QA sin fallos y creó el export
aprobado. Las integraciones externas sin contrato o credenciales verificables
quedan explícitamente en `configuration_required` o `provider_unavailable`, con
importación manual disponible; no se simularon respuestas externas.

El checkout operativo se clonó de
`https://github.com/carlosbalarezo-spec/Impulso` porque `D:\Impulso` no estaba
montado dentro del contenedor Linux. El commit clonado coincidió exactamente con
`origin/main` antes de crear la rama, por lo que no se sustituyó el baseline por
una versión divergente.

## 2. Baseline found

| Área | Baseline |
| --- | --- |
| Framework | Next.js 16.2.9 App Router, React 19.2.4, TypeScript |
| Persistencia | JSON local en `data/db.json`; no existía dominio de video |
| Video | Sin modelos, storage, FFmpeg, composición, APIs, dashboard ni QA de video |
| Tests | 30/30 core y build aprobados |
| Fuentes | 6/6 feeds, 257 ítems, cobertura ES/EN/DE |
| Lint global | 37 errores y 16 advertencias preexistentes |
| Dependencias | 5 advisories: 4 high, 1 moderate |
| Host | Node 24.14.0, npm 11.9.0, FFmpeg/FFprobe 6.1.1 |

La auditoría reproducible y las decisiones iniciales están en
`docs/video/phase-0-audit.md`.

## 3. Architecture implemented

```mermaid
flowchart TD
    A["Paquete editorial aprobado"] --> B["Manifiesto versionado"]
    B --> C["API + máquina de estados"]
    C --> D["Orquestador y adapters"]
    D --> E["Storage + FFmpeg / Remotion"]
    E --> F["Preview o final con evidencia"]
    F --> G["QA automatizado"]
    G -->|sin fallos| H["Revisión humana"]
    G -->|fallos| D
    H -->|aprobado| I["Export SHA-256"]
    H -->|rechazado| D
```

Capas implementadas:

- dominio tipado: manifiestos, escenas, tareas, artefactos, jobs, QA, costes,
  transiciones, decisiones de edición, revisiones humanas y exports;
- repositorio JSON con migración, defensive copies, revisión optimista y
  escritura temporal + `fsync` + rename;
- storage privado por proyecto con categorías, procedencia, licencias,
  metadatos y SHA-256;
- ejecución de procesos sin shell, con límites de tiempo/salida y `AbortSignal`;
- grafo de tareas con ciclos/dependencias, reintentos, cancelación y presupuesto;
- Route Handlers autenticados por rol y dashboard integrado;
- render nativo FFmpeg y composición Remotion detrás de adapters;
- QA técnico/editorial, aprobación y descarga gobernada.

## 4. Integrations

### 4.1 Remotion

- `remotion` y todos los paquetes `@remotion/*` están fijados exactamente a
  4.0.496; Zod está fijado a 4.3.6.
- Se implementaron entry point, composición vertical, componentes de marca,
  safe areas, escenas, overlays de fuente, disclosure y adapter de render real.
- El test verifica selección, configuración, URLs locales, bundling y ejecución
  real o requisito exacto del host.
- En este contenedor el render del navegador queda `configuration_required`
  porque el runtime no permite enumerar interfaces de red para el servidor
  loopback de Remotion. No se parcheó la librería ni se debilitó el sandbox.
- `ENABLE_REMOTION` y `IMPULSO_REMOTION_LICENSE_ACK` permanecen desactivados por
  defecto. La licencia de dos niveles exige validación del operador.

### 4.2 HyperFrames

La frontera `CompositionAdapter` y la selección por escena están preservadas.
La ejecución fue formalmente rechazada porque no se verificó un paquete npm
versionado y estable. El adapter devuelve un error explícito, no clona ni ejecuta
código remoto y puede activarse tras validar distribución, API y sandbox. La
evidencia y licencia Apache-2.0 están documentadas en
`docs/video/dependencies-and-licenses.md`.

### 4.3 video-use

El proyecto oficial se evaluó como skill Python conversacional, no como SDK
estable para Next.js. Se implementó el equivalente mediante FFmpeg/FFprobe:
inspección, proxy, normalización, trim, crop/fit, concatenación, audio, waveform,
subtítulos, thumbnail y decisiones de edición reproducibles con derechos y
checksums.

### 4.4 Seedance Prompt Skill

Se implementó un documento de prompt versionado con objetivo, sujeto, acción,
entorno, cámara, iluminación, ritmo, frames inicial/final, continuidad, negative
prompt, restricciones de seguridad, fuentes permitidas y hash de procedencia.
Los campos editoriales con apariencia de instrucción se neutralizan como datos
y escalan a revisión humana. El ejemplo reproducible está en
`docs/video/evidence/example-seedance-prompt.json`.

### 4.5 FFmpeg / FFprobe

El servicio valida el contenido real y no la extensión, limita tamaño, admite
codecs/contenedores explícitos y ejecuta con `spawn` sin shell. El render nativo
crea lienzo IMPULSO en movimiento, ASS seguro, citas y disclosure, quema texto,
mezcla narración/música con loudness y guarda operaciones y checksums. FFprobe
alimenta metadatos y QA de duración, resolución, fps, audio, loudness, clipping,
silencio, negro y freeze.

### 4.6 External providers

`VideoGenerationAdapter` define capacidades, configuración, creación, polling y
recuperación. Existen adapter Seedance honesto, adapter de test restringido a
`NODE_ENV=test` e importación manual validada. Al no existir un contrato oficial
Seedance verificado, las llamadas automáticas permanecen bloqueadas y el estado
es observable. Las credenciales sólo se leen desde entorno y nunca se persisten.

## 5. Dashboard integration

`src/app/video-production-panel.tsx` está integrado en la navegación existente y
ofrece:

- salud de configuración sin secretos;
- creación desde paquetes aprobados y presupuesto opcional;
- lista, progreso, bloqueadores, estado y revisión;
- editor de escenas, narración, texto, visuales, fuentes y safety flags;
- cola de assets con run/retry/cancel e importación manual;
- preview, render final, QA granular y errores visibles;
- aprobación/rechazo con notas, registro de export y descarga autenticada.

La credencial se conserva sólo en estado del componente durante la sesión; no se
guarda en localStorage, URL ni repositorio.

## 6. Editorial safeguards

- Sólo un candidato y paquete editorial aprobados y compliant pueden entrar.
- El manifiesto conserva fuente narrativa, fuente overlay, URL, captura y estado
  de verificación; las escenas sólo pueden citar fuentes declaradas.
- El prompt no puede añadir personas, hechos, estadísticas, citas o marcas no
  aprobadas.
- Safety flags, lenguaje prohibido, menores, derechos y disclosure se comprueban
  por separado.
- El hash editorial ignora sólo telemetría mutable de ejecución; conserva guion,
  tiempos, textos, visuales, fuentes y definición de tareas.
- QA fallido bloquea la aprobación; la aprobación humana se vincula a versión,
  job, reporte y checksum; sólo un job `final` aprobado puede exportarse.
- Exportar crea un artefacto descargable; nunca publica automáticamente.

## 7. Security controls

- Bearer credentials con identidad y roles `viewer`, `editor`, `approver`,
  `admin` y `orchestrator`; la API falla cerrada sin configuración.
- Comparación de tokens mediante digest SHA-256 y `timingSafeEqual`.
- Límites para cuerpo JSON, upload, duración, resolución, fps, concurrencia,
  timeout y bytes de salida.
- Rutas contenidas, IDs con allowlist, bloqueo de symlinks, path traversal y
  acceso cruzado entre proyectos.
- Descarga privada con autenticación, checksum previo, `no-store`, `nosniff`,
  ETag y filename saneado.
- Procesos sin shell y argumentos separados; URLs Remotion sólo `data:` o
  loopback.
- Escritura atómica y conflicto por revisión; errores estructurados sin secretos.
- Licencia/procedencia obligatoria para medios y evidencia de integridad antes de
  render, QA, aprobación y descarga.
- `.env*`, store dinámico, storage y temporales están ignorados por Git.

La actualización Next 16.2.9 → 16.2.11 y `npm audit fix` redujo los advisories de
5 a 3. Persisten 2 high y 1 moderate agregados a Next por `sharp <0.35.0` y
`postcss <8.5.10`; npm no ofrece un parche compatible y propone incorrectamente
Next 9.3.3. No se aplicó esa degradación ni overrides fuera del rango soportado.

## 8. Tests and evidence

| Comprobación final | Resultado |
| --- | --- |
| `npm run test` | 30/30 core |
| `npm run test:video` | 55/55 video |
| `npm run test:all` | 85/85 total |
| `npm run test:sources` | 6/6 feeds; 257 ítems; ES/EN/DE |
| `npx tsc --noEmit` | aprobado |
| ESLint en todo el alcance de video | 0 errores, 0 advertencias |
| `npm run build` | aprobado con Next 16.2.11 |
| Lint global | 37 errores, 16 advertencias; exactamente el baseline preexistente |
| `npm audit` | 3 registros residuales: 2 high, 1 moderate |

Cobertura nueva: dominio/migración, media real, proceso seguro, storage,
proveedores, manual import, Remotion/HyperFrames, footage, orquestación,
autenticación, QA, gobierno y aceptación E2E.

Evidencia versionada:

- `docs/video/evidence/example-manifest.json`;
- `docs/video/evidence/example-seedance-prompt.json`;
- `docs/video/evidence/example-qa-report.json`;
- `docs/video/evidence/example-export-record.json`;
- `docs/video/evidence/sha256sums.json`;
- `docs/video/evidence/preview.mp4`;
- `docs/video/evidence/approved-export.mp4`.

## 9. Example end-to-end execution

La prueba toma un paquete editorial aprobado de fuente verificada, crea un
manifiesto de seis escenas y genera una versión 2 de aceptación a 360×640,
30 fps y 3 segundos para mantener CI rápido.

1. Se genera e importa una narración WAV con licencia de fixture.
2. Se aprueba el manifiesto y se resuelve el grafo.
3. Se produce preview H.264/AAC, se valida y pasa QA a revisión humana.
4. Desde revisión humana se produce un nuevo job final H.264/AAC.
5. El final incluye ASS, narración, seis cues y seis overlays de fuente.
6. QA ejecuta 20 checks, registra 0 fallos y exige revisión humana.
7. Un approver registra notas; un admin crea el export checksum-bound.

| Artefacto | Ruta | SHA-256 |
| --- | --- | --- |
| Preview | `docs/video/evidence/preview.mp4` | `30599cdbf4060925d47431d8bcfb6953e79b768aca1f3bde04924b4db7c5b995` |
| Final aprobado | `docs/video/evidence/approved-export.mp4` | `b8d69e4d7955a04583e28d569e7547175d8ae421caf3319862a97de2717d2485` |

Ambos archivos son fixtures propios, no contenido para publicar.

## 10. Costs and operational metrics

Cada tarea puede registrar cantidad, unidad, moneda, fuente/fecha de precio y
estado `estimated`, `actual` o `unknown`. El presupuesto se comprueba antes de
despachar trabajo con precio conocido. Los dos renders locales E2E se registran
como `unknown` porque no se configuró una tarifa de cómputo; no se reporta coste
cero ficticio.

`computeVideoOperationalMetrics` agrega proyectos, tareas de generación,
fallos, reintentos, intervenciones manuales, fallos QA por check, segundos
generados, storage y costes conocidos. Los logs estructurados admiten proyecto,
etapa, tarea, escena, provider, duración, retry, error y artefacto.

## 11. Known limitations

- El adapter Remotion no puede abrir su servidor loopback en este sandbox; debe
  validarse en `D:\Impulso` con navegador y licencia habilitados.
- Seedance no ejecuta generación automática hasta verificar contrato oficial,
  endpoint, credenciales y precios.
- HyperFrames no ejecuta mientras no exista distribución versionada/sandbox.
- El render nativo de fallback compone lienzo de marca, audio y overlays; el
  montaje visual rico debe usar Remotion o una futura selección de assets por
  escena.
- JSON + filesystem es apropiado para una instancia local, no para múltiples
  escritores distribuidos ni alto volumen.
- Jobs activos y su cancelación viven en el proceso; no existe una cola externa
  durable para sobrevivir reinicios en mitad de un proceso hijo.
- No hay adapter TTS productivo ni publicación a plataformas sociales.
- Persisten 37 errores/16 warnings globales anteriores a esta tarea.
- Persisten tres advisories transitivos sin parche compatible de Next.

## 12. Deferred items

- Validar Remotion en el host Windows autoritativo y guardar evidencia de un
  render de navegador a resolución de entrega.
- Implementar un provider externo sólo cuando exista contrato oficial y
  autorización de gasto.
- Añadir cola durable, worker separado, object storage y base transaccional para
  despliegue multiinstancia.
- Conectar selección dinámica Remotion/nativa al endpoint de render y consumir
  outputs visuales de cada escena en el montaje final.
- Añadir TTS con derechos de voz, consentimiento, costes y fallback manual.
- Ejecutar pruebas de carga, renders 30/60/90 completos y matriz de navegadores.
- Adoptar el siguiente parche Next compatible para `sharp`/`postcss`.
- Sanear el lint global heredado en una tarea separada.

## 13. Files changed

Se añadieron 74 archivos y se modificaron 7 archivos respecto de `6205d54`; al
incluir este informe, el total es 81 archivos tocados.

Archivos creados:

```text
docs/video/closure-report.md
docs/video/dependencies-and-licenses.md
docs/video/evidence/approved-export.mp4
docs/video/evidence/example-export-record.json
docs/video/evidence/example-manifest.json
docs/video/evidence/example-qa-report.json
docs/video/evidence/example-seedance-prompt.json
docs/video/evidence/preview.mp4
docs/video/evidence/sha256sums.json
docs/video/operations.md
docs/video/phase-0-audit.md
remotion/ImpulseVideo.tsx
remotion/Root.tsx
remotion/components.tsx
remotion/defaultProps.ts
remotion/index.ts
remotion/types.ts
src/app/video-production-panel.tsx
src/app/api/video-configuration/route.ts
src/app/api/video-projects/route.ts
src/app/api/video-projects/[id]/route.ts
src/app/api/video-projects/[id]/approve-production/route.ts
src/app/api/video-projects/[id]/approve/route.ts
src/app/api/video-projects/[id]/reject/route.ts
src/app/api/video-projects/[id]/export/route.ts
src/app/api/video-projects/[id]/qa/route.ts
src/app/api/video-projects/[id]/qa/run/route.ts
src/app/api/video-projects/[id]/manifest/validate/route.ts
src/app/api/video-projects/[id]/assets/plan/route.ts
src/app/api/video-projects/[id]/assets/[taskId]/run/route.ts
src/app/api/video-projects/[id]/assets/[taskId]/retry/route.ts
src/app/api/video-projects/[id]/assets/[taskId]/cancel/route.ts
src/app/api/video-projects/[id]/assets/[taskId]/import/route.ts
src/app/api/video-projects/[id]/render/preview/route.ts
src/app/api/video-projects/[id]/render/final/route.ts
src/app/api/video-projects/[id]/render/[jobId]/cancel/route.ts
src/app/api/video-projects/[id]/artifacts/[artifactId]/download/route.ts
src/lib/video/api.ts
src/lib/video/apiAuth.ts
src/lib/video/config.ts
src/lib/video/ffmpeg.ts
src/lib/video/footageAdapter.ts
src/lib/video/governance.ts
src/lib/video/integrity.ts
src/lib/video/manifestBuilder.ts
src/lib/video/manualImportAdapter.ts
src/lib/video/observability.ts
src/lib/video/orchestrator.ts
src/lib/video/processRunner.ts
src/lib/video/prompts.ts
src/lib/video/providers.ts
src/lib/video/qa.ts
src/lib/video/renderService.ts
src/lib/video/repository.ts
src/lib/video/serverRuntime.ts
src/lib/video/stateMachine.ts
src/lib/video/storage.ts
src/lib/video/subtitles.ts
src/lib/video/taskUtils.ts
src/lib/video/types.ts
src/lib/video/composition/hyperframesAdapter.ts
src/lib/video/composition/remotionAdapter.ts
src/lib/video/composition/types.ts
src/tests/video/editorialFixtures.ts
src/tests/video/fixtures.ts
src/tests/video_api_tests.ts
src/tests/video_composition_tests.ts
src/tests/video_domain_tests.ts
src/tests/video_e2e_tests.ts
src/tests/video_footage_tests.ts
src/tests/video_media_tests.ts
src/tests/video_orchestrator_tests.ts
src/tests/video_provider_tests.ts
src/tests/video_qa_tests.ts
```

Archivos modificados:

```text
.env.example
.gitignore
README.md
package.json
package-lock.json
src/app/globals.css
src/app/page.tsx
```

## 14. Migrations

No se añadió SQL: la aplicación continúa con persistencia filesystem JSON.

- Schema 1: proyecto, manifiesto, tareas, artefactos, jobs, QA, costes y
  transiciones.
- Schema 2: operaciones multimedia y edit decision records.
- Schema 3: modo/evidencia del render, revisiones humanas y exports.

`migrateVideoStore` acepta stores sin versión o anteriores, valida manifiesto e
IDs, completa arrays ausentes sin borrar proyectos, normaliza jobs heredados y
reescribe atómicamente con `schemaVersion: 3` y `migratedAt`. Rechaza JSON
corrupto, proyectos duplicados y schemas futuros. La migración está cubierta por
tests. Antes de rollback a código anterior debe respaldarse y restaurarse el par
store + storage.

## 15. Commit history

| Fase | Commit | Incremento |
| ---: | --- | --- |
| 0 | `9781bc0` | Auditoría, baseline y plan |
| 1 | `1a827ea` | Dominio versionado y persistencia |
| 2 | `90775e6` | Fundación segura de media |
| 3 | `c1e610e` | Prompt y adapters de proveedor |
| 4 | `c4340d9` | Composición Remotion y frontera HyperFrames |
| 5 | `02bbcfa` | Footage real y decisiones auditables |
| 6 | `4224d82` | Orquestación, autenticación y APIs |
| 7 | `2fd7123` | Dashboard de producción |
| 8 | `bf95479` | QA y gobierno humano |
| 9 | `1123622` | Render gobernado, rutas y E2E |
| 9 / operación | `909a16f` | Evidencia reproducible, runbook y hardening |

El informe de cierre se añade después de esos commits para poder referenciarlos
sin hashes circulares.

## 16. Rollback procedure

1. Deshabilitar nuevas escrituras retirando temporalmente las credenciales de
   video y esperar/cancelar jobs activos.
2. Respaldar juntos `data/video-projects.json` y `storage/video-projects`.
3. Revertir con `git revert` los commits, empezando por `909a16f` y continuando
   en orden inverso hasta `9781bc0`; no usar `reset --hard` con trabajo local.
4. Si el código resultante no admite schema 3, restaurar el backup previo al
   upgrade. No editar el JSON parcialmente.
5. Ejecutar `npm ci`, `npm run test:all`, `npm run test:sources` y
   `npm run build`.
6. Rehabilitar credenciales sólo después de validar store, artifacts y salud de
   FFmpeg/FFprobe.

El runbook extendido está en `docs/video/operations.md`.

## 17. Final verdict

La aceptación E2E, la regresión y el build pasan; el dashboard completa el flujo
local gobernado y todos los estados externos no verificables están representados
honestamente con fallback manual. Las limitaciones de host/proveedor y la deuda
heredada están documentadas y no invalidan el flujo local aceptado.

Final verdict: COMPLETE
