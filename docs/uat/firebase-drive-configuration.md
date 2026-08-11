# Configuración externa de Firebase y Google Drive

## Firebase Authentication

1. Crear un proyecto Firebase y registrar una aplicación Web.
2. En Authentication habilitar **Google** y **Email/Password**.
3. Autorizar el dominio usado. Para UAT local: `127.0.0.1` y `localhost` según permita la consola.
4. Configurar estas variables públicas (no son secretos): `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_APP_ID`.
5. Para la verificación Admin, usar Application Default Credentials con `FIREBASE_USE_APPLICATION_DEFAULT_CREDENTIALS=true`, o secretos `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`. No añadirlos a Git ni a `NEXT_PUBLIC_*`.
6. Reiniciar la aplicación y verificar que la UI cambie de `NO CONFIGURADO` a `REAL`; probar login, logout y token revocado sin imprimir tokens.

Firebase Web usa el flujo propio del SDK; no requiere un redirect URI manual para popup. Si se elige redirect, la URI local exacta es `http://127.0.0.1:3101/` y debe estar autorizada en el proyecto.

## Google Drive

1. En Google Cloud habilitar Google Drive API en el proyecto autorizado.
2. Crear un OAuth Client ID tipo **Web application**.
3. Añadir origen JavaScript `http://127.0.0.1:3101`. El modelo token-client no necesita redirect URI; si la consola exige uno para otro flujo, no reutilizarlo sin cambiar el adaptador.
4. Configurar la variable pública `NEXT_PUBLIC_GOOGLE_DRIVE_CLIENT_ID`.
5. Scope único: `https://www.googleapis.com/auth/drive.file`.
6. El usuario pulsa conectar Drive después del login. Verificar en una cuenta sintética que se crea `IMPULSO/<ImpulseId>` y después revocar. No registrar ni persistir el access token.

El consentimiento Drive es independiente de Firebase/Google Sign-In. La configuración externa no es necesaria para el UAT local de catálogo, membresía, PostgreSQL, LOCAL o radial.
