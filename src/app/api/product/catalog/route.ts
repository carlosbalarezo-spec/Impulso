import { NextResponse, type NextRequest } from 'next/server';
import { GraphKernelError } from '@/lib/graph-kernel';
import { ACTIVE_IMPULSE_COOKIE, CSRF_COOKIE, SESSION_COOKIE, getProductEntryRuntime, type FilePolicy } from '@/lib/product-entry';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  try {
    const runtimeValue = await getProductEntryRuntime();
    const session = await runtimeValue.sessions.read(request.cookies.get(SESSION_COOKIE)?.value);
    if (!session) throw new GraphKernelError('AUTHENTICATED_SESSION_REQUIRED', 'Inicia sesión para ver Mis Impulsos');
    return NextResponse.json({ ok: true, user: session.user, impulses: await runtimeValue.application.list(session.user.id) });
  } catch (error) { return failure(error); }
}

export async function POST(request: NextRequest) {
  try {
    const runtimeValue = await getProductEntryRuntime();
    const csrf = request.cookies.get(CSRF_COOKIE)?.value;
    if (!csrf || csrf !== request.headers.get('x-impulso-csrf')) throw new GraphKernelError('CSRF_VALIDATION_FAILED', 'CSRF validation failed');
    const session = await runtimeValue.sessions.assertCsrf(request.cookies.get(SESSION_COOKIE)?.value, csrf);
    const body = await request.json() as Record<string, unknown>;
    const action = text(body.action);
    let selectedImpulseId: string | undefined;
    if (action === 'create') {
      selectedImpulseId = await runtimeValue.application.create(session.user, {
        name: text(body.name),
        description: typeof body.description === 'string' ? body.description : undefined,
        filePolicy: filePolicy(body.filePolicy),
      });
    } else if (action === 'update') {
      const impulseId = text(body.impulseId);
      await runtimeValue.application.update(session.user.id, impulseId, {
        name: typeof body.name === 'string' ? body.name : undefined,
        description: typeof body.description === 'string' ? body.description : undefined,
        filePolicy: body.filePolicy === undefined ? undefined : filePolicy(body.filePolicy),
      });
    } else if (action === 'select') {
      selectedImpulseId = text(body.impulseId);
      await runtimeValue.application.assertRole(session.user.id, selectedImpulseId, ['owner', 'editor', 'reviewer', 'viewer']);
    } else if (action === 'local_state') {
      await runtimeValue.application.markLocalState(session.user.id, text(body.impulseId), body.state === 'CONECTADO' ? 'CONECTADO' : 'REQUIERE_RECONEXION');
    } else if (action === 'drive_state') {
      await runtimeValue.application.markDriveState(session.user.id, text(body.impulseId), driveState(body.state));
    } else {
      throw new GraphKernelError('PRODUCT_ACTION_NOT_ALLOWED', 'Unknown catalog action');
    }
    const response = NextResponse.json({ ok: true, selectedImpulseId, impulses: await runtimeValue.application.list(session.user.id) });
    if (selectedImpulseId) response.cookies.set(ACTIVE_IMPULSE_COOKIE, selectedImpulseId, { httpOnly: true, sameSite: 'strict', secure: request.nextUrl.protocol === 'https:', path: '/', maxAge: 28_800 });
    return response;
  } catch (error) { return failure(error); }
}

function text(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new GraphKernelError('INVALID_PRODUCT_INPUT', 'A required text field is missing');
  return value.trim();
}
function filePolicy(value: unknown): FilePolicy {
  if (value !== 'LOCAL' && value !== 'DRIVE' && value !== 'HYBRID') throw new GraphKernelError('INVALID_PRODUCT_INPUT', 'Invalid file policy');
  return value;
}
function driveState(value: unknown): 'CONECTADO' | 'DESCONECTADO' | 'REQUIERE_RECONEXION' {
  if (value !== 'CONECTADO' && value !== 'DESCONECTADO' && value !== 'REQUIERE_RECONEXION') {
    throw new GraphKernelError('INVALID_PRODUCT_INPUT', 'Invalid Drive state');
  }
  return value;
}
function failure(error: unknown) {
  const safe = error instanceof GraphKernelError ? error : new GraphKernelError('PRODUCT_REQUEST_FAILED', 'The request failed safely');
  const status = safe.code.includes('AUTHENTICATED') ? 401 : safe.code.includes('ACCESS') || safe.code.includes('CSRF') ? 403 : 400;
  return NextResponse.json({ ok: false, error: { code: safe.code, message: safe.message } }, { status });
}
