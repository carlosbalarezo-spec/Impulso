# Runbook Windows: handoff OpenMontage

## Propósito

Repetir el flujo técnico `ScriptVersion aprobado → exportación → producción externa → importación → revisión humana`. Este runbook no autoriza llamadas pagadas ni publicación.

## Prerrequisitos

- Impulso operativo con PostgreSQL según el runbook Alpha, o modo local de desarrollo.
- FFmpeg y FFprobe accesibles desde `PATH` o configurados con `FFMPEG_PATH` y `FFPROBE_PATH`.
- Git y Python 3.10+ para el checkout externo de OpenMontage.
- Un guion aprobado y un usuario con rol de producción.
- Revisión legal de AGPL antes de un piloto real/comercial.

Comprueba FFmpeg en PowerShell:

```powershell
ffmpeg -version
ffprobe -version
```

## 1. Preparar OpenMontage fuera de Impulso

Usa una carpeta hermana o temporal, nunca una subcarpeta versionada dentro de Impulso:

```powershell
Set-Location C:\Work
git clone https://github.com/calesthio/OpenMontage.git OpenMontage-IMP-VID-0001
Set-Location .\OpenMontage-IMP-VID-0001
git checkout --detach cd9f3c1f03368be87b140af494914b8ee4e3c7a4
git rev-parse HEAD
git status --short --branch
```

La salida de `git rev-parse HEAD` debe coincidir exactamente. No uses `git pull` ni `main` flotante durante el piloto.

Sigue las instrucciones del checkout externo para crear su entorno. Configura allí —no en el brief ni en Impulso— cualquier proveedor. Para una prueba sin costo, mantén deshabilitadas las llamadas pagadas.

## 2. Crear el trabajo en Impulso

1. Abre `Producción`.
2. Selecciona un `ScriptVersion` aprobado.
3. Fija duración y framerate.
4. Pulsa **Crear trabajo de video**.
5. Revisa storyboard, activos, derechos y disclosure.
6. Aprueba el `production_plan_approval_gate`.

## 3. Exportar

Pulsa **Exportar paquete OpenMontage**. Impulso descargará un archivo similar a:

```text
impulso-openmontage-production-run-….video-brief.v1.json
```

Una segunda descarga debe producir el mismo SHA-256. Compruébalo:

```powershell
Get-FileHash .\impulso-openmontage-*.json -Algorithm SHA256
```

No edites `approvedScript`, `scriptHash` ni los identificadores. Si el guion necesita cambios, vuelve a Impulso y crea una nueva versión editorial aprobada.

## 4. Ejecutar externamente

Entrega el `VideoBrief v1` al asistente que opera el checkout fijado. Instrucciones mínimas:

- Usar `hybrid` solo para escena, activos, voz/subtítulos, composición y QA.
- No investigar, reescribir ni ampliar el guion.
- Pedir aprobación humana para escena y activos.
- No usar material deportivo televisivo/protegido sin licencia.
- No publicar; detenerse después de generar el paquete de resultados.
- Registrar costos, proveedor/modelo, origen, licencia y transformaciones.
- Producir los cinco artefactos y `VideoResultManifest v1` conforme al schema de Impulso.

El límite conceptual es USD 2 por video y cada acción superior a USD 0.50 exige aprobación registrada. El brief exportado deja `paidCallsAuthorized: false`; una autorización real requiere un corte posterior que reutilice BYOK de Impulso sin transferir secretos.

## 5. Verificar el paquete antes de importar

Debe contener seis archivos: el result manifest más `final.mp4`, `captions.srt`, miniatura, manifiesto de activos y reporte QA. Los nombres deben coincidir con `artifacts[].path`.

Verificación manual útil:

```powershell
ffprobe -v error -show_format -show_streams -of json .\final.mp4
Get-FileHash .\final.mp4 -Algorithm SHA256
Get-FileHash .\captions.srt -Algorithm SHA256
Get-FileHash .\thumbnail.png -Algorithm SHA256
Get-FileHash .\asset-manifest.json -Algorithm SHA256
Get-FileHash .\qa-report.json -Algorithm SHA256
```

Esperado: 1080×1920, H.264, framerate del brief, audio presente y duración dentro de tolerancia.

## 6. Importar y revisar

1. En el `media_validation_gate`, selecciona el manifest y los cinco artefactos.
2. Pulsa **Importar, verificar y enviar a revisión**.
3. Si la importación pasa, revisa costo, proveedores, procedencia, QA, advertencias y degradaciones.
4. Reproduce o descarga el MP4.
5. En el `final_media_approval_gate`, aprueba o rechaza con notas.

La aprobación crea un `ApprovedMediaVersion`; no publica el video.

## Fallos frecuentes

| Error | Acción |
|---|---|
| Commit no coincide | Repite desde el checkout fijado. |
| Hash de guion no coincide | Descarta el resultado; no edites el hash. Exporta nuevamente desde el trabajo correcto. |
| Ruta o nombre inseguro | Usa nombres planos portables y actualiza el manifest antes de producir hashes finales. |
| SHA/tamaño no coincide | Recalcula después de terminar cada archivo; no modifiques artefactos luego. |
| Framerate incorrecto | Corrige la composición externa; Impulso no normaliza silenciosamente el resultado. |
| Sin audio o codec incorrecto | Re-renderiza externamente. |
| SRT no coincide | Genera subtítulos desde el guion bloqueado, no desde una variante. |
| QA Impulso falla | Lee los 14 controles y entrega un resultado nuevo; nunca fuerces el estado. |

## Recuperación

La exportación y la reimportación idéntica son idempotentes. Los archivos importados se conservan en storage privado. Para una variante material, genera un manifest nuevo con artefactos y hashes nuevos. Para cambiar el guion, vuelve obligatoriamente al flujo editorial.
