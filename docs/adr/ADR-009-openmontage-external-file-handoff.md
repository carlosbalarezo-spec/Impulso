# ADR-009: OpenMontage como handoff externo por archivos

- Estado: aceptado para el spike `IMP-VID-0001`
- Fecha: 2026-08-26
- Alcance: Fase 5, producción y QA; no habilita Fase 6 ni publicación

## Contexto

Impulso gobierna el ciclo editorial mediante Graph Kernel, versiones inmutables y `ReviewTask`. OpenMontage fue inspeccionado en el commit exacto `cd9f3c1f03368be87b140af494914b8ee4e3c7a4`, sin tags apuntando al commit. Su arquitectura declara que el asistente de programación es el orquestador y que no existe un orquestador Python de runtime. `setup.py` publica la versión `0.1.0`, pero no declara `console_scripts` ni otro entrypoint capaz de ejecutar el pipeline completo de manera headless.

El pipeline `hybrid` tiene componentes útiles: planificación, gates, activos, composición, presupuesto predeterminado de USD 2 y validación por FFprobe. También conserva una etapa `publish`, que no debe cruzar la frontera de Impulso. Los defectos abiertos [#542](https://github.com/calesthio/OpenMontage/issues/542) y [#528](https://github.com/calesthio/OpenMontage/issues/528) impiden confiar respectivamente en el preflight de proveedores y en el framerate declarado por composición.

OpenMontage usa AGPL-3.0. Separar procesos y archivos reduce acoplamiento, pero no sustituye una evaluación jurídica.

## Decisión

Se adopta un adaptador propio `openmontage-file-handoff/v1`:

1. Un `ProductionRunRecord` existente funciona como `VideoJob`; no se crea una segunda máquina de estados.
2. Solo un `ScriptVersion` aprobado e íntegro crea el trabajo.
3. Después de aprobar el plan, Impulso exporta un `VideoBrief v1` determinista.
4. OpenMontage se instala y ejecuta externamente, fijado al SHA inspeccionado y sin acceso a la base de datos ni a las credenciales de Impulso.
5. Impulso importa un `VideoResultManifest v1` y cinco artefactos obligatorios.
6. Impulso recalcula hash y tamaño, bloquea rutas inseguras, valida contenido, inspecciona MP4 y miniatura con FFprobe y reanuda el `ReviewTask` canónico.
7. El resultado queda en `awaiting_final_review`, equivalente a `ready_for_editorial_review`. Solo otro `ReviewTask` puede aprobarlo.
8. No existe endpoint ni adaptador de publicación.

OpenMontage permanece fuera del repositorio: sin submodule, subtree, vendoring ni copia de código AGPL.

## Flujo

```mermaid
flowchart TD
  A["ScriptVersion aprobado"] --> B["ProductionRun + plan"]
  B --> C{"ReviewTask de plan"}
  C -->|aprobar| D["VideoBrief v1"]
  D --> E["OpenMontage externo · SHA fijo"]
  E --> F["VideoResultManifest + artefactos"]
  F --> G["Integridad + FFprobe + QA Impulso"]
  G --> H{"ReviewTask final"}
  H -->|aprobar| I["ApprovedMediaVersion"]
  H -->|rechazar| J["Rechazado"]
```

La transición termina dentro de Fase 5. `ApprovedMediaVersion` no significa publicado.

## Consecuencias

Positivas:

- Impulso conserva autoridad sobre hechos, guion, costos, procedencia, QA y decisiones humanas.
- La integración es reversible y reemplazable por Chatcut, Lucy u otro proveedor.
- No se finge una API estable inexistente.
- El defecto de framerate se mitiga verificando el archivo real de forma independiente.

Costos y límites:

- El traspaso es manual y requiere seis archivos en la importación.
- La ejecución real de OpenMontage todavía depende de un asistente externo y de proveedores configurados fuera de Impulso.
- La revisión jurídica de AGPL sigue pendiente antes de un piloto real o uso comercial.
- El spike prueba validez técnica, no calidad editorial o audiovisual percibida.

## Alternativas descartadas

- Incorporar OpenMontage al monorepo: viola la frontera requerida y aumenta riesgo de licencia/acoplamiento.
- Submodule o subtree: mantiene acoplamiento operativo y no resuelve la falta de interfaz headless.
- Invocar scripts internos como API: esos scripts son herramientas parciales, no un contrato estable del pipeline.
- Reemplazar video actual, Chatcut o Lucy: no existe evidencia comparativa para hacerlo.
