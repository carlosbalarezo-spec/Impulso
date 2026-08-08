import { GraphKernelError, isJsonObject, type JsonObject, type JsonValue } from '../graph-kernel';
import type {
  CapabilityEvaluationResult,
  ModelEvaluationHarness,
  ModelExecutionResult,
  ModelGateway,
} from './types';

export class PrivateModelEvaluationHarness implements ModelEvaluationHarness {
  constructor(private readonly gateway: ModelGateway) {}

  async evaluate(input: Parameters<ModelEvaluationHarness['evaluate']>[0]): Promise<CapabilityEvaluationResult> {
    const realDataAuthorized = input.fixture.authorized && input.fixture.explicitAction === true &&
      input.fixture.dataRoutingWarningAccepted === true;
    if (!input.fixture.authorized || (!input.fixture.synthetic && !realDataAuthorized)) {
      throw new GraphKernelError(
        'MODEL_EVALUATION_DATA_NOT_AUTHORIZED',
        'Evaluation requires authorization; non-synthetic data also requires an explicit action and accepted provider-routing warning',
      );
    }
    if (!Number.isInteger(input.runs) || input.runs < 1 || input.runs > 10) {
      throw new GraphKernelError('INVALID_MODEL_EVALUATION', 'Evaluation runs must be between 1 and 10');
    }
    if (stableStringify(input.fixture.schema) !== stableStringify(input.policy.schema)) {
      throw new GraphKernelError('INVALID_MODEL_EVALUATION', 'Evaluation fixture and node policy schemas must match');
    }
    const results: Array<ModelExecutionResult<JsonObject>> = [];
    const failures: EvaluationFailureUsage[] = [];
    for (let index = 0; index < input.runs; index += 1) {
      try {
        results.push(await this.gateway.execute({
          configuration: input.configuration,
          policy: input.policy,
          prompt: input.fixture.prompt,
          validate: (value) => {
            assertJsonSchema(value, input.fixture.schema);
            if (!isJsonObject(value)) throw schemaViolation();
            return value;
          },
          runId: `evaluation-${input.fixture.id}-${index}`,
          nodeId: `evaluation-${input.fixture.capability}`,
          profileId: 'private-evaluation-profile',
        }));
      } catch (error) {
        if (!isSchemaFailure(error)) throw error;
        failures.push(failureUsage(error));
      }
    }
    const references = results.map((result) => collectEvidenceReferences(result.output));
    const allowed = new Set(input.fixture.expectedEvidenceIds);
    const totalReferences = references.reduce((sum, values) => sum + values.length, 0);
    const unsupportedReferences = references.reduce(
      (sum, values) => sum + values.filter((value) => !allowed.has(value)).length,
      0,
    );
    const supportedReferences = totalReferences - unsupportedReferences;
    const serialized = results.map((result) => stableStringify(result.output));
    const spanishSamples = results.map((result) => allStrings(result.output).join(' '));
    const estimatedCost = sumComplete([
      ...results.map((result) => result.metadata.estimatedCostMicros),
      ...failures.map((failure) => failure.estimatedCostMicros),
    ]);
    const reportedCost = sumComplete([
      ...results.map((result) => result.metadata.reportedCostMicros),
      ...failures.map((failure) => failure.reportedCostMicros),
    ]);
    const latencyTotal = results.reduce((sum, result) => sum + result.metadata.latencyMs, 0) +
      failures.reduce((sum, failure) => sum + failure.latencyMs, 0);
    return {
      fixtureId: input.fixture.id,
      capability: input.fixture.capability,
      providerId: input.configuration.providerId,
      modelId: input.configuration.modelId,
      formula: {
        evidenceFidelity: 'supported evidence references / all evidence references; 1 when no references are expected or emitted',
        unsupportedAssertionRate: 'references not present in the authorized fixture / all references; 0 when none are emitted',
        schemaCompliance: 'successful schema-valid runs / requested runs',
        spanishWritingQuality: 'fraction of runs containing Spanish stop words or diacritics; heuristic reported separately',
        consistency: 'fraction of outputs byte-equivalent after stable key ordering to the first run',
        contradictionDetection: 'fraction of runs returning a non-empty contradictions array when evaluated for contradiction detection',
        questionRelevance: 'fraction of adaptive-question runs returning a non-empty text field',
      },
      metrics: {
        questionRelevance: input.fixture.capability === 'adaptive_question'
          ? ratio(results.filter((result) => typeof result.output.text === 'string' && result.output.text.trim()).length, results.length)
          : undefined,
        evidenceFidelity: totalReferences === 0 ? 1 : ratio(supportedReferences, totalReferences),
        contradictionDetection: input.fixture.capability === 'contradiction_detection'
          ? ratio(results.filter((result) => Array.isArray(result.output.contradictions) && result.output.contradictions.length > 0).length, results.length)
          : undefined,
        unsupportedAssertionRate: totalReferences === 0 ? 0 : ratio(unsupportedReferences, totalReferences),
        schemaCompliance: ratio(results.length, input.runs),
        spanishWritingQuality: ratio(spanishSamples.filter(looksSpanish).length, spanishSamples.length),
        consistency: ratio(serialized.filter((value) => value === serialized[0]).length, serialized.length),
        latencyMs: Math.round(latencyTotal / input.runs),
        retries: results.reduce((sum, result) => sum + Math.max(0, result.metadata.attempts - 1), 0) +
          failures.reduce((sum, failure) => sum + Math.max(0, failure.attempts - 1), 0),
        totalTokens: results.reduce((sum, result) => sum + result.metadata.totalTokens, 0) +
          failures.reduce((sum, failure) => sum + failure.totalTokens, 0),
        estimatedCostMicros: estimatedCost?.toString(),
        reportedCostMicros: reportedCost?.toString(),
      },
    };
  }
}

