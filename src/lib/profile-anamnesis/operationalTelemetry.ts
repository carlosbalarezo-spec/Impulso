import type { JsonObject } from '../graph-kernel';
import { redactJson } from '../graph-kernel/persistence/telemetry';

export interface ProfileAnamnesisOperationalTelemetry {
  databaseOperation(input: {
    operation: string;
    outcome: 'error' | 'ok';
    durationMs: number;
    tenantId?: string;
    graphRunId?: string;
    count?: number;
    errorCode?: string;
  }): void;
}

export class StructuredProfileAnamnesisTelemetry implements ProfileAnamnesisOperationalTelemetry {
  constructor(private readonly sink: (record: JsonObject) => void = defaultSink) {}

  databaseOperation(input: {
    operation: string;
    outcome: 'error' | 'ok';
    durationMs: number;
    tenantId?: string;
    graphRunId?: string;
    count?: number;
    errorCode?: string;
  }): void {
    this.sink(redactJson({
      event: 'profile_anamnesis_database_operation',
      ...input,
    }));
  }
}

function defaultSink(record: JsonObject): void {
  process.stdout.write(`${JSON.stringify(record)}\n`);
}
