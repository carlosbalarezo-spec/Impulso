# IMP-CX-0005 — Especificación del gate de entrada

Estado: implementado para UAT local; Firebase y Drive reales quedan `NO CONFIGURADO` hasta aportar configuración externa.

## Autoridades y límites

PostgreSQL es la única autoridad para `User`, membresías, Impulses, perfiles, grafos, versiones, estados y `ReviewTask`. Firebase Authentication es un adaptador de identidad: un token válido se verifica en servidor y se vincula a un `User` interno estable; Firebase no persiste dominio. La sesión de IMPULSO es opaca, expirable y revocable, y usa cookie `HttpOnly`, `SameSite=Strict` y `Secure` en HTTPS/producción. Cada mutación exige validación CSRF y autorización de membresía en servidor.

La jerarquía autorizada es `User → Membership → Impulse → Profile(s)`. `Mis Impulsos` solo consulta membresías activas del User autenticado. La madurez se deriva del documento graph-first (perfil, turnos e `IdentityVersion`), nunca de un campo editable.

El adaptador `local-uat` está restringido por configuración a modo `development`, exige el tenant sintético `UAT-CALI-20260810` y no puede activarse en producción. No usa contraseña ni pretende ser Firebase.

## Compatibilidad heredada

La migración 0012 crea un contenedor `UNCLAIMED` para “Dato contra relato”, sin Membership. El procedimiento de reclamación queda en estado `pending_owner_verification` con el hash durable v1; requiere autenticación del propietario y una comprobación humana fuera de banda antes de crear una Membership. Ningún login Google reclama datos por coincidencia de email o nombre.

## Repositorios de archivos

Cada Impulse declara `LOCAL`, `DRIVE` o `HYBRID`. El adaptador local requiere una elección consciente mediante File System Access API, conserva el handle estructurado en IndexedDB y revalida el permiso. Crea `IMPULSO/<ImpulseId>` con `assets`, `sources`, `evidence`, `editorial-packages`, `approved-scripts`, `production-packages`, `media-versions` y `snapshots`, además de un manifiesto portable.

Drive usa consentimiento OAuth separado con `drive.file`; el token de acceso permanece solo en memoria. Conectar o reconectar carga Google Identity Services únicamente tras la acción explícita del usuario, verifica `IMPULSO/<ImpulseId>` y solo entonces actualiza el estado autorizado en PostgreSQL; revocar elimina el token de la sesión y marca la réplica desconectada. Cuando falta configuración se presenta `NO CONFIGURADO`. En Hybrid, checksums y stable IDs hacen la copia idempotente y reanudable. Una diferencia de checksum conserva ambas entradas y produce `REQUIERE_REVISION`; ningún algoritmo aplica “última escritura gana”. El estado se marca verificado únicamente después de leer/verificar el destino.

Los snapshots son exportaciones para portabilidad/recuperación. Nunca sustituyen el estado operacional PostgreSQL.

## Destino de entrada vigente

IMP-CX-0006 conserva las decisiones de autenticación, membresía y repositorios de
este gate, pero sustituye la presentación radial. Al abrir un Impulse con una
IdentityVersion mínima aprobada, el destino habitual es el workspace editorial.
Un Impulse sin Profile o sin identidad mínima aprobada entra al onboarding
lineal. El catálogo sigue disponible para cambiar de Impulse, pero no es el home
recurrente. Identidad queda en **“Identidad y configuración”** como superficie
secundaria.

El estado radial histórico (`ring`, `inspect`, `focus`) no forma parte del
producto activo ni se conserva como alternativa. Git y ADR-007 retienen la
evidencia histórica.
