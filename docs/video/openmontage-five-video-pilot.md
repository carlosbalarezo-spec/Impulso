# Matriz del piloto comparativo de cinco videos

## Preparación, no ejecución

Este documento prepara la evaluación; no autoriza costos ni llamadas reales. Selecciona cinco `ScriptVersion` ya aprobados que cubran diversidad de duración, densidad factual y tratamiento visual. Ningún proveedor recibe credenciales de otro.

| Caso | Tipo de guion | Baseline Impulso | Chatcut/Lucy si operativo | OpenMontage `hybrid` | Estado |
|---|---|---|---|---|---|
| P-01 | Una afirmación, 30–45 s, gráfico simple | Pendiente | Pendiente / N-A documentado | Pendiente | No ejecutado |
| P-02 | Dos fuentes, citas visibles, 45–60 s | Pendiente | Pendiente / N-A documentado | Pendiente | No ejecutado |
| P-03 | Contrapunto y cambio de ritmo | Pendiente | Pendiente / N-A documentado | Pendiente | No ejecutado |
| P-04 | Mayor densidad de cifras/nombres | Pendiente | Pendiente / N-A documentado | Pendiente | No ejecutado |
| P-05 | Voz y subtítulos exigentes, 60–90 s | Pendiente | Pendiente / N-A documentado | Pendiente | No ejecutado |

Usa el mismo guion, duración, formato, rúbrica y panel de revisión para todos los brazos. Registra versiones y configuración; no permitas corrección silenciosa entre proveedores.

## Rúbrica por resultado

| Métrica | Medición |
|---|---|
| Fidelidad factual | Conteo de alteraciones en nombres, fechas, cifras, citas y conclusiones; objetivo 0. |
| Respeto literal del guion | Diferencia normalizada entre transcript/subtítulos y guion; objetivo 100 %. |
| Calidad visual | Promedio humano 1–5 con criterios predefinidos. |
| Voz y subtítulos | Naturalidad, pronunciación, sincronía y legibilidad, 1–5. |
| Consistencia de marca | Tokens presentes y evaluación humana 1–5. |
| Procedencia y derechos | Porcentaje de activos con origen, licencia, transformación y evidencia; objetivo 100 %. |
| Intervención humana | Minutos de operación y corrección por video. |
| Tiempo total | Minutos desde brief hasta paquete importable. |
| Costo real | USD reconciliado; máximo USD 2 por video. |
| Tasa de fallos | Intentos fallidos / intentos totales. |
| Activos regenerados | Activos regenerados / activos totales. |
| Calidad percibida | Decisión ciega del panel y comentario estructurado. |

Registra también renderer, proveedor/modelo, warnings, degradaciones y versión exacta de cada alternativa.

## Reglas de decisión

### Adoptar OpenMontage detrás del adaptador

Solo si los cinco casos cumplen:

- cero alteraciones factuales o de conclusión;
- transcript y captions alineados al 100 % con el guion aprobado;
- 100 % de activos con procedencia y derechos aceptables;
- cinco de cinco videos pasan integridad y al menos cuatro de cinco pasan QA al primer intento;
- ningún incidente crítico de seguridad, licencia o publicación;
- costo por video ≤ USD 2;
- calidad humana media ≥ 4/5 y superior al baseline por al menos 0.5 puntos, o igual calidad con reducción ≥ 25 % de intervención humana;
- mediana de tiempo total e intervención no peor que 125 % del mejor baseline operativo.

### Rechazar como motor

Si ocurre cualquiera:

- una alteración factual no detectada antes de revisión final;
- material sin derechos o procedencia no reconstruible;
- intento de publicación, transferencia de secretos o acceso a datos de Impulso;
- más de un fallo técnico no recuperable en cinco casos;
- incumplimiento del límite de costo sin aprobación;
- calidad media < 3/5 o peor que el baseline sin ahorro operativo material.

### Extraer solo patrones

Si la calidad/operación no justifica adopción pero funcionan bien componentes aislados, conservar únicamente patrones independientes: `VideoBrief`, gates de escena/activos, manifiesto de procedencia, presupuesto, QA FFprobe y paquete de exportación. No copiar código AGPL; implementar o adquirir componentes con revisión técnica y legal propia.

## Recomendación

Ejecutar primero P-01 sin proveedor pagado para validar ergonomía del handoff. Después, con revisión legal y BYOK aprobado, ejecutar los cinco en orden y detener el piloto ante cualquier criterio de rechazo crítico. Mantener baseline, Chatcut y Lucy intactos hasta cerrar la matriz.
