import type {
  ExecutionEvent,
  GraphState,
  JsonObject,
  JsonValue,
  KernelValueSchema,
  StatePatch,
} from './types';
import { GraphKernelError } from './types';
import { assertKernelValue, cloneJson, isJsonObject, isJsonValue } from './validation';

export function createGraphState(
  schemaVersion: string,
  data: JsonObject,
  schema: KernelValueSchema,
): GraphState {
  assertKernelValue(schema, data, 'state');
  return {
    schemaVersion,
    revision: 0,
    data: cloneJson(data),
  };
}

export function applyStatePatch(
  state: GraphState,
  patch: StatePatch,
  options: {
    allowedPaths: string[];
    schema: KernelValueSchema;
    schemaVersion?: string;
  },
): GraphState {
  if (options.schemaVersion !== undefined && state.schemaVersion !== options.schemaVersion) {
    throw new GraphKernelError(
      'STATE_SCHEMA_VERSION_MISMATCH',
      `State schema version ${state.schemaVersion} does not match ${options.schemaVersion}`,
    );
  }
  if (patch.expectedRevision !== undefined && patch.expectedRevision !== state.revision) {
    throw new GraphKernelError(
      'STALE_STATE_PATCH',
      `Patch expected revision ${patch.expectedRevision} but current revision is ${state.revision}`,
    );
  }
  if (!isPatchAllowed(patch.path, options.allowedPaths)) {
    throw new GraphKernelError('STATE_MUTATION_NOT_ALLOWED', `Patch path ${patch.path} is not allowed`);
  }

  const nextData = applyPatchToData(state.data, patch);
  assertKernelValue(options.schema, nextData, 'state');
  return {
    schemaVersion: state.schemaVersion,
    revision: state.revision + 1,
    data: nextData,
  };
}

export function replayStateFromEvents(
  initialState: GraphState,
  events: ExecutionEvent[],
  schema: KernelValueSchema,
): GraphState {
  validateReplayOrdering(events);
  return events
    .reduce((state, event) => {
      if (event.type !== 'state_patch_applied') return state;
      const patch = event.payload.patch;
      if (!isStatePatch(patch)) {
        throw new GraphKernelError('INVALID_REPLAY_EVENT', 'State patch event payload is invalid');
      }
      return applyStatePatch(state, patch, { allowedPaths: ['*'], schema });
    }, cloneJson(initialState));
}

function validateReplayOrdering(events: ExecutionEvent[]): void {
  for (let index = 1; index < events.length; index += 1) {
    const previous = events[index - 1];
    const current = events[index];
    if (current.sequence !== previous.sequence + 1) {
      throw new GraphKernelError(
        'REPLAY_ORDER_INVALID',
        `Replay events must be contiguous and ordered at sequence ${previous.sequence}`,
      );
    }
  }
}

export function readJsonPointer(value: unknown, pointer: string): unknown {
  if (pointer === '') return value;
  const segments = parsePointer(pointer);
  let current = value;
  for (const segment of segments) {
    if (Array.isArray(current)) {
      const index = Number(segment);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) return undefined;
      current = current[index];
      continue;
    }
    if (!isJsonObject(current)) return undefined;
    current = current[segment];
  }
  return current;
}

function applyPatchToData(data: JsonObject, patch: StatePatch): JsonObject {
  const root = cloneJson(data);
  if (patch.path === '') {
    if (patch.op === 'remove') {
      throw new GraphKernelError('INVALID_STATE_PATCH', 'Cannot remove the state root');
    }
    if (!isJsonObject(patch.value)) {
      throw new GraphKernelError('INVALID_STATE_PATCH', 'Root replacement must be an object');
    }
    return cloneJson(patch.value);
  }

  const segments = parsePointer(patch.path);
  const key = segments[segments.length - 1];
  const parent = getParent(root, segments.slice(0, -1), patch.op !== 'remove');

  if (Array.isArray(parent)) {
    applyArrayPatch(parent, key, patch);
  } else {
    applyObjectPatch(parent, key, patch);
  }

  return root;
}

