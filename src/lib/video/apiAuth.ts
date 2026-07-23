import { createHash, timingSafeEqual } from 'node:crypto';

export type VideoApiRole = 'viewer' | 'editor' | 'approver' | 'admin' | 'orchestrator';

export interface VideoApiActor {
  type: 'user' | 'process';
  id: string;
  role: VideoApiRole;
}

interface VideoApiCredential extends VideoApiActor {
  token: string;
}

export class VideoApiAuthError extends Error {
  constructor(
    public readonly code: 'AUTH_CONFIGURATION_REQUIRED' | 'UNAUTHORIZED' | 'FORBIDDEN',
    message: string,
    public readonly status: 401 | 403 | 503,
  ) {
    super(message);
    this.name = 'VideoApiAuthError';
  }
}

const ROLE_VALUES = new Set<VideoApiRole>([
  'viewer', 'editor', 'approver', 'admin', 'orchestrator',
]);
const ACTOR_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9@._-]{0,127}$/;

function tokenDigest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

function parseConfiguredCredentials(
  environment: Readonly<Record<string, string | undefined>>,
): VideoApiCredential[] {
  const credentials: VideoApiCredential[] = [];
  const serialized = environment.IMPULSO_VIDEO_API_CREDENTIALS?.trim();
  if (serialized) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(serialized) as unknown;
    } catch {
      return [];
    }
    if (!Array.isArray(parsed) || parsed.length < 1 || parsed.length > 50) return [];
    for (const value of parsed) {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) return [];
      const candidate = value as Record<string, unknown>;
      if (
        typeof candidate.token !== 'string' || candidate.token.length < 32 ||
        typeof candidate.role !== 'string' || !ROLE_VALUES.has(candidate.role as VideoApiRole) ||
        typeof candidate.id !== 'string' || !ACTOR_ID_PATTERN.test(candidate.id)
      ) return [];
      const role = candidate.role as VideoApiRole;
      credentials.push({
        token: candidate.token,
        role,
        id: candidate.id,
        type: role === 'orchestrator' ? 'process' : 'user',
      });
    }
  }
  const administratorToken = environment.IMPULSO_VIDEO_API_TOKEN?.trim();
  if (administratorToken && administratorToken.length >= 32) {
    credentials.push({
      token: administratorToken,
      role: 'admin',
      id: 'video-api-admin',
      type: 'user',
    });
  }
  return credentials;
}

export function isVideoApiAuthenticationConfigured(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return parseConfiguredCredentials(environment).length > 0;
}

export function authorizeVideoRequest(
  request: Request,
  allowedRoles: readonly VideoApiRole[],
  environment: Readonly<Record<string, string | undefined>> = process.env,
): VideoApiActor {
  const credentials = parseConfiguredCredentials(environment);
  if (credentials.length === 0) {
    throw new VideoApiAuthError(
      'AUTH_CONFIGURATION_REQUIRED',
      'Video API authentication is not configured',
      503,
    );
  }
  const authorization = request.headers.get('authorization') ?? '';
  const match = /^Bearer ([^\s]+)$/.exec(authorization);
  const credential = match
    ? credentials.find((candidate) =>
        timingSafeEqual(tokenDigest(match[1]), tokenDigest(candidate.token)),
      )
    : undefined;
  if (!credential) {
    throw new VideoApiAuthError('UNAUTHORIZED', 'Valid bearer authentication is required', 401);
  }
  if (!allowedRoles.includes(credential.role)) {
    throw new VideoApiAuthError('FORBIDDEN', 'Role is not permitted for this action', 403);
  }
  return { type: credential.type, id: credential.id, role: credential.role };
}
