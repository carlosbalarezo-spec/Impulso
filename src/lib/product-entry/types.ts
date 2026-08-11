export type FilePolicy = 'LOCAL' | 'DRIVE' | 'HYBRID';
export type MembershipRole = 'owner' | 'editor' | 'reviewer' | 'viewer';

export interface AuthenticatedUser {
  id: string;
  displayName: string;
  email?: string;
  provider: 'firebase' | 'local-uat';
}
export interface VerifiedExternalIdentity {
  provider: 'firebase' | 'local-uat';
  subject: string;
  displayName: string;
  email?: string;
  emailVerified: boolean;
}

export interface ProductSession {
  user: AuthenticatedUser;
  csrfToken: string;
  expiresAt: string;
}

export interface ImpulseCatalogCard {
  id: string;
  name: string;
  description: string;
  role: MembershipRole;
  profiles: Array<{ id: string; name: string; status: string }>;
  maturity: string;
  lastActivity: string;
  filePolicy: FilePolicy;
  localState: string;
  driveState: string;
  syncState: string;
}

export interface PortableManifestEntry {
  stableId: string;
  path: string;
  version: number;
  checksum: `sha256:${string}`;
  size: number;
  verifiedAt?: string;
}

export interface PortableManifest {
  schemaVersion: 1;
  impulseId: string;
  version: number;
  directories: readonly string[];
  entries: PortableManifestEntry[];
}