function applyObjectPatch(parent: JsonObject, key: string, patch: StatePatch): void {
  switch (patch.op) {
    case 'add':
    case 'replace':
      if (!isJsonValue(patch.value)) {
        throw new GraphKernelError('INVALID_STATE_PATCH', 'Patch value must be JSON serializable');
      }
      parent[key] = cloneJson(patch.value);
      return;
    case 'append': {
      const current = parent[key];
      if (!Array.isArray(current)) {
        throw new GraphKernelError('INVALID_STATE_PATCH', `Patch target ${patch.path} must be an array`);
      }
      if (!isJsonValue(patch.value)) {
        throw new GraphKernelError('INVALID_STATE_PATCH', 'Patch value must be JSON serializable');
      }
      current.push(cloneJson(patch.value));
      return;
    }
    case 'remove':
      delete parent[key];
      return;
  }
}

function applyArrayPatch(parent: JsonValue[], key: string, patch: StatePatch): void {
  const index = key === '-' ? parent.length : Number(key);
  if (!Number.isInteger(index) || index < 0 || index > parent.length) {
    throw new GraphKernelError('INVALID_STATE_PATCH', `Invalid array index ${key}`);
  }

  switch (patch.op) {
    case 'add':
      if (!isJsonValue(patch.value)) {
        throw new GraphKernelError('INVALID_STATE_PATCH', 'Patch value must be JSON serializable');
      }
      parent.splice(index, 0, cloneJson(patch.value));
      return;
    case 'append':
      if (!isJsonValue(patch.value)) {
        throw new GraphKernelError('INVALID_STATE_PATCH', 'Patch value must be JSON serializable');
      }
      parent.push(cloneJson(patch.value));
      return;
    case 'replace':
      if (index >= parent.length) throw new GraphKernelError('INVALID_STATE_PATCH', `Invalid array index ${key}`);
      if (!isJsonValue(patch.value)) {
        throw new GraphKernelError('INVALID_STATE_PATCH', 'Patch value must be JSON serializable');
      }
      parent[index] = cloneJson(patch.value);
      return;
    case 'remove':
      if (index >= parent.length) throw new GraphKernelError('INVALID_STATE_PATCH', `Invalid array index ${key}`);
      parent.splice(index, 1);
      return;
  }
}

function getParent(root: JsonObject, segments: string[], createMissing: boolean): JsonObject | JsonValue[] {
  let current: JsonObject | JsonValue[] = root;
  for (const segment of segments) {
    if (Array.isArray(current)) {
      const index = Number(segment);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) {
        throw new GraphKernelError('INVALID_STATE_PATCH', `Invalid array path segment ${segment}`);
      }
      const next: JsonValue | undefined = current[index];
      if (!isJsonObject(next) && !Array.isArray(next)) {
        throw new GraphKernelError('INVALID_STATE_PATCH', `Cannot traverse through ${segment}`);
      }
      current = next;
      continue;
    }

    const next: JsonValue | undefined = current[segment];
    if (next === undefined) {
      if (!createMissing) {
        throw new GraphKernelError('INVALID_STATE_PATCH', `Missing path segment ${segment}`);
      }
      const created: JsonObject = {};
      current[segment] = created;
      current = created;
      continue;
    }
    if (!isJsonObject(next) && !Array.isArray(next)) {
      throw new GraphKernelError('INVALID_STATE_PATCH', `Cannot traverse through ${segment}`);
    }
    current = next;
  }
  return current;
}

function parsePointer(pointer: string): string[] {
  if (!pointer.startsWith('/')) {
    throw new GraphKernelError('INVALID_JSON_POINTER', `Pointer must start with /: ${pointer}`);
  }
  return pointer
    .slice(1)
    .split('/')
    .map((segment) => segment.replace(/~1/g, '/').replace(/~0/g, '~'));
}

function isPatchAllowed(path: string, allowedPaths: string[]): boolean {
  if (allowedPaths.includes('*')) return true;
  return allowedPaths.some((allowedPath) => (
    allowedPath === path ||
    (allowedPath.endsWith('/*') && path.startsWith(allowedPath.slice(0, -1)))
  ));
}

function isStatePatch(value: unknown): value is StatePatch {
  if (!isJsonObject(value)) return false;
  return (
    typeof value.op === 'string' &&
    ['add', 'append', 'remove', 'replace'].includes(value.op) &&
    typeof value.path === 'string'
  );
}
