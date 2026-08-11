import { NextResponse, type NextRequest } from 'next/server';
import { ACTIVE_IMPULSE_COOKIE, CSRF_COOKIE, SESSION_COOKIE, getProductEntryRuntime } from '@/lib/product-entry';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  const runtimeValue = await getProductEntryRuntime();
  const csrf = request.cookies.get(CSRF_COOKIE)?.value;
  if (!csrf || request.headers.get('x-impulso-csrf') !== csrf) {
    return NextResponse.json({ ok: false, error: { code: 'CSRF_VALIDATION_FAILED', message: 'Solicitud no autorizada.' } }, { status: 403 });
  }
  await runtimeValue.sessions.assertCsrf(request.cookies.get(SESSION_COOKIE)?.value, csrf);
  await runtimeValue.sessions.revoke(request.cookies.get(SESSION_COOKIE)?.value);
  const response = NextResponse.json({ ok: true });
  response.cookies.delete(SESSION_COOKIE);
  response.cookies.delete(CSRF_COOKIE);
  response.cookies.delete(ACTIVE_IMPULSE_COOKIE);
  return response;
}