function collectEvidenceReferences(value: unknown, key = ''): string[] {
  if (Array.isArray(value)) {
    if (/evidence(?:ids|references)$/i.test(key)) return value.filter((item): item is string => typeof item === 'string');
    return value.flatMap((item) => collectEvidenceReferences(item, key));
  }
  if (!isJsonObject(value)) return [];
  return Object.entries(value).flatMap(([childKey, child]) => collectEvidenceReferences(child, childKey));
}

function allStrings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(allStrings);
  if (!isJsonObject(value)) return [];
  return Object.values(value).flatMap(allStrings);
}

function looksSpanish(value: string): boolean {
  return /[áéíóúñ¿¡]|\b(?:de|la|el|para|con|que|una|un|por|identidad|evidencia)\b/i.test(value);
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (isJsonObject(value)) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function ratio(numerator: number, denominator: number): number {
  return denominator === 0 ? 0 : Number((numerator / denominator).toFixed(4));
}

interface EvaluationFailureUsage {
  attempts: number;
  latencyMs: number;
  totalTokens: number;
  estimatedCostMicros?: bigint;
  reportedCostMicros?: bigint;
}

function isSchemaFailure(error: unknown): error is GraphKernelError {
  return error instanceof GraphKernelError &&
    [
      'MODEL_SCHEMA_VIOLATION', 'MODEL_MALFORMED_OUTPUT',
      'MODEL_STRUCTURED_OUTPUT_SCHEMA_VIOLATION', 'MODEL_STRUCTURED_OUTPUT_INVALID_JSON',
      'MODEL_STRUCTURED_OUTPUT_TRUNCATED', 'MODEL_STRUCTURED_OUTPUT_WRONG_PART',
      'MODEL_STRUCTURED_OUTPUT_MISSING',
    ].includes(error.code);
}

function failureUsage(error: GraphKernelError): EvaluationFailureUsage {
  return {
    attempts: safeInteger(error.details.attempts),
    latencyMs: safeInteger(error.details.latencyMs),
    totalTokens: safeInteger(error.details.totalTokens),
    estimatedCostMicros: safeMicros(error.details.estimatedCostMicros),
    reportedCostMicros: safeMicros(error.details.reportedCostMicros),
  };
}

function safeInteger(value: JsonValue | undefined): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function safeMicros(value: JsonValue | undefined): bigint | undefined {
  return typeof value === 'string' && /^\d+$/.test(value) ? BigInt(value) : undefined;
}

function sumComplete(values: Array<bigint | undefined>): bigint | undefined {
  if (values.length === 0 || values.some((value) => value === undefined)) return undefined;
  return (values as bigint[]).reduce((sum, value) => sum + value, BigInt(0));
}

function assertJsonSchema(value: unknown, schema: JsonObject, path = '$'): void {
  if (Array.isArray(schema.anyOf)) {
    const matched = schema.anyOf.some((candidate) => {
      if (!isJsonObject(candidate)) return false;
      try { assertJsonSchema(value, candidate, path); return true; } catch { return false; }
    });
    if (!matched) throw schemaViolation(path);
  }
  if ('const' in schema && stableStringify(value) !== stableStringify(schema.const)) throw schemaViolation(path);
  if (Array.isArray(schema.enum) && !schema.enum.some((item) => stableStringify(item) === stableStringify(value))) {
    throw schemaViolation(path);
  }
  switch (schema.type) {
    case 'object': {
      if (!isJsonObject(value)) throw schemaViolation(path);
      const properties = isJsonObject(schema.properties) ? schema.properties : {};
      const required = Array.isArray(schema.required) ? schema.required.filter((item): item is string => typeof item === 'string') : [];
      if (required.some((key) => !(key in value))) throw schemaViolation(path);
      if (schema.additionalProperties === false && Object.keys(value).some((key) => !(key in properties))) throw schemaViolation(path);
      for (const [key, child] of Object.entries(value)) {
        const childSchema = properties[key];
        if (isJsonObject(childSchema)) assertJsonSchema(child, childSchema, `${path}.${key}`);
      }
      return;
    }
    case 'array': {
      if (!Array.isArray(value)) throw schemaViolation(path);
      if (typeof schema.minItems === 'number' && value.length < schema.minItems) throw schemaViolation(path);
      if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) throw schemaViolation(path);
      if (isJsonObject(schema.items)) value.forEach((item, index) => assertJsonSchema(item, schema.items as JsonObject, `${path}[${index}]`));
      return;
    }
    case 'string':
      if (typeof value !== 'string') throw schemaViolation(path);
      if (typeof schema.minLength === 'number' && value.length < schema.minLength) throw schemaViolation(path);
      if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) throw schemaViolation(path);
      return;
    case 'number':
    case 'integer':
      if (typeof value !== 'number' || !Number.isFinite(value) || (schema.type === 'integer' && !Number.isInteger(value))) throw schemaViolation(path);
      if (typeof schema.minimum === 'number' && value < schema.minimum) throw schemaViolation(path);
      if (typeof schema.maximum === 'number' && value > schema.maximum) throw schemaViolation(path);
      return;
    case 'boolean':
      if (typeof value !== 'boolean') throw schemaViolation(path);
      return;
    case 'null':
      if (value !== null) throw schemaViolation(path);
      return;
    default:
      return;
  }
}

function schemaViolation(path = '$'): GraphKernelError {
  return new GraphKernelError('MODEL_SCHEMA_VIOLATION', `Evaluation output failed schema validation at ${path}`);
}
