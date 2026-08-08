import type {
  EdgeCondition,
  GraphDefinition,
  JsonObject,
  JsonValue,
  KernelValueSchema,
} from './types';
import { GraphKernelError, GraphValidationError } from './types';

const SCHEMA_KINDS = new Set([
  'any',
  'array',
  'boolean',
  'literal',
  'null',
  'number',
  'object',
  'string',
]);

const NODE_KINDS = new Set([
  'branch',
  'deterministic',
  'human_review',
  'join',
  'model',
  'terminal',
  'tool',
]);

const CONDITION_OPERATORS = new Set([
  'equals',
  'exists',
  'falsy',
  'in',
  'not_equals',
  'not_exists',
  'truthy',
]);

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function cloneJson<T>(value: T): T {
  if (value === undefined) return value;
  return JSON.parse(JSON.stringify(value)) as T;
}

export function isJsonValue(value: unknown): value is JsonValue {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return Number.isFinite(value) || typeof value !== 'number';
  }

  if (Array.isArray(value)) {
    return value.every((item) => isJsonValue(item));
  }

  if (isJsonObject(value)) {
    return Object.values(value).every((item) => isJsonValue(item));
  }

  return false;
}

export function assertJsonObject(value: unknown, label: string): asserts value is JsonObject {
  if (!isJsonObject(value) || !isJsonValue(value)) {
    throw new GraphKernelError('INVALID_JSON_OBJECT', `${label} must be a JSON object`);
  }
}

export function validateKernelValue(
  schema: KernelValueSchema,
  value: unknown,
  path = '$',
): ValidationResult {
  const errors: string[] = [];
  validateValueAgainstSchema(schema, value, path, errors);
  return { valid: errors.length === 0, errors };
}

export function assertKernelValue(
  schema: KernelValueSchema,
  value: unknown,
  label: string,
): void {
  const result = validateKernelValue(schema, value, label);
  if (!result.valid) {
    throw new GraphKernelError('VALUE_SCHEMA_VALIDATION_FAILED', result.errors.join('; '), false, {
      errors: result.errors,
    });
  }
}

export function validateGraphDefinitionShape(definition: unknown): ValidationResult {
  const errors: string[] = [];
  if (!isJsonObject(definition)) {
    return { valid: false, errors: ['graph definition must be an object'] };
  }

  requireString(definition, 'id', errors);
  requireString(definition, 'version', errors);
  requireString(definition, 'purpose', errors);
  requireString(definition, 'entryNodeId', errors);
  requireArray(definition, 'terminalNodeIds', errors);
  requireArray(definition, 'nodes', errors);
  requireArray(definition, 'edges', errors);
  validateKernelSchemaDefinition(definition.inputSchema, 'inputSchema', errors);
  validateKernelSchemaDefinition(definition.stateSchema, 'stateSchema', errors);
  validateKernelSchemaDefinition(definition.outputSchema, 'outputSchema', errors);

  if (Array.isArray(definition.nodes)) {
    definition.nodes.forEach((node, index) => validateNodeDefinitionShape(node, `nodes[${index}]`, errors));
  }

  if (Array.isArray(definition.edges)) {
    definition.edges.forEach((edge, index) => validateEdgeDefinitionShape(edge, `edges[${index}]`, errors));
  }

  if (definition.budgetPolicy !== undefined) {
    validateBudgetPolicy(definition.budgetPolicy, 'budgetPolicy', errors);
  }
  if (definition.retryPolicy !== undefined) {
    validateRetryPolicy(definition.retryPolicy, 'retryPolicy', errors);
  }
  if (definition.timeoutPolicy !== undefined) {
    validateTimeoutPolicy(definition.timeoutPolicy, 'timeoutPolicy', errors);
  }

  return { valid: errors.length === 0, errors };
}

export function assertGraphDefinitionShape(definition: unknown): asserts definition is GraphDefinition {
  const result = validateGraphDefinitionShape(definition);
  if (!result.valid) {
    throw new GraphValidationError(result.errors);
  }
}

