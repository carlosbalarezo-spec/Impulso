# Product Brief — IMPULSO

## 1. Visión del producto

IMPULSO es un sistema operativo editorial supervisado, secuencial y
semiautomatizado para creadores que producen contenido audiovisual recurrente.
Su punto de partida habitual es una pregunta concreta:

> ¿Qué vamos a publicar hoy?

El producto ayuda a convertir señales y fuentes reales en candidatos
editoriales, evidencia trazable, guiones revisados, paquetes de producción,
publicaciones verificables y aprendizaje medido. La automatización prepara,
ordena y propone; una persona conserva la autoridad sobre fuentes, claims,
decisiones editoriales, aprobaciones de producción y publicación.

## 2. Modelo de producto

IMPULSO tiene tres capas:

1. **Configuración e identidad.** Onboarding ocasional para definir propósito,
   audiencia, voz, posicionamiento, principios, límites e identidad visual. Se
   completa normalmente una vez por Profile y se reabre solo ante evidencia
   analítica sostenida de desajuste y una decisión humana explícita.
2. **Operaciones editoriales.** Núcleo recurrente: monitoreo → candidatos →
   evidencia → guiones → producción → publicación.
3. **Bucle de aprendizaje.** Ingesta de resultados, comparación con objetivos y
   ajustes del siguiente ciclo. La reconsideración de identidad es una salida
   excepcional, no el destino normal de la analítica.

La interfaz circular/radial fue retirada como dirección de producto. La
información se organiza mediante navegación convencional, colas, fichas,
estados y acciones siguientes. Git y los informes históricos conservan la
evidencia del experimento; el producto activo no conserva una vista radial
alternativa.

## 3. Flujo operativo y autoridades humanas

1. **Radar:** registrar o ingerir fuentes con procedencia honesta.
2. **Candidatos:** puntuar relevancia y riesgo sin presentar inferencias como
   hechos.
3. **Evidencia:** corroborar claims y mantener citas habladas y en pantalla.
4. **Guiones:** preparar una nota y un guion; revisión editorial y de guion son
   `ReviewTask` humanas.
5. **Producción:** adaptar a cada plataforma, reunir assets, ejecutar QA y
   obtener aprobación humana final.
6. **Publicación:** exportar o publicar únicamente desde un paquete aprobado;
   los conectores no disponibles deben mostrarse como tales.
7. **Analítica:** ingerir métricas verificables, comparar resultados y proponer
   el siguiente experimento editorial.

El sistema puede automatizar ingestión autorizada, clasificación, scoring,
preparación de borradores, validaciones y proyecciones. No puede elevar la
confianza de una fuente, aprobar un claim, aprobar un guion o pieza, publicar,
ni cambiar la identidad activa sin el rol humano y la puerta correspondiente.

## 4. Estados separados

- **Contenido:** registrado, candidato, avanzado, rechazado o cancelado.
- **Evidencia:** no verificada, fuente única, corroborada o controvertida.
- **Producción:** planificada, con assets, renderizada, en QA o aprobada.
- **Publicación:** no preparada, exportable, programada, publicada o fallida.
- **Analítica:** pendiente, ingerida, normalizada, revisada o convertida en
  aprendizaje aprobado.

Un estado de una capa nunca implica automáticamente el de otra. En particular,
un candidato avanzado no es un guion aprobado y una pieza aprobada no es una
publicación confirmada.

## 5. Arquitectura y persistencia

PostgreSQL es la autoridad operacional. Los grafos versionados controlan
transiciones, eventos, checkpoints, idempotencia y `ReviewTask`; las interfaces
Next.js exponen proyecciones y comandos permitidos, no estados editables. Los
repositorios de archivos locales o Drive son réplicas de artefactos y nunca
sustituyen la autoridad operacional.

Los datos de Profile e IdentityVersion existentes permanecen válidos. El perfil
aprobado **“Dato contra relato”**, su historia de entrevista, evidencia,
relaciones y hash no se regeneran ni se usan como fixture.

## 6. Primer corte vertical medible

El primer corte del realineamiento es operativo: desde un Profile elegible, una
persona registra un candidato con fuente y evidencia reales, lo recupera tras
recargar, inspecciona su estado y procedencia, y lo avanza o rechaza mediante la
primera decisión editorial humana durable. Los estados posteriores se muestran
solo cuando están implementados o como próximos con su prerrequisito explícito.

El corte siguiente parte de un candidato avanzado y termina con un paquete de
publicación exportable por plataforma, aprobado y listo para recibir un
resultado medido; no incluye más refinamiento de identidad.
