# Operación del pipeline de video IMPULSO

Este documento cubre la ejecución local, la configuración, el flujo de
producción, el dashboard, la recuperación y el troubleshooting de
IMP-AG-0003. El pipeline crea exports; no publica contenido en redes sociales.

## 1. Requisitos

- Node.js 20.9 o superior y npm.
- FFmpeg y FFprobe 6.1 o compatibles, accesibles por `PATH` o mediante las
  variables dedicadas.
- Espacio de disco local suficiente para originales, proxies, previews y
  renders. El almacenamiento no debe ser servido como carpeta pública.
- Para Remotion: navegador compatible, elegibilidad de licencia validada y un
  runtime capaz de abrir su servidor local de render.

En Windows, ejecutar los comandos npm como `npm.cmd`. Desde `D:\Impulso`:

```powershell
npm.cmd ci
Copy-Item .env.example .env.local
npm.cmd run test:all
npm.cmd run build
npm.cmd run dev
```

## 2. Configuración de entorno

`.env.example` contiene valores locales seguros. `.env.local` y cualquier otro
archivo `.env*` permanecen ignorados por Git.

| Variable | Predeterminado / estado | Uso |
| --- | --- | --- |
| `FFMPEG_PATH` | `ffmpeg` | Ejecutable FFmpeg. |
| `FFPROBE_PATH` | `ffprobe` | Ejecutable FFprobe. |
| `VIDEO_PROJECT_DB_PATH` | `data/video-projects.json` | Store JSON versionado. |
| `VIDEO_STORAGE_PATH` | `storage/video-projects` | Raíz privada de artefactos. |
| `VIDEO_RENDER_TEMP_PATH` | `.video-tmp` | Scratch de render; se limpia por job. |
| `VIDEO_MAX_UPLOAD_BYTES` | `209715200` | Límite por carga manual (200 MiB). |
| `MAX_CONCURRENT_RENDER_JOBS` | `1`, máximo `8` | Límite local de renders. |
| `MAX_CONCURRENT_GENERATION_JOBS` | `2`, máximo `16` | Límite de tareas externas. |
| `IMPULSO_VIDEO_API_CREDENTIALS` | `[]` | Credenciales y roles explícitos. |
| `IMPULSO_VIDEO_API_TOKEN` | vacío | Token heredado con rol `admin`; preferir la lista de credenciales. |
| `ENABLE_REMOTION` | `false` | Habilita el adaptador Remotion. |
| `IMPULSO_REMOTION_LICENSE_ACK` | `false` | Confirmación operativa de elegibilidad/licencia. |
| `ENABLE_HYPERFRAMES` | `false` | Mantiene visible el adaptador bloqueado. |
| `ENABLE_VIDEO_USE` | `false` | Informa que se usa el equivalente FFmpeg. |
| `ENABLE_EXTERNAL_VIDEO_GENERATION` | `false` | Activa la validación del proveedor externo. |
| `AI_VIDEO_PROVIDER` | vacío | Identificador de proveedor; `seedance` es el perfil previsto. |
| `AI_VIDEO_API_BASE_URL` | vacío | Endpoint externo, nunca se llama sin contrato validado. |
| `AI_VIDEO_API_KEY` | vacío | Secreto sólo de entorno. |
| `TTS_PROVIDER`, `TTS_API_KEY` | vacío | Reservadas; no existe un adaptador TTS productivo en esta entrega. |

La autenticación falla cerrada si no hay credenciales válidas. Una configuración
por roles tiene esta forma; el token real debe tener al menos 32 caracteres y
no debe copiarse a logs, capturas ni commits:

```json
[
  {"token":"<secreto-generado-fuera-del-repo>","role":"editor","id":"editor-operaciones"},
  {"token":"<otro-secreto>","role":"approver","id":"revisor-editorial"},
  {"token":"<otro-secreto>","role":"admin","id":"administrador-video"}
]
```

Roles:

| Rol | Capacidades principales |
| --- | --- |
| `viewer` | Consultar proyectos, QA y descargar artefactos autorizados. |
| `editor` | Editar manifiesto, operar assets, preview, render y QA. |
| `approver` | Aprobar producción y decidir sobre el render tras QA. |
| `admin` | Todas las anteriores y registrar el export. |
| `orchestrator` | Ejecutar tareas técnicas, render y QA como proceso. |

## 3. Flujo de producción

1. Aprobar el candidato y su paquete editorial en el flujo existente.
2. Abrir **Producción de Video**, introducir una credencial sólo para la sesión
   y crear el manifiesto de 30, 60 o 90 segundos.
3. Revisar escenas, narración, textos, fuentes, visuales y safety flags. Guardar
   genera exactamente una nueva versión.
4. Validar y aprobar para producción con un usuario `approver` o `admin`.
5. Planificar assets. Las tareas externas sin proveedor verificable quedan como
   acción manual, no como éxito simulado.
6. Importar clips desde el equipo cuando corresponda, incluyendo licencia y
   declaración de contenido sintético. El servidor valida contenido, codecs,
   tamaño y procedencia antes de asociarlos.
7. Crear preview o render final. El render final exige narración validada; el
   preview admite lienzo silencioso para diagnóstico estructural.
8. Ejecutar QA. Cualquier check `failed` detiene la aprobación.
9. Un `approver` o `admin` revisa el MP4, las citas y el reporte y registra una
   decisión con notas obligatorias.
