CREATE TABLE impulso_users (
  user_id text PRIMARY KEY,
  display_name text NOT NULL,
  email text,
  status text NOT NULL CHECK (status IN ('active', 'disabled')),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE impulso_external_identities (
  provider text NOT NULL,
  provider_subject text NOT NULL,
  user_id text NOT NULL REFERENCES impulso_users(user_id),
  email text,
  email_verified boolean NOT NULL DEFAULT false,
  linked_at timestamptz NOT NULL,
  PRIMARY KEY (provider, provider_subject),
  UNIQUE (provider, user_id)
);

CREATE TABLE impulses (
  impulse_id text PRIMARY KEY,
  tenant_id text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  file_policy text NOT NULL CHECK (file_policy IN ('LOCAL', 'DRIVE', 'HYBRID')),
  ownership_status text NOT NULL CHECK (ownership_status IN ('CLAIMED', 'UNCLAIMED')),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE impulse_memberships (
  impulse_id text NOT NULL REFERENCES impulses(impulse_id),
  user_id text NOT NULL REFERENCES impulso_users(user_id),
  role text NOT NULL CHECK (role IN ('owner', 'editor', 'reviewer', 'viewer')),
  status text NOT NULL CHECK (status IN ('active', 'revoked')),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (impulse_id, user_id)
);

CREATE INDEX impulse_memberships_user_idx ON impulse_memberships(user_id, status);

CREATE TABLE impulse_profiles (
  impulse_id text NOT NULL REFERENCES impulses(impulse_id),
  tenant_id text NOT NULL,
  profile_id text NOT NULL,
  linked_at timestamptz NOT NULL,
  PRIMARY KEY (impulse_id, profile_id),
  UNIQUE (tenant_id, profile_id)
);

CREATE TABLE impulso_auth_sessions (
  session_hash text PRIMARY KEY,
  user_id text NOT NULL REFERENCES impulso_users(user_id),
  csrf_hash text NOT NULL,
  auth_provider text NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CONSTRAINT auth_session_expiry CHECK (expires_at > created_at)
);

CREATE INDEX impulso_auth_sessions_user_idx ON impulso_auth_sessions(user_id, expires_at);

CREATE TABLE impulse_file_manifests (
  impulse_id text PRIMARY KEY REFERENCES impulses(impulse_id),
  manifest_version integer NOT NULL CHECK (manifest_version > 0),
  manifest_json jsonb NOT NULL CHECK (jsonb_typeof(manifest_json) = 'object'),
  local_state text NOT NULL CHECK (local_state IN ('DESCONECTADO', 'CONECTADO', 'REQUIERE_RECONEXION', 'NO_APLICA')),
  drive_state text NOT NULL CHECK (drive_state IN ('NO_CONFIGURADO', 'DESCONECTADO', 'CONECTADO', 'REQUIERE_RECONEXION', 'NO_APLICA')),
  sync_state text NOT NULL CHECK (sync_state IN ('SIN_REPLICA', 'VERIFICADO', 'PENDIENTE', 'CONFLICTO', 'DEGRADADO')),
  updated_at timestamptz NOT NULL
);

CREATE TABLE legacy_profile_claims (
  claim_id text PRIMARY KEY,
  impulse_id text NOT NULL REFERENCES impulses(impulse_id),
  tenant_id text NOT NULL,
  profile_id text NOT NULL,
  protected_identity_hash text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending_owner_verification', 'claimed', 'rejected')),
  claimed_by_user_id text REFERENCES impulso_users(user_id),
  claimed_at timestamptz,
  created_at timestamptz NOT NULL,
  UNIQUE (tenant_id, profile_id)
);

-- The local UAT identity is deliberately synthetic and can only be reached
-- when the development-only adapter is explicitly enabled.
INSERT INTO impulso_users (user_id, display_name, email, status, created_at, updated_at)
VALUES ('user-uat-cali-20260810', 'Cali · UAT sintético', 'uat-cali-20260810@invalid.local', 'active', now(), now());

INSERT INTO impulso_external_identities (provider, provider_subject, user_id, email, email_verified, linked_at)
VALUES ('local-uat', 'UAT-CALI-20260810', 'user-uat-cali-20260810', 'uat-cali-20260810@invalid.local', true, now());

INSERT INTO impulses (impulse_id, tenant_id, name, description, file_policy, ownership_status, created_at, updated_at)
VALUES (
  'impulse-uat-cali-20260810',
  'UAT-CALI-20260810',
  'UAT-CALI-20260810',
  'Contexto sintético aislado para validación de producto.',
  'LOCAL',
  'CLAIMED',
  now(),
  now()
);

INSERT INTO impulse_memberships (impulse_id, user_id, role, status, created_at, updated_at)
VALUES ('impulse-uat-cali-20260810', 'user-uat-cali-20260810', 'owner', 'active', now(), now());

INSERT INTO impulse_profiles (impulse_id, tenant_id, profile_id, linked_at)
SELECT 'impulse-uat-cali-20260810', 'UAT-CALI-20260810', profile->>'id', now()
FROM profile_anamnesis_documents,
LATERAL jsonb_array_elements(document_json->'profiles') AS profile
WHERE tenant_id = 'UAT-CALI-20260810'
  AND profile->>'name' = 'UAT-CALI-20260810';

INSERT INTO impulses (impulse_id, tenant_id, name, description, file_policy, ownership_status, created_at, updated_at)
SELECT
  'impulse-legacy-dato-contra-relato',
  'tenant-alpha-0-1-local',
  'Dato contra relato',
  'Datos Alpha preservados. Acceso bloqueado hasta una reclamación verificable.',
  'LOCAL',
  'UNCLAIMED',
  now(),
  now()
FROM profile_anamnesis_documents
WHERE tenant_id = 'tenant-alpha-0-1-local';

INSERT INTO impulse_profiles (impulse_id, tenant_id, profile_id, linked_at)
SELECT 'impulse-legacy-dato-contra-relato', 'tenant-alpha-0-1-local', profile->>'id', now()
FROM profile_anamnesis_documents,
LATERAL jsonb_array_elements(document_json->'profiles') AS profile
WHERE tenant_id = 'tenant-alpha-0-1-local'
  AND profile->>'name' = 'Dato contra relato';

INSERT INTO legacy_profile_claims (
  claim_id, impulse_id, tenant_id, profile_id, protected_identity_hash, status, created_at
)
SELECT
  'claim-dato-contra-relato-v1',
  'impulse-legacy-dato-contra-relato',
  'tenant-alpha-0-1-local',
  profile->>'id',
  identity_version->>'identityHash',
  'pending_owner_verification',
  now()
FROM profile_anamnesis_documents,
LATERAL jsonb_array_elements(document_json->'profiles') AS profile,
LATERAL jsonb_array_elements(document_json->'identityVersions') AS identity_version
WHERE tenant_id = 'tenant-alpha-0-1-local'
  AND profile->>'name' = 'Dato contra relato'
  AND (identity_version->>'version')::integer = 1;

INSERT INTO impulse_file_manifests (
  impulse_id, manifest_version, manifest_json, local_state, drive_state, sync_state, updated_at
)
SELECT impulse_id, 1, jsonb_build_object(
  'schemaVersion', 1,
  'impulseId', impulse_id,
  'entries', jsonb_build_array(),
  'directories', jsonb_build_array(
    'assets', 'sources', 'evidence', 'editorial-packages', 'approved-scripts',
    'production-packages', 'media-versions', 'snapshots'
  )
), 'DESCONECTADO', 'NO_CONFIGURADO', 'SIN_REPLICA', now()
FROM impulses;

