import { NextResponse, type NextRequest } from 'next/server';
import { CSRF_COOKIE, SESSION_COOKIE, freshCsrfToken, getProductEntryRuntime } from '@/lib/product-entry';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  try {
    const runtimeValue = await getProductEntryRuntime();
    const session = await runtimeValue.sessions.read(request.cookies.get(SESSION_COOKIE)?.value);
    const csrfToken = request.cookies.get(CSRF_COOKIE)?.value ?? freshCsrfToken();
    const response = NextResponse.json({
      ok: true,
      authenticated: Boolean(session),
      user: session?.user,
      csrfToken,
      providers: {
        localUat: { available: runtimeValue.configuration.localUatAuth, mode: 'EMULADO' },
        firebase: {
          configured: runtimeValue.configuration.firebase.configured,
          mode: runtimeValue.configuration.firebase.configured ? 'REAL' : 'NO_CONFIGURADO',
          publicConfig: runtimeValue.configuration.firebase.configured ? {
            apiKey: runtimeValue.configuration.firebase.apiKey,
            authDomain: runtimeValue.configuration.firebase.authDomain,
            projectId: runtimeValue.configuration.firebase.projectId,
            appId: runtimeValue.configuration.firebase.appId,
          } : undefined,
        },
        drive: {
          configured: runtimeValue.configuration.drive.configured,
          mode: runtimeValue.configuration.drive.configured ? 'REAL' : 'NO_CONFIGURADO',
          clientId: runtimeValue.configuration.drive.configured ? runtimeValue.configuration.drive.clientId : undefined,
          scope: runtimeValue.configuration.drive.scope,
        },
      },
    });
    if (!request.cookies.get(CSRF_COOKIE)?.value) setCsrfCookie(response, csrfToken, request);
    return response;
  } catch {
    return NextResponse.json({ ok: false, error: { code: 'PRODUCT_ENTRY_UNAVAILABLE', message: 'La puerta de producto no está disponible.' } }, { status: 503 });
  }
}
function setCsrfCookie(response: NextResponse, token: string, request: NextRequest) {
  response.cookies.set(CSRF_COOKIE, token, {
    httpOnly: false,
    sameSite: 'strict',
    secure: request.nextUrl.protocol === 'https:',
    path: '/',
    maxAge: 28_800,
  });
}
