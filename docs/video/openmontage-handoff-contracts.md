# Contratos del handoff OpenMontage

## Autoridad y estados

`ProductionRunRecord` es el `VideoJob`. El handoff no ejecuta su propia máquina de estados.

| Evento | Estado canónico |
|---|---|
| Trabajo creado desde ScriptVersion aprobado | `awaiting_plan_review` |
| Plan aprobado; brief exportable | `awaiting_media` |
| Resultado importado y QA aprobado | `awaiting_final_review` |
| Revisión humana final aprobada | `completed` + `ApprovedMediaVersion` |
| Revisión rechazada/cancelada | `rejected` / `cancelled` |

El registro del handoff solo usa `exported` y `ready_for_editorial_review` para describir la frontera externa.

## VideoBrief v1

Contrato: `impulso.video-brief/v1`.

Se genera después del `production_plan_approval_gate`. Contiene el guion completo aprobado, hash de `ScriptVersion`, idioma `es-PE`, formato, escenas, claims y citas ligadas, marca, voz, políticas de activos, gates, presupuesto y prohibiciones. `paidCallsAuthorized` siempre es `false` al exportar desde este spike.

La exportación es determinista: el timestamp deriva del trabajo persistido; una segunda exportación produce los mismos bytes y SHA-256.

## VideoResultManifest v1

Contrato: `impulso.video-result-manifest/v1`.

Debe declarar el mismo trabajo, contenido, paquete, versión y hash de guion; el repositorio y SHA fijados; pipeline `hybrid`; renderer; proveedores/modelos; costos en micros de USD; QA; media; contenido renderizado; procedencia; advertencias, degradaciones, fallos y aprobaciones. `publication.attempted` debe ser `false` y `destinations` debe estar vacío.

Artefactos obligatorios, exactamente uno por rol:

| Rol | Nombre típico | MIME |
|---|---|---|
| `final_video` | `final.mp4` | `video/mp4` |
| `captions` | `captions.srt` | `application/x-subrip` |
| `thumbnail` | `thumbnail.png` o `.jpg` | `image/png` o `image/jpeg` |
| `asset_manifest` | `asset-manifest.json` | `application/json` |
| `qa_report` | `qa-report.json` | `application/json` |

El importador actual exige nombres planos portables en Windows: letras, números, punto, guion y guion bajo; no acepta carpetas, rutas absolutas, `..`, barras inversas ni symlinks.

`asset-manifest.json` debe contener:

```json
{
  "contract": "openmontage.asset-manifest/v1",
  "assets": []
}
```

`assets` debe coincidir exactamente con `assetProvenance` del resultado. `qa-report.json` usa `openmontage.qa-report/v1` y debe coincidir con `qa`.

## Validación de importación

Antes de reanudar el grafo, Impulso:

1. Valida el schema cerrado.
2. Comprueba IDs, SHA de OpenMontage y hash del guion.
3. Rechaza fallos externos, aprobaciones faltantes y activos sin derechos compatibles.
4. Comprueba nombre, extensión, MIME declarado, ruta, archivo regular, tamaño y SHA-256 real.
5. Valida SRT y correspondencia de texto con el transcript aprobado.
6. Valida la coherencia de los dos JSON auxiliares.
7. Ejecuta FFprobe sobre MP4 y miniatura.
8. Exige MP4 reproducible, H.264, 1080×1920, framerate solicitado, audio y duración dentro de tolerancia.
9. Compara los metadatos declarados con la evidencia de FFprobe.
10. Guarda los archivos en storage privado y ejecuta los 14 controles deterministas existentes de Fase 5.

## Endpoints

| Método y ruta | Función |
|---|---|
| `POST /api/production-workflow/openmontage/export` | Descarga `VideoBrief v1`; requiere actor reviewer/operator y CSRF. |
| `POST /api/production-workflow/openmontage/import` | Recibe multipart con manifest y cinco artefactos; devuelve el workspace actualizado. |
| `GET /api/production-workflow/openmontage/artifacts/:artifactId` | Reproduce/descarga un artefacto privado; vuelve a verificar hash y soporta byte ranges. |

Los endpoints no aceptan secretos ni credenciales de proveedores. No existe endpoint de ejecución de OpenMontage ni de publicación.
