# Matriz de requisitos — IMP-CX-0005

| Requisito | Implementación | Evidencia |
|---|---|---|
| Puerto neutral + Firebase | `product-entry/auth.ts`, SDK Web/Admin | `product_entry_gate_tests`, TypeScript, build |
| Google y email/password | login UI + Firebase Web SDK | boundary tests; queda `NO CONFIGURADO` sin consola externa |
| Sesión/expiración/logout/revocación/CSRF | `impulso_auth_sessions` + rutas auth | unitarias + PostgreSQL + smoke HTTP |
| User/Membership/Impulse/Profile | migración 0012 + aplicación/catálogo | PostgreSQL e aislamiento negativo |
| Madurez graph-first | lectura de documentos autoritativos | tests de catálogo |
| Dato contra relato intacto | contenedor `UNCLAIMED`, claim pendiente, sin Membership | smoke de huella protegida |
| UAT-CALI aislado | User/identity/membership sintéticos explícitos | smoke HTTP + PostgreSQL |
| LOCAL | File System Access API + IndexedDB + revalidación | boundary/QA |
| DRIVE | OAuth separado, `drive.file`, token en memoria; conectar/reconectar/revocar; estado posterior a verificación | contract + PostgreSQL tests; `NO CONFIGURADO` sin credenciales |
| HYBRID | stable IDs, SHA-256, checkpoint y conflicto explícito | unitarias de sincronización |
| Radial por capas | URL state + geometría + arco inmediato | radial unit/UI/QA |
| Camino angular corto | `shortestAngularDelta` | radial unit tests |
| Sin comandos al navegar | efectos `navigate`/`inspect` únicamente | radial/domain boundary tests |
| Responsive/accesible | CSS, teclado, pointer/touch, reduced motion | lint/build/QA 1440, 390, 320 |
| Migraciones 0001–0012 | migrador canónico | limpia, repetida y actualizada |
