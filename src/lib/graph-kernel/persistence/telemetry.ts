import crypto from 'crypto';
import type { ExecutionEvent, JsonObject, JsonValue } from '../types';
import { cloneJson, isJsonObject } from '../validation';
import type { StructuredLogRecord, TraceSpanRecord } from './types';

const SENSITIVE_KEYS = new Set([
  'answer',
  'apiKey',
  'authorization',
  'content',
  'excerpt',
  'input',
  'notes',
  'output',
  'password',
  'prompt',
  'response',
  'secret',
  'state',
  'text',
  'token',
]);

export class InMemoryStructuredLogger {
  private readonly records: StructuredLogRecord[] = [];

  log(record: StructuredLogRecord): void {
    this.records.push(cloneJson(record));
  }

  entries(): StructuredLogRecord[] {
    return cloneJson(this.records);
  }
}

export class InMemoryTracer {
  private readonly spans: TraceSpanRecord[] = [];

  startSpan(input: {
    name: string;
    traceId: string;
    parentSpanId?: string;
    startedAt: string;
    attributes?: JsonObject;
  }): TraceSpanRecord {
    const span: TraceSpanRecord = {
      spanId: crypto.randomUUID(),
      traceId: input.traceId,
      parentSpanId: input.parentSpanId,
      name: input.name,
      startedAt: input.startedAt,
      status: 'unset',
      attributes: redactJson(input.attributes ?? {}),
    };
    this.spans.push(span);
    return cloneJson(span);
  }

  endSpan(spanId: string, status: TraceSpanRecord['status'], endedAt: string): void {
    const span = this.spans.find((candidate) => candidate.spanId === spanId);
    if (!span) return;
    span.status = status;
    span.endedAt = endedAt;
  }

  entries(): TraceSpanRecord[] {
    return cloneJson(this.spans);
  }
}

export class GraphTelemetry {
  constructor(
    private readonly logger: InMemoryStructuredLogger,
    private readonly tracer: InMemoryTracer,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  recordEvent(event: ExecutionEvent): void {
    this.logger.log({
      level: isFailureEvent(event.type) ? 'error' : 'info',
      message: event.type,
      graphRunId: event.graphRunId,
      graphId: event.graphId,
      graphVersion: event.graphVersion,
      nodeRunId: event.nodeRunId,
      correlationId: event.correlationId,
      causationId: event.causationId,
      eventSequence: event.sequence,
      timestamp: event.occurredAt,
      attributes: redactJson(event.payload),
    });
    const span = this.tracer.startSpan({
      name: `graph.${event.type}`,
      traceId: event.correlationId,
      parentSpanId: event.causationId,
      startedAt: event.occurredAt,
      attributes: {
        graphRunId: event.graphRunId,
        graphId: event.graphId,
        graphVersion: event.graphVersion,
        sequence: event.sequence,
      },
    });
    this.tracer.endSpan(span.spanId, isFailureEvent(event.type) ? 'error' : 'ok', this.now());
  }

  recordPersistenceLatency(operation: string, latencyMs: number, context: JsonObject = {}): void {
    this.logger.log({
      level: 'debug',
      message: 'persistence_latency',
      timestamp: this.now(),
      attributes: redactJson({ operation, latencyMs, ...context }),
    });
  }

  recordTransactionFailure(errorCode: string, context: JsonObject = {}): void {
    this.logger.log({
      level: 'error',
      message: 'transaction_failure',
      timestamp: this.now(),
      attributes: redactJson({ errorCode, ...context }),
    });
  }

  logs(): StructuredLogRecord[] {
    return this.logger.entries();
  }

  spans(): TraceSpanRecord[] {
    return this.tracer.entries();
  }
}

export function redactJson(value: JsonValue): JsonObject {
  const source = isJsonObject(value) ? value : { value };
  const redacted: JsonObject = {};
  for (const [key, child] of Object.entries(source)) {
    if (SENSITIVE_KEYS.has(key)) {
      redacted[key] = '[REDACTED]';
      continue;
    }
    if (isJsonObject(child)) {
      redacted[key] = redactJson(child);
      continue;
    }
    if (Array.isArray(child)) {
      redacted[key] = child.map((item) => (isJsonObject(item) ? redactJson(item) : item));
      continue;
    }
    redacted[key] = child;
  }
  return redacted;
}

function isFailureEvent(type: string): boolean {
  return type.includes('failed') || type.includes('exceeded') || type.includes('timeout');
}
