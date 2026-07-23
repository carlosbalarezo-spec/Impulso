# Dependencias, proveedores y licencias de video

Inventario verificado el 2026-07-22 para IMP-AG-0003. La revisión legal final de
assets, proveedores y términos comerciales corresponde al operador de IMPULSO.

## Dependencias instaladas

| Componente | Versión | Licencia declarada | Decisión |
| --- | ---: | --- | --- |
| Next.js | 16.2.11 | MIT | Framework existente, actualizado desde 16.2.9 por seguridad. |
| React / React DOM | 19.2.4 | MIT | Sin cambio. |
| Remotion y `@remotion/*` | 4.0.496 exacta | Licencia Remotion de dos niveles | Instalado y aislado tras feature flag y confirmación de elegibilidad. |
| Zod | 4.3.6 exacta | MIT | Versión exigida por el CLI Remotion instalado. |
| FFmpeg / FFprobe | 6.1.1 del host | GPL en el build auditado | Invocado como herramienta del sistema; no se redistribuye un binario en el repo. |
| TypeScript | 5.9.3 | Apache-2.0 | Tooling de desarrollo. |
| ESLint | 9.39.4 | MIT | Tooling de desarrollo. |
| `tsx` | 4.22.4 | MIT | Runner de pruebas TypeScript. |

Todos los paquetes `remotion` y `@remotion/*` se fijan a la misma versión para
evitar incompatibilidades. La licencia incluida permite uso gratuito a personas,
organizaciones sin fines de lucro y empresas elegibles por tamaño; otras
organizaciones necesitan licencia comercial. La aplicación no habilita el
adaptador hasta que el operador confirme su situación con
`IMPULSO_REMOTION_LICENSE_ACK=true`. Referencias: [Remotion en proyectos
existentes](https://www.remotion.dev/docs/brownfield) y [licencia y
precios](https://www.remotion.dev/docs/license/pricing).

## Integraciones evaluadas

### HyperFrames

El repositorio oficial declara Apache-2.0, pero no existía un paquete estable y
versionado `@hyperframes/cli` en npm durante la auditoría. El monorepo no se
clonó ni se ejecutó dinámicamente. Se conserva `CompositionAdapter`, selección
por manifiesto y errores explícitos para activarlo cuando haya distribución,
API y sandbox verificables. Referencia: [repositorio oficial de
HyperFrames](https://github.com/heygen-com/hyperframes).

### video-use

El repositorio oficial declara MIT, pero su distribución es una skill Python
con dependencias de CLI/servicios y no un SDK estable para una aplicación Next.
IMPULSO mantiene la frontera de adaptador y cubre inspección, proxy, trim,
reencuadre, concatenación, mezcla, subtítulos y QA directamente con
FFmpeg/FFprobe. Referencia: [repositorio oficial de
video-use](https://github.com/browser-use/video-use).

### Seedance

Se verificó la página pública del modelo, pero no un contrato oficial estable de
API apto para integrar y probar. Se implementaron el prompt profile, validación,
provenance, interfaz asíncrona, estados de configuración, adaptador de test y
fallback manual. No se realizan llamadas automáticas ni se asume una tarifa.
Referencia: [Seedance 2.0](https://seed.bytedance.com/en/seedance2_0).

### Proveedores externos futuros

Todo proveedor debe implementar `VideoGenerationAdapter`, declarar capacidades,
validar configuración, persistir referencia externa, soportar polling y devolver
un `AssetReference` validado. Antes de habilitarlo se requiere:

1. contrato oficial versionado y términos/licencia aprobados;
2. allowlist de endpoint, timeouts, reintentos e idempotencia;
3. gestión de secretos fuera del repositorio;
4. pricing con fuente y fecha, más límite por proyecto;
5. test adapter y pruebas de fallos/cancelación;
6. validación FFprobe, checksum, procedencia, derechos y disclosure al importar.

## Auditoría de seguridad de dependencias

Baseline: 5 hallazgos (`4 high`, `1 moderate`). Se actualizó Next.js y
`eslint-config-next` de 16.2.9 a 16.2.11 y `npm audit fix` actualizó
`brace-expansion` y `js-yaml`. Resultado: 3 registros agregados por npm (`2
high`, `1 moderate`) originados en dependencias fijadas por Next 16.2.11:

- `sharp <0.35.0`: advisory de libvips heredado;
- `postcss <8.5.10`: advisory de stringify CSS;
- `next`: registro agregado porque depende de los dos anteriores.

`npm audit` propone Next 9.3.3 como “fix”, una degradación mayor e incompatible,
por lo que se rechazó. Tampoco se forzaron overrides fuera de los rangos
soportados por Next. Debe actualizarse al siguiente parche oficial compatible
que incorpore `sharp >=0.35.0` y `postcss >=8.5.10`, seguido de regresión completa.

No hay credenciales ni binarios de terceros incorporados al repositorio. Los dos
MP4 bajo `docs/video/evidence` son renders sintéticos propios de la prueba E2E.
