# ADR-007 — Entrada, identidad, repositorios y profundidad radial

Status: partially superseded by ADR-008 on 2026-08-11. Authentication,
membership, PostgreSQL authority and repository decisions remain accepted; the
radial presentation decision is superseded.

Estado: aceptada, 2026-08-10.

Se adopta PostgreSQL como autoridad operacional y un puerto de identidad cuyo primer adaptador es Firebase Authentication. La sesión de aplicación permanece separada del token Firebase. Las membresías, no el proveedor externo, determinan acceso a un Impulse.

Se adoptan políticas `LOCAL`, `DRIVE` y `HYBRID` mediante puertos de réplica. Los handles locales viven en IndexedDB; los tokens Drive viven en memoria. Los manifiestos portables usan stable IDs y SHA-256. Un conflicto preserva versiones y exige resolución explícita.

El radial se modela como estado navegable, no como comando: foco y profundidad son URL/UI. La representación gráfica muestra como máximo el nivel activo y su padre inmediato; la ruta completa se mantiene semánticamente en el breadcrumb. Esta decisión protege la lectura de profundidad y permite back/deep links sin contaminar el grafo.