function validateNodeDefinitionShape(node: unknown, path: string, errors: string[]): void {
  if (!isJsonObject(node)) {
    errors.push(`${path} must be an object`);
    return;
  }

  requireString(node, 'id', errors, path);
  requireString(node, 'purpose', errors, path);
  if (typeof node.kind !== 'string' || !NODE_KINDS.has(node.kind)) {
    errors.push(`${path}.kind must be a supported node kind`);
  }
  optionalString(node, 'capabilityId', errors, path);
  optionalString(node, 'reviewGateId', errors, path);
  optionalString(node, 'requiredReviewRole', errors, path);
  optionalString(node, 'idempotencyKeyPath', errors, path);

  if (node.repeatable !== undefined && typeof node.repeatable !== 'boolean') {
    errors.push(`${path}.repeatable must be boolean`);
  }
  if (node.reviewActions !== undefined) {
    validateStringEnumArray(
      node.reviewActions,
      ['approve', 'cancel', 'edit_and_approve', 'reject', 'request_revision'],
      `${path}.reviewActions`,
      errors,
    );
  }
  if (node.allowedReviewRoles !== undefined) {
    validateStringArray(node.allowedReviewRoles, `${path}.allowedReviewRoles`, errors);
  }
  if (node.resumeOnActions !== undefined) {
    validateStringEnumArray(
      node.resumeOnActions,
      ['approve', 'cancel', 'edit_and_approve', 'reject', 'request_revision'],
      `${path}.resumeOnActions`,
      errors,
    );
  }

  if (node.inputSchema !== undefined) validateKernelSchemaDefinition(node.inputSchema, `${path}.inputSchema`, errors);
  if (node.outputSchema !== undefined) validateKernelSchemaDefinition(node.outputSchema, `${path}.outputSchema`, errors);
  if (node.allowedStateMutations !== undefined) validateStringArray(node.allowedStateMutations, `${path}.allowedStateMutations`, errors);
  if (node.retryPolicy !== undefined) validateRetryPolicy(node.retryPolicy, `${path}.retryPolicy`, errors);
  if (node.timeoutPolicy !== undefined) validateTimeoutPolicy(node.timeoutPolicy, `${path}.timeoutPolicy`, errors);
  if (node.budgetPolicy !== undefined) validateBudgetPolicy(node.budgetPolicy, `${path}.budgetPolicy`, errors);
  if (node.modelPolicy !== undefined) validateGraphModelPolicy(node.modelPolicy, `${path}.modelPolicy`, errors);

  if (node.failureBehavior !== undefined) {
    validateStringEnum(
      node.failureBehavior,
      ['continue', 'fail_graph', 'retry', 'suspend'],
      `${path}.failureBehavior`,
      errors,
    );
  }

  if (node.join !== undefined) {
    validateJoinPolicy(node.join, `${path}.join`, errors);
  }
}

function validateGraphModelPolicy(value: unknown, path: string, errors: string[]): void {
  if (!isJsonObject(value)) {
    errors.push(`${path} must be an object`);
    return;
  }
  validateStringArray(value.minimumCapabilities, `${path}.minimumCapabilities`, errors);
  validateStringEnum(
    value.minimumReasoningLevel,
    ['economy', 'balanced', 'deep', 'maximum'],
    `${path}.minimumReasoningLevel`,
    errors,
  );
  if (typeof value.maximumCostMicros !== 'string' || !/^\d+$/.test(value.maximumCostMicros)) {
    errors.push(`${path}.maximumCostMicros must be an integer-micros string`);
  }
  requireString(value, 'structuredOutputSchemaId', errors, path);
  validateStringEnum(value.fallbackPolicy, ['disabled', 'explicit_only'], `${path}.fallbackPolicy`, errors);
}

function validateEdgeDefinitionShape(edge: unknown, path: string, errors: string[]): void {
  if (!isJsonObject(edge)) {
    errors.push(`${path} must be an object`);
    return;
  }

  requireString(edge, 'id', errors, path);
  requireString(edge, 'from', errors, path);
  requireString(edge, 'to', errors, path);
  if (edge.order !== undefined && (typeof edge.order !== 'number' || !Number.isInteger(edge.order) || edge.order < 0)) {
    errors.push(`${path}.order must be a non-negative integer`);
  }
  if (edge.condition !== undefined) {
    validateEdgeCondition(edge.condition, `${path}.condition`, errors);
  }
}

