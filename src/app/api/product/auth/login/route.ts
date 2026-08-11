import { NextResponse, type NextRequest } from 'next/server';
import { GraphKernelError } from '@/lib/graph-kernel';
import {
  ACTIVE_IMPULSE_COOKIE,
  CSRF_COOKIE,
  FirebaseIdentityVerifier,
  LocalUatIdentityVerifier,
  SESSION_COOKIE,
  getProductEntryRuntime,
} from '@/lib/product-entry';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    assertOrigin(request);
    const csrfCookie = request.cookies.get(CSRF_COOKIE)?.value;
    if (!csrfCookie || request.headers.get('x-impulso-csrf') !== csrfCookie) {
      throw new GraphKernelError('CSRF_VALIDATION_FAILED', 'The CSRF token is missing or invalid');
    }
    const body = await request.json() as { provider?: unknown; idToken?: unknown };
    const runtimeValue = await getProductEntryRuntime();
    const verifier = body.provider === 'local-uat'
      ? new LocalUatIdentityVerifier(runtimeValue.configuration)
      : body.provider === 'firebase'
        ? new FirebaseIdentityVerifier(runtimeValue.configuration)
        : undefined;
    if (!verifier) throw new GraphKernelError('AUTH_PROVIDER_UNAVAILABLE', 'Unknown authentication provider');
    const identity = await verifier.verify(typeof body.idToken === 'string' ? body.idToken : undefined);
    const created = await runtimeValue.sessions.create(identity);
    const response = NextResponse.json({ ok: true, user: created.session.user, csrfToken: created.session.csrfToken });
    const secure = request.nextUrl.protocol === 'https:' || runtimeValue.configuration.mode === 'production';
    response.cookies.set(SESSION_COOKIE, created.token, { httpOnly: true, sameSite: 'strict', secure, path: '/', maxAge: runtimeValue.configuration.sessionTtlSeconds });
    response.cookies.set(CSRF_COOKIE, created.session.csrfToken, { httpOnly: false, sameSite: 'strict', secure, path: '/', maxAge: runtimeValue.configuration.sessionTtlSeconds });
    response.cookies.delete(ACTIVE_IMPULSE_COOKIE);
    return response;
  } catch (error) {
    const safe = error instanceof GraphKernelError ? error : new GraphKernelError('LOGIN_FAILED', 'Login failed safely');
    return NextResponse.json({ ok: false, error: { code: safe.code, message: safe.message } }, { status: safe.code.includes('CSRF') ? 403 : 401 });
  }
}

function assertOrigin(request: NextRequest) {
  const origin = request.headers.get('origin');
  const requestHost = request.headers.get('forwarded')?.match(/host=([^;,]+)/i)?.[1]?.replaceAll('"', '')
    ?? request.headers.get('x-forwarded-host')
    ?? request.headers.get('host');
  if (!origin || !requestHost || new URL(origin).host !== requestHost) {
    throw new GraphKernelError('ORIGIN_VALIDATION_FAILED', 'The request origin is not allowed');
  }
}
