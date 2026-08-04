import type {
  ExecutionEvent,
  GraphCheckpoint,
  GraphRunStatus,
} from '../types';
import { GraphKernelError } from '../types';
import { addMicros } from './decimal';
import type { GraphPersistenceRepository } from './repository';
import type {
  GraphRunQuery,
  OperationalTimelineItem,
  Page,
  PageRequest,
  PersistentCallRecord,
  PersistentGraphRunRecord,
  PersistentIdempotencyRecord,
  PersistentNodeRunRecord,
  PersistentReviewTaskRecord,
  UsageSummary,
} from './types';

export class GraphOperationalQueryService {
  constructor(private readonly repository: GraphPersistenceRepository) {}

  getGraphRun(graphRunId: string): PersistentGraphRunRecord | undefined {
    return this.repository.documentSnapshot().graphRuns.find((run) => run.graphRunId === graphRunId);
  }

  listGraphRuns(query: GraphRunQuery, page: PageRequest): Page<PersistentGraphRunRecord> {
    const runs = this.repository.documentSnapshot().graphRuns
      .filter((run) => !query.status || run.status === query.status)
      .filter((run) => !query.graphId || run.graphId === query.graphId)
      .filter((run) => !query.graphVersion || run.graphVersion === query.graphVersion)
      .filter((run) => !query.tenantId || run.tenantId === query.tenantId)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.graphRunId.localeCompare(right.graphRunId));
    return paginate(runs, page);
  }

  listNodeRuns(graphRunId: string, page: PageRequest): Page<PersistentNodeRunRecord> {
    const nodes = this.repository.documentSnapshot().nodeRuns
      .filter((node) => node.graphRunId === graphRunId)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.nodeRunId.localeCompare(right.nodeRunId));
    return paginate(nodes, page);
  }

  readTimeline(graphRunId: string, page: PageRequest): Page<OperationalTimelineItem> {
    const events = this.repository.listEvents(graphRunId).map((event) => ({
      sequence: event.sequence,
      type: event.type,
      nodeId: event.nodeId,
      nodeRunId: event.nodeRunId,
      correlationId: event.correlationId,
      causationId: event.causationId,
      occurredAt: event.occurredAt,
      payload: event.payload,
    }));
    return paginate(events, page);
  }

  readEventsAfter(graphRunId: string, afterSequence: number, page: PageRequest): Page<ExecutionEvent> {
    const events = this.repository.listEvents(graphRunId).filter((event) => event.sequence > afterSequence);
    return paginate(events, page);
  }

  getCurrentState(graphRunId: string) {
    return this.getGraphRun(graphRunId)?.currentState;
  }

  getLatestCheckpoint(graphRunId: string): GraphCheckpoint | undefined {
    return this.repository.latestCheckpoint(graphRunId);
  }

  listPendingReviews(page: PageRequest): Page<PersistentReviewTaskRecord> {
    const reviews = this.repository.documentSnapshot().reviewTasks
      .filter((task) => task.status === 'pending' || task.status === 'revision_requested')
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id));
    return paginate(reviews, page);
  }

  inspectRetries(graphRunId: string): PersistentNodeRunRecord[] {
    return this.repository.documentSnapshot().nodeRuns
      .filter((node) => node.graphRunId === graphRunId && node.retryCount > 0)
      .sort((left, right) => left.nodeRunId.localeCompare(right.nodeRunId));
  }

  inspectFailures(graphRunId: string): PersistentNodeRunRecord[] {
    return this.repository.documentSnapshot().nodeRuns
      .filter((node) => node.graphRunId === graphRunId && node.status === 'failed')
      .sort((left, right) => left.nodeRunId.localeCompare(right.nodeRunId));
  }

  inspectCalls(graphRunId: string): PersistentCallRecord[] {
    const document = this.repository.documentSnapshot();
    return [...document.modelCalls, ...document.toolCalls]
      .filter((call) => call.graphRunId === graphRunId)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.callId.localeCompare(right.callId));
  }

  inspectUsage(graphRunId: string): UsageSummary {
    return this.repository.usageSummary(graphRunId);
  }

  inspectPolicyDecisions(graphRunId: string): ExecutionEvent[] {
    return this.repository.listEvents(graphRunId).filter((event) => event.type === 'policy_decision');
  }

  inspectIdempotencyRecords(tenantId: string, page: PageRequest): Page<PersistentIdempotencyRecord> {
    const records = this.repository.documentSnapshot().idempotencyRecords
      .filter((record) => record.tenantId === tenantId)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.key.localeCompare(right.key));
    return paginate(records, page);
  }

  usageByNode(graphRunId: string): Record<string, UsageSummary> {
    const summary: Record<string, UsageSummary> = {};
    for (const record of this.repository.documentSnapshot().usageRecords.filter((usage) => usage.graphRunId === graphRunId)) {
      const key = record.nodeRunId ?? 'graph';
      const existing = summary[key] ?? {
        graphRunId,
        tokens: 0,
        costMicros: '0',
        currency: record.currency,
      };
      existing.tokens += record.tokens;
      existing.costMicros = addMicros(existing.costMicros, record.costMicros);
      summary[key] = existing;
    }
    return summary;
  }

  filterByStatus(status: GraphRunStatus, page: PageRequest): Page<PersistentGraphRunRecord> {
    return this.listGraphRuns({ status }, page);
  }
}

function paginate<T>(items: T[], page: PageRequest): Page<T> {
  if (!Number.isInteger(page.limit) || page.limit <= 0 || page.limit > 100) {
    throw new GraphKernelError('INVALID_PAGE_REQUEST', 'Page limit must be between 1 and 100');
  }
  const offset = page.cursor ? Number(page.cursor) : 0;
  if (!Number.isInteger(offset) || offset < 0) {
    throw new GraphKernelError('INVALID_PAGE_REQUEST', 'Page cursor must be a non-negative offset');
  }
  const paged = items.slice(offset, offset + page.limit);
  const nextOffset = offset + paged.length;
  return {
    items: paged,
    nextCursor: nextOffset < items.length ? String(nextOffset) : undefined,
  };
}
