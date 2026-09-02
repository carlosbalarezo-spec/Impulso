# Auditoría de OpenMontage para IMP-VID-0001

## Baseline inspeccionado

| Dato | Evidencia |
|---|---|
| Repositorio | `https://github.com/calesthio/OpenMontage` |
| Commit fijado | `cd9f3c1f03368be87b140af494914b8ee4e3c7a4` |
| Fecha del commit | `2026-08-22T11:22:24-07:00` |
| Asunto | `Merge pull request #506 from sakuraozation/fix/talkinghead-resolve-asset` |
| Tags en el commit | ninguno |
| Licencia | AGPL-3.0 |
| Pipeline elegido | `pipeline_defs/hybrid.yaml`, versión `2.0`, estabilidad declarada `production` |
| Presupuesto del pipeline | USD 2 por defecto; 12 minutos de wall time |

La inspección se hizo en un checkout temporal externo a Impulso. No se ejecutaron proveedores, modelos, generación pagada ni la etapa de publicación.

## Archivos revisados

- `AGENTS.md`, `CODEX.md`, `AGENT_GUIDE.md`, `PROJECT_CONTEXT.md` y `README.md`.
- `docs/ARCHITECTURE.md`.
- `pipeline_defs/hybrid.yaml` y sus skills de dirección.
- `lib/checkpoint.py`, schemas y tool registry.
- `tools/video/video_compose.py`, renderizadores y selectores.
- `setup.py`.

## Hallazgos

### No existe un entrypoint headless estable

`README.md`, `PROJECT_CONTEXT.md` y `docs/ARCHITECTURE.md` dicen expresamente que el asistente de programación es el control plane y que no hay un orquestador Python. `setup.py` define un paquete `0.1.0` y dependencias, pero no registra un comando de pipeline completo. Los comandos observados pertenecen a Backlot, pruebas o herramientas especializadas.

Conclusión: construir un adaptador directo habría inventado una interfaz. La opción fiel es exportar/importar archivos.

### El pipeline híbrido es aprovechable como patrón

`pipeline_defs/hybrid.yaml` declara etapas `idea`, `script`, `scene_plan`, `assets`, `edit`, `compose` y `publish`. Los gates de escenas y activos, el manifiesto de procedencia, la composición y el QA son útiles. Para Impulso:

- `idea` y `script` quedan gobernados por Impulso y no se delegan.
- `scene_plan`, `assets` y `compose` pueden ocurrir externamente.
- `publish` queda deshabilitado; el resultado vuelve a Impulso.

### Riesgos verificados

1. [Issue #542](https://github.com/calesthio/OpenMontage/issues/542): el preflight puede indicar éxito sin proveedores de video, imagen o música porque no comprueba correctamente herramientas opcionales. Impulso no confía en el preflight como evidencia de capacidad.
2. [Issue #528](https://github.com/calesthio/OpenMontage/issues/528): composición y rutas presentan defectos; el código inspeccionado contiene `fps=30` y argumentos `-r 30` fijos. Impulso exige framerate explícito en el brief y verifica el MP4 real con FFprobe.
3. La estabilidad `production` es metadata del pipeline, no un release estable del repositorio.
4. “700+ skills” describe principalmente archivos de instrucciones/conocimiento; no prueba 700 agentes autónomos ni capacidad operativa.
5. El pipeline externo contiene una etapa de publicación. El handoff de Impulso no la invoca ni acepta evidencia de publicación.

## Licencia

No se copió código, schema, skill ni asset de OpenMontage dentro de Impulso. El contrato fue definido de manera independiente para la frontera de Impulso. OpenMontage debe permanecer en su checkout externo y fijado al SHA indicado.

Esto documenta una decisión técnica, no una conclusión jurídica sobre AGPL. Antes de usar el piloto con contenido real, distribuir software, operar como servicio o combinar componentes de otra forma, se requiere revisión legal específica.

## Decisión ejecutable

La implementación está en `src/lib/openmontage-handoff/`. Los contratos públicos están en:

- `architecture/schemas/video-brief-v1.schema.json`
- `architecture/schemas/video-result-manifest-v1.schema.json`

El SHA fijado vive también como constante validada. Un manifest con otro SHA falla cerrado.
