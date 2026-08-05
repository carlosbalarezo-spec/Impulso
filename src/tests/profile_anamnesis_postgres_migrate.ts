import { readProfileAnamnesisConfiguration } from '../lib/profile-anamnesis/configuration';
import { createPostgresProvider } from '../lib/profile-anamnesis/postgres';
import { checkProfileAnamnesisPostgresHealth } from '../lib/profile-anamnesis/postgresHealth';
import { ProfileAnamnesisPostgresMigrator } from '../lib/profile-anamnesis/postgresMigrations';

async function main(): Promise<void> {
  const configuration = readProfileAnamnesisConfiguration();
  if (configuration.persistence !== 'postgres') {
    throw new Error('PostgreSQL persistence mode is required to run migrations');
  }
  const database = createPostgresProvider(configuration);
  try {
    const migrator = new ProfileAnamnesisPostgresMigrator(database);
    const state = configuration.migrationMode === 'apply'
      ? await migrator.migrate()
      : await migrator.validate();
    const health = await checkProfileAnamnesisPostgresHealth(database);
    if (!health.ok) throw new Error('PostgreSQL health validation failed after migration');
    process.stdout.write(`${JSON.stringify({
      ok: true,
      migrationMode: configuration.migrationMode,
      migrations: state.applied.map((record) => record.id),
      postgresVersion: health.postgresVersion,
    })}\n`);
  } finally {
    await database.close();
  }
}

void main();
