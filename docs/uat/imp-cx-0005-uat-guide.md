# UAT personal — IMP-CX-0005

Estado: `UAT_READY`; aceptación de producto pendiente. Fase 6 no iniciada.

URL: `http://127.0.0.1:3101/`

## Acceso

1. Abrir la URL y pulsar **Entrar a UAT-CALI-20260810**.
2. Confirmar que la primera pantalla autenticada sea **Mis Impulsos**.
3. El adaptador de entrada es `local-uat` **EMULADO**, exclusivo de desarrollo. Firebase real está `NO CONFIGURADO`.

## Recorrido

1. Comprobar la tarjeta `UAT-CALI-20260810`: un perfil, madurez derivada y política `LOCAL`.
2. Crear otro Impulse sintético con nombre propio y `LOCAL`.
3. Abrirlo; debe mostrar el estado vacío sin heredar perfiles del otro Impulse.
4. Volver a Mis Impulsos y abrir `UAT-CALI-20260810`.
5. En el radial, usar flechas o swipe: el foco cambia a las 3 en punto sin descender ni mutar el dominio.
6. Abrir `Identidad → Propósito`: Identidad queda como arco parcial inmediato.
7. Abrir `Visión`: Propósito queda como único arco parcial, Identidad solo en breadcrumb y el detalle se abre sin anillo vacío.
8. Usar Atrás del navegador: se restaura el anillo Propósito y el foco previo en Visión.
9. En móvil, comprobar el detalle como bottom sheet y el fondo desenfocado/de-enfatizado.
10. Cambiar un Impulse sintético a `DRIVE`: debe persistir la política y mostrar `Google Drive: NO CONFIGURADO`. Con configuración externa, la misma tarjeta habilita **Conectar / reconectar Drive** y **Revocar Drive**; el estado solo cambia a conectado después de verificar la carpeta estable.
11. Recargar: sesión, catálogo, política y deep link deben restaurarse.
12. La acción **Conectar carpeta** solicita una carpeta elegida conscientemente; al reabrir, **Revalidar** informa `CONECTADO` o `REQUIERE RECONEXIÓN`.

## Clasificación honesta

| Superficie | Estado |
|---|---|
| PostgreSQL, sesión, User/Membership/Impulse/Profile, catálogo y aislamiento | real y mutable en UAT sintético |
| Perfil UAT, anamnesis, radial y flujos Fases 3–5 | real y mutable dentro del tenant UAT |
| “Dato contra relato” | real, preservado, `UNCLAIMED`; no accesible a una identidad arbitraria |
| `UAT-CALI-20260810` y `UAT-CX5-BROWSER-20260810` | sintéticos |
| Login `local-uat` | emulado, solo desarrollo |
| Firebase Google/email | adaptador real implementado, `NO CONFIGURADO` |
| Google Drive | adaptador real implementado, incluido conectar/reconectar/revocar; `NO CONFIGURADO`; consentimiento separado |
| File System Access API | real si el navegador la soporta y el usuario concede carpeta |
| Proveedores externos, publicación, métricas y aprendizaje | no disponibles; Fase 6 no iniciada |

## Integridad protegida

El smoke de solo lectura debe mantener: IdentityVersion v1; 3 turnos; 8 evidencias; 8 hipótesis; 11 gaps; 0 contradicciones activas; hash `b3b836cd41b3f8642036ff2ff8650e0239efa7b6fa99d81d2c3120cec6b84910`; `updatedAt` `2026-08-06T01:58:34.434Z`.

## Evidencia técnica pre-UAT

- 649/649 comprobaciones de dominio, workflow, API/UI, radial, vídeo y migración.
- 65/65 comprobaciones contra PostgreSQL 17.10, incluidos esquema limpio, repetición idempotente, aislamiento y estado Drive autorizado.
- TypeScript, ESLint global/específico y build de producción Next.js 16.3.0 en verde.
- Validadores 0001–0012, escaneos sensibles y `git diff --check` en verde.
- QA funcional/visual realizado en 1440×1000, 390×844 y 320×800; aceptación personal todavía pendiente.

## Reporte de incidencias

Indicar: paso, resultado esperado, resultado observado y captura opcional. Añadir viewport (`1440×1000`, `390×844` o `320×800`) y si ocurrió después de recargar o usar Atrás.