function validateEdgeCondition(condition: unknown, path: string, errors: string[]): asserts condition is EdgeCondition {
  if (!isJsonObject(condition)) {
    errors.push(`${path} must be an object`);
    return;
  }
  validateStringEnum(condition.source, ['output', 'review', 'state'], `${path}.source`, errors);
  requireString(condition, 'path', errors, path);
  if (typeof condition.operator !== 'string' || !CONDITION_OPERATORS.has(condition.operator)) {
    errors.push(`${path}.operator must be a supported condition operator`);
  }
  if (condition.value !== undefined && !isJsonValue(condition.value)) {
    errors.push(`${path}.value must be JSON serializable`);
  }
  if (condition.values !== undefined) validateJsonArray(condition.values, `${path}.values`, errors);
}

export function validateKernelSchemaDefinition(
  schema: unknown,
  path: string,
  errors: string[],
): asserts schema is KernelValueSchema {
  if (!isJsonObject(schema)) {
    errors.push(`${path} must be a schema object`);
    return;
  }

  if (typeof schema.kind !== 'string' || !SCHEMA_KINDS.has(schema.kind)) {
    errors.push(`${path}.kind must be a supported schema kind`);
    return;
  }

  if (schema.kind === 'object') {
    if (schema.properties !== undefined) {
      if (!isJsonObject(schema.properties)) {
        errors.push(`${path}.properties must be an object`);
      } else {
        for (const [key, child] of Object.entries(schema.properties)) {
          validateKernelSchemaDefinition(child, `${path}.properties.${key}`, errors);
        }
      }
    }
    if (schema.required !== undefined) validateStringArray(schema.required, `${path}.required`, errors);
    if (schema.additionalProperties !== undefined && typeof schema.additionalProperties !== 'boolean') {
      errors.push(`${path}.additionalProperties must be boolean`);
    }
  }

  if (schema.kind === 'array' && schema.items !== undefined) {
    validateKernelSchemaDefinition(schema.items, `${path}.items`, errors);
  }

  if (schema.kind === 'literal' && !isJsonValue(schema.literal)) {
    errors.push(`${path}.literal must be JSON serializable`);
  }

  if (schema.enum !== undefined) validateJsonArray(schema.enum, `${path}.enum`, errors);
}

function validateValueAgainstSchema(
  schema: KernelValueSchema,
  value: unknown,
  path: string,
  errors: string[],
): void {
  if (schema.enum !== undefined && !schema.enum.some((item) => jsonEquals(item, value))) {
    errors.push(`${path} must be one of the declared enum values`);
    return;
  }

  switch (schema.kind) {
    case 'any':
      if (!isJsonValue(value)) errors.push(`${path} must be JSON serializable`);
      return;
    case 'array':
      if (!Array.isArray(value)) {
        errors.push(`${path} must be an array`);
        return;
      }
      if (schema.items) {
        value.forEach((item, index) => validateValueAgainstSchema(schema.items as KernelValueSchema, item, `${path}[${index}]`, errors));
      }
      return;
    case 'boolean':
      if (typeof value !== 'boolean') errors.push(`${path} must be boolean`);
      return;
    case 'literal':
      if (!jsonEquals(schema.literal, value)) errors.push(`${path} must equal the declared literal`);
      return;
    case 'null':
      if (value !== null) errors.push(`${path} must be null`);
      return;
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) errors.push(`${path} must be a finite number`);
      return;
    case 'object':
      validateObjectValue(schema, value, path, errors);
      return;
    case 'string':
      if (typeof value !== 'string') errors.push(`${path} must be string`);
      return;
  }
}

function validateObjectValue(
  schema: KernelValueSchema,
  value: unknown,
  path: string,
  errors: string[],
): void {
  if (!isJsonObject(value)) {
    errors.push(`${path} must be an object`);
    return;
  }

  const required = schema.required ?? [];
  for (const key of required) {
    if (value[key] === undefined) errors.push(`${path}.${key} is required`);
  }

  const properties = schema.properties ?? {};
  for (const [key, child] of Object.entries(properties)) {
    if (value[key] !== undefined) validateValueAgainstSchema(child, value[key], `${path}.${key}`, errors);
  }

  if (schema.additionalProperties === false) {
    for (const key of Object.keys(value)) {
      if (properties[key] === undefined) errors.push(`${path}.${key} is not allowed`);
    }
  }
}