10. Un `admin` registra el export; sólo entonces aparece la descarga aprobada,
    vinculada al checksum revisado.

Los estados y revisiones usan concurrencia optimista. Ante `REVISION_CONFLICT`,
recargar el proyecto y repetir la acción sobre la revisión vigente.

## 4. API

Todas las rutas de proyecto requieren `Authorization: Bearer <token>`.

| Método y ruta | Propósito |
| --- | --- |
| `GET/POST /api/video-projects` | Listar o crear desde paquete aprobado. |
| `GET/PATCH /api/video-projects/:id` | Leer o versionar manifiesto. |
| `POST /:id/approve-production` | Aprobar manifiesto para producción. |
| `POST /:id/assets/plan` | Resolver grafo y estados iniciales. |
| `POST /:id/assets/:taskId/run|retry|cancel` | Operar una tarea. |
| `POST /:id/assets/:taskId/import` | Importar archivo multipart validado. |
| `POST /:id/render/preview|final` | Ejecutar render FFmpeg gobernado. |
| `POST /:id/render/:jobId/cancel` | Solicitar cancelación del job activo. |
| `POST /:id/qa/run` | Analizar el último render completo. |
| `POST /:id/approve|reject` | Registrar decisión humana. |
| `POST /:id/export` | Crear registro de export aprobado. |
| `GET /:id/artifacts/:artifactId/download` | Descargar con verificación SHA-256. |

Las escrituras JSON requieren `expectedRevision`. Los cuerpos están limitados y
la carga multipart tiene el límite configurado.

## 5. Artefactos, persistencia y auditoría

- El store `data/video-projects.json` usa `schemaVersion: 3`, migración al leer,
  escritura temporal, `fsync`, rename atómico y revisión optimista.
- `storage/video-projects/<projectId>` separa manifests, prompts, fuentes,
  audio, subtítulos, previews, renders, QA y logs.
- Cada artefacto conserva SHA-256, herramienta, versión de manifiesto,
  procedencia, licencia, metadatos y artefactos origen.
- Cada transformación conserva parámetros, checksums de entrada/salida,
  duración y error estructurado.
- Los costes sin una tarifa verificable se registran como `unknown`; nunca se
  inventa un importe cero.

Respaldar juntos el store JSON y la raíz de artefactos. Restaurar uno sin el otro
rompe las referencias de integridad.

## 6. Proveedores y fallback

- **Seedance:** genera y almacena prompts estructurados. La ejecución automática
  permanece `provider_unavailable` hasta verificar un contrato oficial; usar
  importación manual.
- **Remotion:** el adaptador y la composición están implementados. Requiere
  `ENABLE_REMOTION=true`, aceptación de licencia y host compatible.
- **HyperFrames:** interfaz preservada, ejecución bloqueada hasta contar con un
  paquete versionado y sandbox validado.
- **video-use:** no se embebe; las operaciones necesarias están cubiertas por el
  adaptador FFmpeg/FFprobe y los edit decision records.

## 7. Troubleshooting

| Síntoma / código | Acción |
| --- | --- |
| `AUTH_CONFIGURATION_REQUIRED` | Configurar credenciales válidas y reiniciar Next.js. |
| `REVISION_CONFLICT` | Recargar el proyecto; no sobrescribir la revisión ajena. |
| `NARRATION_REQUIRED` | Importar audio validado y asociarlo al manifiesto antes del final. |
| `ASSETS_NOT_READY` | Resolver tareas fallidas/manuales o sus dependencias. |
| `CONCURRENCY_LIMIT` | Esperar al job activo; revisar el límite antes de aumentarlo. |
| `ARTIFACT_INTEGRITY_MISMATCH` | Poner el archivo en cuarentena y restaurarlo desde backup; no aprobar. |
| `qa_failed` | Revisar los checks individuales, corregir y generar un nuevo render. |
| Remotion `CONFIGURATION_REQUIRED` | Verificar licencia, navegador y capacidad de loopback del host. |
| FFmpeg no disponible | Corregir `FFMPEG_PATH`/`FFPROBE_PATH` y consultar `/api/video-configuration`. |

No editar a mano el JSON durante la ejecución ni mover archivos entre proyectos.
No exponer `storage/` por un servidor estático.

## 8. Pruebas y evidencia

```powershell
npm.cmd test
npm.cmd run test:video
npm.cmd run test:sources
npm.cmd run build
```

En PowerShell,
`$env:VIDEO_E2E_WRITE_EVIDENCE='1'; npm.cmd run test:video-e2e` regenera en
`docs/video/evidence` el preview, el export aprobado, el manifiesto, el prompt,
el QA, el registro de export y sus checksums. En Bash, usar
`VIDEO_E2E_WRITE_EVIDENCE=1 npm run test:video-e2e`. Es contenido de prueba de
tres segundos, no material para publicar.

## 9. Rollback

1. Detener nuevas escrituras y esperar o cancelar jobs activos.
2. Respaldar `data/video-projects.json` y `storage/video-projects`.
3. Revertir los commits de IMP-AG-0003 en orden inverso con `git revert`; no usar
   `reset --hard` sobre un checkout con trabajo local.
4. Restaurar el backup de datos sólo si se revierte a una versión que no soporta
   `schemaVersion: 3`.
5. Ejecutar `npm.cmd ci`, la regresión y el build.
6. Mantener deshabilitadas las rutas de video retirando sus credenciales hasta
   comprobar la recuperación.
