import { NextResponse } from 'next/server';
import { GraphKernelError } from '@/lib/graph-kernel';
import { readProfileAnamnesisConfiguration } from '@/lib/profile-anamnesis/configuration';
import { createPostgresProvider } from '@/lib/profile-anamnesis/postgres';
import { checkProfileAnamnesisPostgresHealth } from '@/lib/profile-anamnesis/postgresHealth';

export const runtime = 'nodejs';

export async function GET() {
  let database: ReturnType<typeof createPostgresProvider> | undefined;
  try {
    const configuration = readProfileAnamnesisConfiguration();
    if (configuration.persistence !== 'postgres') {
      return NextResponse.json({
        ok: false,
        status: 'unhealthy',
        checks: [{
          name: 'persistent_mode',
          ok: false,
          message: 'Profile Anamnesis is running in explicit non-production memory mode',
        }],
      }, { status: 503 });
    }
    database = createPostgresProvider(configuration);
    const health = await checkProfileAnamnesisPostgresHealth(database);
    return NextResponse.json({
      ...health,
      environment: {
        label: configuration.liveProviderValidation ? 'Alpha 0.3 Live Intelligence Pilot' : configuration.alphaLocalDemo ? 'Alpha 0.2 local demo' : 'Development demo',
        persistence: configuration.persistence,
        interviewEngine: 'deterministic_demo_or_byok',
        serverOwnedActor: configuration.developmentDemoActor,
        liveProviderValidation: configuration.liveProviderValidation,
        contextLabel: configuration.uatLocalDemo ? 'UAT-CALI-20260810' : undefined,
      },
    }, { status: health.ok ? 200 : 503 });
  } catch (error) {
    const code = error instanceof GraphKernelError
      ? error.code
      : 'PROFILE_ANAMNESIS_HEALTH_CHECK_FAILED';
    return NextResponse.json({
      ok: false,
      status: 'unhealthy',
      checks: [{ name: 'configuration_or_database', ok: false, message: code }],
    }, { status: 503 });
  } finally {
    await database?.close().catch(() => undefined);
  }
}