function validateBudgetPolicy(value: unknown, path: string, errors: string[]): void {
  if (!isJsonObject(value)) {
    errors.push(`${path} must be an object`);
    return;
  }
  if (value.maxTokens !== undefined && (!Number.isFinite(value.maxTokens) || Number(value.maxTokens) < 0)) {
    errors.push(`${path}.maxTokens must be non-negative`);
  }
  if (value.maxCost !== undefined && (!Number.isFinite(value.maxCost) || Number(value.maxCost) < 0)) {
    errors.push(`${path}.maxCost must be non-negative`);
  }
  if (value.warningRatio !== undefined && (!Number.isFinite(value.warningRatio) || Number(value.warningRatio) <= 0 || Number(value.warningRatio) > 1)) {
    errors.push(`${path}.warningRatio must be > 0 and <= 1`);
  }
  optionalString(value, 'currency', errors, path);
  validateStringEnum(value.onExceeded, ['fail_graph', 'suspend'], `${path}.onExceeded`, errors);
}

function validateRetryPolicy(value: unknown, path: string, errors: string[]): void {
  if (!isJsonObject(value)) {
    errors.push(`${path} must be an object`);
    return;
  }
  if (!Number.isInteger(value.maxAttempts) || Number(value.maxAttempts) < 0) {
    errors.push(`${path}.maxAttempts must be a non-negative integer`);
  }
  if (!Number.isFinite(value.initialBackoffMs) || Number(value.initialBackoffMs) < 0) {
    errors.push(`${path}.initialBackoffMs must be non-negative`);
  }
  if (value.maxBackoffMs !== undefined && (!Number.isFinite(value.maxBackoffMs) || Number(value.maxBackoffMs) < 0)) {
    errors.push(`${path}.maxBackoffMs must be non-negative`);
  }
  if (value.backoffMultiplier !== undefined && (!Number.isFinite(value.backoffMultiplier) || Number(value.backoffMultiplier) < 1)) {
    errors.push(`${path}.backoffMultiplier must be at least 1`);
  }
}

function validateTimeoutPolicy(value: unknown, path: string, errors: string[]): void {
  if (!isJsonObject(value)) {
    errors.push(`${path} must be an object`);
    return;
  }
  if (!Number.isFinite(value.timeoutMs) || Number(value.timeoutMs) < 0) {
    errors.push(`${path}.timeoutMs must be non-negative`);
  }
  validateStringEnum(value.onTimeout, ['fail_graph', 'retry', 'suspend'], `${path}.onTimeout`, errors);
}

function validateJoinPolicy(value: unknown, path: string, errors: string[]): void {
  if (!isJsonObject(value)) {
    errors.push(`${path} must be an object`);
    return;
  }
  validateStringArray(value.waitFor, `${path}.waitFor`, errors);
  validateStringEnum(value.strategy, ['all', 'any'], `${path}.strategy`, errors);
  validateStringEnum(value.onBranchFailure, ['continue', 'fail_graph'], `${path}.onBranchFailure`, errors);
}

function requireString(
  object: JsonObject,
  key: string,
  errors: string[],
  basePath?: string,
): void {
  const value = object[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    errors.push(`${basePath ? `${basePath}.` : ''}${key} must be a non-empty string`);
  }
}

function optionalString(
  object: JsonObject,
  key: string,
  errors: string[],
  basePath?: string,
): void {
  const value = object[key];
  if (value !== undefined && (typeof value !== 'string' || value.trim().length === 0)) {
    errors.push(`${basePath ? `${basePath}.` : ''}${key} must be a non-empty string`);
  }
}

function requireArray(object: JsonObject, key: string, errors: string[]): void {
  if (!Array.isArray(object[key])) {
    errors.push(`${key} must be an array`);
  }
}

function validateStringArray(value: unknown, path: string, errors: string[]): void {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string' && item.trim().length > 0)) {
    errors.push(`${path} must be an array of non-empty strings`);
  }
}

function validateJsonArray(value: unknown, path: string, errors: string[]): void {
  if (!Array.isArray(value) || !value.every((item) => isJsonValue(item))) {
    errors.push(`${path} must be an array of JSON values`);
  }
}

function validateStringEnumArray(
  value: unknown,
  allowed: string[],
  path: string,
  errors: string[],
): void {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string' && allowed.includes(item))) {
    errors.push(`${path} must contain only: ${allowed.join(', ')}`);
  }
}

function validateStringEnum(
  value: unknown,
  allowed: string[],
  path: string,
  errors: string[],
): void {
  if (typeof value !== 'string' || !allowed.includes(value)) {
    errors.push(`${path} must be one of: ${allowed.join(', ')}`);
  }
}

function jsonEquals(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}
