import {
  GraphKernelError,
  NodeRegistry,
  isJsonObject,
  payloadOf,
  type JsonObject,
  type NodeExecutionContext,
  type NodeExecutionResult,
  type StatePatch,
} from '../graph-kernel';
import type { EditorialRepository } from './repository';
import type {
  CandidateScoreBreakdown,
  CitationRecord,
  EditorialDocument,
  EditorialIdFactory,
  EditorialNoteRecord,
  EditorialPolicyDecisionRecord,
  EditorialScope,
  EvidenceRecord,
  ManualSourceInput,
  ScriptDraftRecord,
  ScriptSegment,
  SourceItemRecord,
} from './types';
import { EDITORIAL_POLICY_VERSION } from './types';
import {
  parseManualSource,
  stableId,
  stableScriptVersionHash,
} from './validation';

export interface EditorialHandlerDependencies {
  repository: EditorialRepository;
  ids: EditorialIdFactory;
  now: () => string;
}

export function createEditorialNodeRegistry(dependencies: EditorialHandlerDependencies): NodeRegistry {
  const registry = new NodeRegistry();
  registry.registerNode('import_source_item', (context) => importSources(context, dependencies));
  registry.registerNode('evaluate_candidate', (context) => evaluateCandidate(context, dependencies));
  registry.registerNode('assess_corroboration', (context) => assessCorroboration(context, dependencies));
  registry.registerNode('apply_corroboration', (context) => applyCorroboration(context, dependencies));
  registry.registerNode('build_editorial_note', (context) => buildEditorialNote(context, dependencies));
  registry.registerNode('revise_editorial_note', (context) => reviseEditorialNote(context, dependencies));
  registry.registerNode('draft_script', (context) => draftScript(context, dependencies));
  registry.registerNode('revise_script', (context) => reviseScript(context, dependencies));
  registry.registerNode('persist_script_version', (context) => persistScriptVersion(context, dependencies));
  return registry;
}

async function importSources(
  context: NodeExecutionContext,
  dependencies: EditorialHandlerDependencies,
): Promise<NodeExecutionResult> {
  const input = requireObject(context.input, 'editorial graph input');
  const scope = scopeFromInput(input);
  const sourcesInput = requireArray(input.sources, 'sources').map((value, index) => parseManualSource(value, `sources[${index}]`));
  const claimsInput = requireArray(input.claims, 'claims');
  const now = dependencies.now();
  const result = await dependencies.repository.transaction(scope, (document) => {
    let run = document.runs.find((record) => record.id === context.graphRunId);
    if (run) return { run, sources: sourcesForRun(document, context.graphRunId), claims: claimsForRun(document, context.graphRunId) };
    run = {
      id: context.graphRunId,
      tenantId: scope.tenantId,
      userId: scope.userId,
      profileId: scope.profileId,
      identityVersionId: requireString(input, 'identityVersionId'),
      identityVersion: requireInteger(input, 'identityVersion'),
      status: 'running',
      sourceItemIds: [],
      createdAt: now,
      updatedAt: now,
    };
    document.runs.push(run);
    const sources = sourcesInput.map((source, index) => createSourceRecord(source, index, scope, context.graphRunId, now));
    const evidence = sourcesInput.map((source, index) => createEvidenceRecord(source, sources[index], index, scope, context.graphRunId, now));
    document.sources.push(...sources);
    document.evidence.push(...evidence);
    run.sourceItemIds = sources.map((source) => source.id);

    const claims = claimsInput.map((raw, claimIndex) => {
      const value = requireObject(raw, `claims[${claimIndex}]`);
      const evidenceIndexes = requireIntegerArray(value.evidenceIndexes, `claims[${claimIndex}].evidenceIndexes`, sources.length);
      const linkedEvidence = evidenceIndexes.map((index) => evidence[index]);
      const linkedSources = evidenceIndexes.map((index) => sources[index]);
      const sourceIds = [...new Set(linkedSources.map((source) => source.id))];
      return {
        id: stableId('claim', context.graphRunId, String(claimIndex), requireString(value, 'text')),
        tenantId: scope.tenantId,
        profileId: scope.profileId,
        graphRunId: context.graphRunId,
        text: requireString(value, 'text'),
        status: claimStatus(linkedSources),
        evidenceIds: linkedEvidence.map((record) => record.id),
        sourceItemIds: sourceIds,
        createdAt: now,
        updatedAt: now,
      } as const;
    });
    document.claims.push(...claims);
    for (const claim of claims) {
      document.citations.push(...citationsForClaim(claim, document, now));
    }
    const noteContent = requireObject(input.note, 'note');
    const note: EditorialNoteRecord = {
      id: stableId('editorial-note', context.graphRunId, '1'),
      tenantId: scope.tenantId,
      profileId: scope.profileId,
      graphRunId: context.graphRunId,
      candidateId: '',
      revision: 1,
      content: {
        headline: requireString(noteContent, 'headline'),
        summary: requireString(noteContent, 'summary'),
        whyItMatters: requireString(noteContent, 'whyItMatters'),
        angle: requireString(noteContent, 'angle'),
        stance: requireString(noteContent, 'stance'),
        counterArgument: requireString(noteContent, 'counterArgument'),
        safetyNotes: requireStringArray(noteContent.safetyNotes, 'safetyNotes'),
      },
      claimIds: claims.map((claim) => claim.id),
      citationIds: document.citations.filter((citation) => citation.graphRunId === context.graphRunId).map((citation) => citation.id),
      status: 'draft',
      createdAt: now,
      updatedAt: now,
    };
    document.notes.push(note);
    run.editorialNoteId = note.id;
    return { run, sources, claims };
  });
  context.recordToolCall(stableId('call', context.graphRunId, context.nodeId), payloadOf({
    capability: 'editorial_source_writer',
    sourceCount: result.sources.length,
    claimCount: result.claims.length,
    externalRequest: false,
  }));
  return {
    output: payloadOf({ sourceCount: result.sources.length, claimCount: result.claims.length }),
    patches: [
      replacePatch('/phase', 'evaluating_candidate'),
      replacePatch('/sourceCount', result.sources.length),
      replacePatch('/claimCount', result.claims.length),
    ],
    sideEffects: [{
      key: requireString(input, 'idempotencyKey'),
      description: 'Persist manual source evidence and claims',
      payload: payloadOf({ sourceCount: result.sources.length, claimCount: result.claims.length }),
    }],
    trace: { deterministic: true, operation: 'source_imported' },
  };
}

async function evaluateCandidate(
  context: NodeExecutionContext,
  dependencies: EditorialHandlerDependencies,
): Promise<NodeExecutionResult> {
  const scope = scopeFromState(context);
  const now = dependencies.now();
  const candidate = await dependencies.repository.transaction(scope, (document) => {
    const run = requireRun(document, context.graphRunId, scope);
    const existing = document.candidates.find((record) => record.graphRunId === context.graphRunId);
    if (existing) return existing;
    const sources = sourcesForRun(document, context.graphRunId);
    const claims = claimsForRun(document, context.graphRunId);
    const note = requireNote(document, run.editorialNoteId);
    const breakdown = scoreCandidate(sources, note.content.safetyNotes.length, note.content.whyItMatters, now);
    const score = Math.round(
      breakdown.relevance * 0.2 +
      breakdown.sourceQuality * 0.2 +
      breakdown.profileAlignment * 0.2 +
      breakdown.pedagogicalValue * 0.15 +
      breakdown.timeliness * 0.1 +
      breakdown.safety * 0.15,
    );
    const recommendation: 'advance' | 'review' | 'discard' = score >= 75
      ? 'advance'
      : score >= 50 ? 'review' : 'discard';
    const policyDecisionId = stableId('policy', context.graphRunId, EDITORIAL_POLICY_VERSION);
    const policy: EditorialPolicyDecisionRecord = {
      id: policyDecisionId,
      tenantId: scope.tenantId,
      profileId: scope.profileId,
      graphRunId: context.graphRunId,
      candidateId: stableId('candidate', context.graphRunId),
      policyVersion: EDITORIAL_POLICY_VERSION,
      allowed: recommendation !== 'discard',
      code: recommendation === 'advance' ? 'ADVANCE' : recommendation === 'review' ? 'REVIEW_REQUIRED' : 'DISCARD',
      reasons: policyReasons(breakdown, recommendation),
      createdAt: now,
    };
    const record = {
      id: policy.candidateId,
      tenantId: scope.tenantId,
      profileId: scope.profileId,
      graphRunId: context.graphRunId,
      title: note.content.headline,
      sourceItemIds: sources.map((source) => source.id),
      claimIds: claims.map((claim) => claim.id),
      score,
      scoreBreakdown: breakdown,
      recommendation,
      status: 'evaluated' as const,
      policyDecisionId,
      evaluatedAt: now,
    };
    document.policyDecisions.push(policy);
    document.candidates.push(record);
    run.candidateId = record.id;
    note.candidateId = record.id;
    run.updatedAt = now;
    return record;
  });
  if (candidate.recommendation === 'discard') {
    throw new GraphKernelError('EDITORIAL_POLICY_BLOCKED', 'The versioned editorial policy blocked this candidate');
  }
  return {
    output: payloadOf({ candidateId: candidate.id, score: candidate.score, recommendation: candidate.recommendation }),
    patches: [replacePatch('/phase', 'assessing_corroboration'), replacePatch('/candidateId', candidate.id)],
    trace: { deterministic: true, policyVersion: EDITORIAL_POLICY_VERSION, score: candidate.score },
  };
}

async function assessCorroboration(
  context: NodeExecutionContext,
  dependencies: EditorialHandlerDependencies,
): Promise<NodeExecutionResult> {
  const scope = scopeFromState(context);
  const assessment = await dependencies.repository.transaction(scope, (document) => {
    const run = requireRun(document, context.graphRunId, scope);
    const claims = claimsForRun(document, context.graphRunId);
    for (const claim of claims) {
      const sources = claim.sourceItemIds.map((id) => document.sources.find((source) => source.id === id)).filter(isDefined);
      claim.status = claimStatus(sources);
      claim.updatedAt = dependencies.now();
    }
    const sufficient = claims.length > 0 && claims.every((claim) => claim.status === 'corroborated');
    const candidate = requireCandidate(document, run.candidateId);
    candidate.status = sufficient ? 'ready_for_note' : 'needs_corroboration';
    run.status = sufficient ? 'running' : 'awaiting_corroboration';
    run.updatedAt = dependencies.now();
    return { sufficient, claims };
  });
  const unresolved = assessment.claims.filter((claim) => claim.status !== 'corroborated').map((claim) => claim.id);
  return {
    output: payloadOf({
      route: assessment.sufficient ? 'build_note' : 'review_corroboration',
      reviewGateId: 'corroboration_gate',
      requiredRole: 'editorial_reviewer',
      availableActions: ['edit_and_approve', 'reject', 'cancel'],
      unresolvedClaimIds: unresolved,
      corroborationRule: 'two_distinct_human_verified_publishers_per_claim',
    }),
    patches: [
      replacePatch('/phase', assessment.sufficient ? 'building_editorial_note' : 'awaiting_corroboration'),
      replacePatch('/corroborationStatus', assessment.sufficient ? 'corroborated' : 'required'),
    ],
    trace: { deterministic: true, corroborated: assessment.sufficient, unresolvedCount: unresolved.length },
  };
}

async function applyCorroboration(
  context: NodeExecutionContext,
  dependencies: EditorialHandlerDependencies,
): Promise<NodeExecutionResult> {
  const scope = scopeFromState(context);
  const decision = requireObject(context.input, 'corroboration decision');
  const payload = requireObject(decision.payload, 'corroboration payload');
  const verifiedSourceIds = requireStringArray(payload.verifiedSourceIds, 'verified source IDs');
  const newSourceInputs = requireArray(payload.sources, 'corroborating sources').map((value, index) => parseManualSource(value, `sources[${index}]`));
  const links = requireArray(payload.claimEvidence, 'claimEvidence');
  const reviewTaskId = requireString(payload, 'reviewTaskId');
  const reviewerId = requireString(payload, 'reviewerId');
  if (requireString(payload, 'reviewerRole') !== 'editorial_reviewer') {
    throw new GraphKernelError('REVIEW_ROLE_REQUIRED', 'Source verification requires editorial_reviewer');
  }
  const now = dependencies.now();
  const sourceCount = await dependencies.repository.transaction(scope, (document) => {
    const run = requireRun(document, context.graphRunId, scope);
    const existingSources = sourcesForRun(document, context.graphRunId);
    const existingById = new Map(existingSources.map((source) => [source.id, source]));
    for (const sourceId of verifiedSourceIds) {
      const source = existingById.get(sourceId);
      if (!source) throw new GraphKernelError('EDITORIAL_SOURCE_NOT_FOUND', `Source ${sourceId} does not belong to this run`);
      source.verificationStatus = 'human_verified';
      source.verifiedAt = now;
      source.verifiedBy = reviewerId;
      source.verificationReviewTaskId = reviewTaskId;
    }
    const knownUrls = new Set(existingSources.map((source) => comparableSourceUrl(source.sourceUrl)));
    for (const source of newSourceInputs) {
      const comparableUrl = comparableSourceUrl(source.sourceUrl);
      if (knownUrls.has(comparableUrl)) {
        throw new GraphKernelError('DUPLICATE_EDITORIAL_SOURCE', 'A corroborating source URL already exists in this run');
      }
      knownUrls.add(comparableUrl);
    }
    const newSources = newSourceInputs.map((source, index) => createSourceRecord(
      source,
      existingSources.length + index,
      scope,
      context.graphRunId,
      now,
      'corroborating',
    ));
    for (const source of newSources) {
      source.verifiedAt = now;
      source.verifiedBy = reviewerId;
      source.verificationReviewTaskId = reviewTaskId;
    }
    const newEvidence = newSourceInputs.map((source, index) => createEvidenceRecord(
      source,
      newSources[index],
      existingSources.length + index,
      scope,
      context.graphRunId,
      now,
    ));
    document.sources.push(...newSources);
    document.evidence.push(...newEvidence);
    run.sourceItemIds.push(...newSources.map((source) => source.id));
    for (const raw of links) {
      const link = requireObject(raw, 'claimEvidence entry');
      const claimId = requireString(link, 'claimId');
      const claim = document.claims.find((record) => record.id === claimId && record.graphRunId === context.graphRunId);
      if (!claim) throw new GraphKernelError('EDITORIAL_CLAIM_NOT_FOUND', `Claim ${claimId} does not belong to this run`);
      const indexes = requireIntegerArray(link.evidenceIndexes, 'evidenceIndexes', newSources.length);
      for (const index of indexes) {
        const evidence = newEvidence[index];
        const source = newSources[index];
        if (!claim.evidenceIds.includes(evidence.id)) claim.evidenceIds.push(evidence.id);
        if (!claim.sourceItemIds.includes(source.id)) claim.sourceItemIds.push(source.id);
      }
      claim.updatedAt = now;
      document.citations = document.citations.filter((citation) => citation.claimId !== claim.id);
      document.citations.push(...citationsForClaim(claim, document, now));
    }
    const note = requireNote(document, run.editorialNoteId);
    note.citationIds = document.citations.filter((citation) => citation.graphRunId === context.graphRunId).map((citation) => citation.id);
    run.updatedAt = now;
    return run.sourceItemIds.length;
  });
  return {
    output: payloadOf({ sourceCount, route: 'reassess_corroboration' }),
    patches: [replacePatch('/phase', 'reassessing_corroboration'), replacePatch('/sourceCount', sourceCount)],
    trace: { deterministic: true, operation: 'corroboration_applied' },
  };
}

async function buildEditorialNote(
  context: NodeExecutionContext,
  dependencies: EditorialHandlerDependencies,
): Promise<NodeExecutionResult> {
  const scope = scopeFromState(context);
  const note = await dependencies.repository.transaction(scope, (document) => {
    const run = requireRun(document, context.graphRunId, scope);
    const candidate = requireCandidate(document, run.candidateId);
    const record = requireNote(document, run.editorialNoteId);
    const claims = claimsForRun(document, context.graphRunId);
    if (claims.some((claim) => claim.status !== 'corroborated')) {
      throw new GraphKernelError('UNSUPPORTED_EDITORIAL_CLAIM', 'Every editorial claim must be corroborated before review');
    }
    if (record.citationIds.length < claims.length * 2) {
      throw new GraphKernelError('EDITORIAL_CITATION_MISSING', 'Every claim requires source citations');
    }
    record.status = 'pending_review';
    record.updatedAt = dependencies.now();
    candidate.status = 'in_review';
    run.status = 'awaiting_editorial_review';
    run.updatedAt = dependencies.now();
    return record;
  });
  return {
    output: payloadOf({
      editorialNoteId: note.id,
      reviewGateId: 'editorial_approval_gate',
      requiredRole: 'editorial_reviewer',
      availableActions: ['approve', 'reject', 'request_revision', 'cancel'],
      claimIds: note.claimIds,
      citationIds: note.citationIds,
    }),
    patches: [replacePatch('/phase', 'awaiting_editorial_review'), replacePatch('/editorialNoteId', note.id)],
    trace: { deterministic: true, operation: 'editorial_note_built' },
  };
}

async function reviseEditorialNote(
  context: NodeExecutionContext,
  dependencies: EditorialHandlerDependencies,
): Promise<NodeExecutionResult> {
  const scope = scopeFromState(context);
  const decision = requireObject(context.input, 'editorial review decision');
  const notes = optionalString(decision.notes) ?? 'Revisión editorial solicitada.';
  const revised = await dependencies.repository.transaction(scope, (document) => {
    const run = requireRun(document, context.graphRunId, scope);
    const current = requireNote(document, run.editorialNoteId);
    current.status = 'revision_requested';
    current.updatedAt = dependencies.now();
    const record: EditorialNoteRecord = {
      ...current,
      id: stableId('editorial-note', context.graphRunId, String(current.revision + 1)),
      revision: current.revision + 1,
      parentNoteId: current.id,
      content: {
        ...current.content,
        safetyNotes: [...current.content.safetyNotes, `Revisión humana: ${notes}`],
      },
      status: 'pending_review',
      reviewTaskId: undefined,
      createdAt: dependencies.now(),
      updatedAt: dependencies.now(),
    };
    document.notes.push(record);
    run.editorialNoteId = record.id;
    run.updatedAt = dependencies.now();
    return record;
  });
  return {
    output: payloadOf({
      editorialNoteId: revised.id,
      reviewGateId: 'editorial_approval_gate',
      requiredRole: 'editorial_reviewer',
      availableActions: ['approve', 'reject', 'request_revision', 'cancel'],
      revision: revised.revision,
    }),
    patches: [replacePatch('/phase', 'awaiting_editorial_review'), replacePatch('/editorialNoteId', revised.id)],
    trace: { deterministic: true, operation: 'editorial_note_revised' },
  };
}

async function draftScript(
  context: NodeExecutionContext,
  dependencies: EditorialHandlerDependencies,
): Promise<NodeExecutionResult> {
  return createScriptDraft(context, dependencies, false);
}

async function reviseScript(
  context: NodeExecutionContext,
  dependencies: EditorialHandlerDependencies,
): Promise<NodeExecutionResult> {
  return createScriptDraft(context, dependencies, true);
}

async function createScriptDraft(
  context: NodeExecutionContext,
  dependencies: EditorialHandlerDependencies,
  revision: boolean,
): Promise<NodeExecutionResult> {
  const scope = scopeFromState(context);
  const decision = requireObject(context.input, 'review decision');
  const reviewTaskId = requireString(requireObject(decision.payload, 'review payload'), 'reviewTaskId');
  const reviewerRole = requireString(decision, 'reviewerRole');
  if (revision && reviewerRole !== 'script_reviewer') {
    throw new GraphKernelError('REVIEW_ROLE_REQUIRED', 'Script revision requires script_reviewer');
  }
  if (!revision && reviewerRole !== 'editorial_reviewer') {
    throw new GraphKernelError('REVIEW_ROLE_REQUIRED', 'Drafting requires an approved editorial review');
  }
  const script = await dependencies.repository.transaction(scope, (document) => {
    const run = requireRun(document, context.graphRunId, scope);
    const note = requireNote(document, run.editorialNoteId);
    if (!revision) {
      note.status = 'approved';
      note.reviewTaskId = reviewTaskId;
      requireCandidate(document, run.candidateId).status = 'approved';
    }
    const current = run.scriptDraftId ? document.scriptDrafts.find((record) => record.id === run.scriptDraftId) : undefined;
    if (revision && !current) throw new GraphKernelError('SCRIPT_DRAFT_NOT_FOUND', 'Current script draft is missing');
    if (current) {
      current.status = 'revision_requested';
      current.updatedAt = dependencies.now();
    }
    const claims = claimsForRun(document, context.graphRunId);
    const citations = document.citations.filter((citation) => citation.graphRunId === context.graphRunId);
    assertCitationCoverage(claims.map((claim) => claim.id), citations);
    const nextRevision = (current?.revision ?? 0) + 1;
    const record: ScriptDraftRecord = {
      id: stableId('script-draft', context.graphRunId, String(nextRevision)),
      tenantId: scope.tenantId,
      profileId: scope.profileId,
      graphRunId: context.graphRunId,
      editorialNoteId: note.id,
      revision: nextRevision,
      parentScriptId: current?.id,
      title: note.content.headline,
      segments: scriptSegments(note, claims.map((claim) => ({ id: claim.id, text: claim.text })), citations, revision ? optionalString(decision.notes) : undefined),
      status: 'pending_review',
      createdAt: dependencies.now(),
      updatedAt: dependencies.now(),
    };
    document.scriptDrafts.push(record);
    run.scriptDraftId = record.id;
    run.status = 'awaiting_script_review';
    run.updatedAt = dependencies.now();
    return record;
  });
  context.recordModelCall(stableId('call', context.graphRunId, context.nodeId, String(script.revision)), payloadOf({
    provider: 'deterministic',
    model: 'editorial-template-v1',
    structuredOutput: true,
    externalRequest: false,
    costMicros: '0',
  }));
  return {
    output: payloadOf({
      scriptDraftId: script.id,
      reviewGateId: 'script_approval_gate',
      requiredRole: 'script_reviewer',
      availableActions: ['approve', 'reject', 'request_revision', 'cancel'],
      revision: script.revision,
    }),
    patches: [replacePatch('/phase', 'awaiting_script_review'), replacePatch('/scriptDraftId', script.id)],
    tokenUsage: 0,
    cost: 0,
    trace: { deterministic: true, operation: revision ? 'script_revised' : 'script_drafted' },
  };
}

async function persistScriptVersion(
  context: NodeExecutionContext,
  dependencies: EditorialHandlerDependencies,
): Promise<NodeExecutionResult> {
  const scope = scopeFromState(context);
  const decision = requireObject(context.input, 'script review decision');
  const payload = requireObject(decision.payload, 'script review payload');
  const reviewTaskId = requireString(payload, 'reviewTaskId');
  const reviewerId = requireString(decision, 'reviewerId');
  const reviewerRole = requireString(decision, 'reviewerRole');
  if (reviewerRole !== 'script_reviewer') {
    throw new GraphKernelError('REVIEW_ROLE_REQUIRED', 'Script approval requires script_reviewer');
  }
  const version = await dependencies.repository.transaction(scope, (document) => {
    const run = requireRun(document, context.graphRunId, scope);
    const existing = document.scriptVersions.find((record) => record.graphRunId === context.graphRunId);
    if (existing) return existing;
    const draft = document.scriptDrafts.find((record) => record.id === run.scriptDraftId);
    if (!draft || draft.status !== 'pending_review') throw new GraphKernelError('SCRIPT_DRAFT_NOT_REVIEWABLE', 'Current script is not reviewable');
    const citations = document.citations.filter((citation) => citation.graphRunId === context.graphRunId);
    const claimIds = claimsForRun(document, context.graphRunId).map((claim) => claim.id);
    assertCitationCoverage(claimIds, citations);
    const unsigned = {
      id: stableId('script-version', context.graphRunId, '1'),
      tenantId: scope.tenantId,
      profileId: scope.profileId,
      graphRunId: context.graphRunId,
      scriptDraftId: draft.id,
      editorialNoteId: draft.editorialNoteId,
      version: 1,
      title: draft.title,
      segments: draft.segments,
      citations,
      approval: {
        reviewTaskId,
        reviewerId,
        reviewerRole: 'script_reviewer' as const,
        action: 'approve' as const,
        notes: optionalString(decision.notes),
        approvedAt: dependencies.now(),
      },
      createdAt: dependencies.now(),
    };
    const record = { ...unsigned, immutableHash: stableScriptVersionHash(unsigned) };
    document.scriptVersions.push(record);
    draft.status = 'approved';
    draft.reviewTaskId = reviewTaskId;
    draft.updatedAt = dependencies.now();
    run.scriptVersionId = record.id;
    run.status = 'completed';
    run.pendingReviewTaskId = undefined;
    run.updatedAt = dependencies.now();
    return record;
  });
  context.recordToolCall(stableId('call', context.graphRunId, context.nodeId), payloadOf({
    capability: 'editorial_script_writer',
    scriptVersionId: version.id,
    externalRequest: false,
  }));
  return {
    output: payloadOf({ scriptVersionId: version.id, version: version.version }),
    patches: [replacePatch('/phase', 'completed'), replacePatch('/scriptVersionId', version.id)],
    sideEffects: [{
      key: requireString(payload, 'idempotencyKey'),
      description: 'Persist immutable approved ScriptVersion',
      payload: payloadOf({ scriptVersionId: version.id }),
    }],
    trace: { deterministic: true, operation: 'script_version_persisted' },
  };
}

function createSourceRecord(
  source: ManualSourceInput,
  index: number,
  scope: EditorialScope,
  graphRunId: string,
  now: string,
  role: SourceItemRecord['role'] = index === 0 ? 'primary' : 'corroborating',
): SourceItemRecord {
  return {
    id: stableId('source', graphRunId, String(index), source.sourceUrl),
    tenantId: scope.tenantId,
    profileId: scope.profileId,
    graphRunId,
    role,
    title: source.title,
    sourceName: source.sourceName,
    sourceUrl: source.sourceUrl,
    publishedAt: source.publishedAt,
    importedAt: now,
    importedBy: scope.userId,
    verificationStatus: source.verificationStatus,
    dataClassification: 'untrusted_manual_metadata',
    mock: source.mock ?? false,
  };
}

function createEvidenceRecord(
  source: ManualSourceInput,
  sourceRecord: SourceItemRecord,
  index: number,
  scope: EditorialScope,
  graphRunId: string,
  now: string,
): EvidenceRecord {
  return {
    id: stableId('editorial-evidence', graphRunId, String(index), source.evidenceText),
    tenantId: scope.tenantId,
    profileId: scope.profileId,
    graphRunId,
    sourceItemId: sourceRecord.id,
    kind: source.evidenceKind,
    text: source.evidenceText,
    capturedAt: now,
    capturedBy: scope.userId,
  };
}

function citationsForClaim(
  claim: { id: string; tenantId: string; profileId: string; graphRunId: string; sourceItemIds: string[] },
  document: EditorialDocument,
  now: string,
): CitationRecord[] {
  return claim.sourceItemIds.map((sourceItemId) => {
    const source = document.sources.find((record) => record.id === sourceItemId);
    if (!source) throw new GraphKernelError('EDITORIAL_SOURCE_NOT_FOUND', `Source ${sourceItemId} is missing`);
    return {
      id: stableId('citation', claim.id, source.id),
      tenantId: claim.tenantId,
      profileId: claim.profileId,
      graphRunId: claim.graphRunId,
      claimId: claim.id,
      sourceItemId: source.id,
      spoken: `Según ${source.sourceName},`,
      onScreen: `Fuente: ${source.sourceName}`,
      sourceUrl: source.sourceUrl,
      createdAt: now,
    };
  });
}

function scoreCandidate(
  sources: SourceItemRecord[],
  safetyNoteCount: number,
  whyItMatters: string,
  now: string,
): CandidateScoreBreakdown {
  const verified = sources.filter((source) => source.verificationStatus === 'human_verified').length;
  const evaluatedAt = new Date(now).getTime();
  const recent = sources.filter((source) => {
    if (!source.publishedAt) return false;
    return Math.abs(evaluatedAt - new Date(source.publishedAt).getTime()) <= 30 * 24 * 60 * 60 * 1000;
  }).length;
  return {
    relevance: 75,
    sourceQuality: Math.round((verified / sources.length) * 100),
    profileAlignment: 80,
    pedagogicalValue: whyItMatters.length >= 40 ? 85 : 60,
    timeliness: sources.some((source) => source.mock) ? 70 : recent ? 90 : 60,
    safety: safetyNoteCount >= 1 ? 100 : 0,
  };
}

function policyReasons(breakdown: CandidateScoreBreakdown, recommendation: 'advance' | 'review' | 'discard'): string[] {
  const reasons = [`Recommendation ${recommendation} under ${EDITORIAL_POLICY_VERSION}.`];
  if (breakdown.sourceQuality < 70) reasons.push('Source verification requires explicit corroboration review.');
  if (breakdown.safety < 100) reasons.push('Safety notes are incomplete.');
  if (breakdown.pedagogicalValue >= 80) reasons.push('The note records explicit audience value.');
  return reasons;
}

function claimStatus(sources: SourceItemRecord[]) {
  const verifiedSources = sources.filter((source) => source.verificationStatus === 'human_verified');
  const verifiedUrls = new Set(verifiedSources.map((source) => comparableSourceUrl(source.sourceUrl)));
  const verifiedPublishers = new Set(verifiedSources.map((source) => comparablePublisher(source.sourceName)));
  if (verifiedUrls.size >= 2 && verifiedPublishers.size >= 2) return 'corroborated' as const;
  if (sources.length >= 1) return 'single_source' as const;
  return 'unsupported' as const;
}

function comparableSourceUrl(value: string): string {
  const url = new URL(value);
  url.hash = '';
  return url.toString();
}

function comparablePublisher(value: string): string {
  return value.trim().toLocaleLowerCase('es').replace(/\s+/g, ' ');
}

function scriptSegments(
  note: EditorialNoteRecord,
  claims: Array<{ id: string; text: string }>,
  citations: CitationRecord[],
  revisionNotes?: string,
): ScriptSegment[] {
  const citationIds = (claimId: string) => citations.filter((citation) => citation.claimId === claimId).map((citation) => citation.id);
  const first = claims[0];
  const remaining = claims.slice(1);
  const segments: ScriptSegment[] = [
    {
      id: stableId('segment', note.id, 'hook'), order: 1, kind: 'hook',
      narration: note.content.headline,
      claimIds: [], spokenCitationIds: [], onScreenCitationIds: [],
    },
    {
      id: stableId('segment', note.id, 'context'), order: 2, kind: 'context',
      narration: `${first.text} ${citations.find((citation) => citation.claimId === first.id)?.spoken ?? ''}`.trim(),
      claimIds: [first.id], spokenCitationIds: citationIds(first.id), onScreenCitationIds: citationIds(first.id),
    },
    {
      id: stableId('segment', note.id, 'analysis'), order: 3, kind: 'analysis',
      narration: `${note.content.angle} ${note.content.stance}`,
      claimIds: remaining.map((claim) => claim.id),
      spokenCitationIds: remaining.flatMap((claim) => citationIds(claim.id)),
      onScreenCitationIds: remaining.flatMap((claim) => citationIds(claim.id)),
    },
    {
      id: stableId('segment', note.id, 'counterpoint'), order: 4, kind: 'counterpoint',
      narration: note.content.counterArgument,
      claimIds: [], spokenCitationIds: [], onScreenCitationIds: [],
    },
    {
      id: stableId('segment', note.id, 'close'), order: 5, kind: 'close',
      narration: `${note.content.whyItMatters}${revisionNotes ? ` Revisión aplicada: ${revisionNotes}` : ''}`,
      claimIds: [], spokenCitationIds: [], onScreenCitationIds: [],
    },
  ];
  return segments;
}

function assertCitationCoverage(claimIds: string[], citations: CitationRecord[]): void {
  for (const claimId of claimIds) {
    const claimCitations = citations.filter((citation) => citation.claimId === claimId);
    if (claimCitations.length < 2 || claimCitations.some((citation) => !citation.spoken.trim() || !citation.onScreen.trim())) {
      throw new GraphKernelError(
        'SCRIPT_CITATION_COVERAGE_FAILED',
        `Claim ${claimId} lacks two spoken and on-screen citations`,
      );
    }
  }
}

function scopeFromInput(input: JsonObject): EditorialScope {
  return {
    tenantId: requireString(input, 'tenantId'),
    userId: requireString(input, 'userId'),
    profileId: requireString(input, 'profileId'),
    roles: ['profile_owner'],
  };
}

function scopeFromState(context: NodeExecutionContext): EditorialScope {
  return {
    tenantId: stateString(context, 'tenantId'),
    userId: stateString(context, 'userId'),
    profileId: stateString(context, 'profileId'),
    roles: ['profile_owner'],
  };
}

function requireRun(document: EditorialDocument, graphRunId: string, scope: EditorialScope) {
  const run = document.runs.find((record) => record.id === graphRunId);
  if (!run || run.tenantId !== scope.tenantId || run.profileId !== scope.profileId) {
    throw new GraphKernelError('EDITORIAL_RUN_NOT_FOUND', `Run ${graphRunId} was not found in scope`);
  }
  return run;
}

function requireCandidate(document: EditorialDocument, candidateId?: string) {
  const candidate = document.candidates.find((record) => record.id === candidateId);
  if (!candidate) throw new GraphKernelError('EDITORIAL_CANDIDATE_NOT_FOUND', 'Editorial candidate is missing');
  return candidate;
}

function requireNote(document: EditorialDocument, noteId?: string) {
  const note = document.notes.find((record) => record.id === noteId);
  if (!note) throw new GraphKernelError('EDITORIAL_NOTE_NOT_FOUND', 'Editorial note is missing');
  return note;
}

function sourcesForRun(document: EditorialDocument, graphRunId: string) {
  return document.sources.filter((record) => record.graphRunId === graphRunId);
}

function claimsForRun(document: EditorialDocument, graphRunId: string) {
  return document.claims.filter((record) => record.graphRunId === graphRunId);
}

function replacePatch(path: string, value: string | number): StatePatch {
  return { op: 'replace', path, value };
}

function stateString(context: NodeExecutionContext, key: string): string {
  const value = context.state.data[key];
  if (typeof value !== 'string') throw new GraphKernelError('EDITORIAL_STATE_INVALID', `${key} is missing from state`);
  return value;
}

function requireObject(input: unknown, label: string): JsonObject {
  if (!isJsonObject(input)) throw new GraphKernelError('EDITORIAL_INPUT_INVALID', `${label} must be an object`);
  return input;
}

function requireArray(input: unknown, label: string): unknown[] {
  if (!Array.isArray(input)) throw new GraphKernelError('EDITORIAL_INPUT_INVALID', `${label} must be an array`);
  return input;
}

function requireString(input: JsonObject, key: string): string {
  const value = input[key];
  if (typeof value !== 'string' || !value.trim()) throw new GraphKernelError('EDITORIAL_INPUT_INVALID', `${key} is required`);
  return value.trim();
}

function optionalString(input: unknown): string | undefined {
  return typeof input === 'string' && input.trim() ? input.trim() : undefined;
}

function requireInteger(input: JsonObject, key: string): number {
  const value = input[key];
  if (!Number.isSafeInteger(value)) throw new GraphKernelError('EDITORIAL_INPUT_INVALID', `${key} must be an integer`);
  return Number(value);
}

function requireIntegerArray(input: unknown, label: string, upperBound: number): number[] {
  if (!Array.isArray(input) || input.some((value) => !Number.isSafeInteger(value) || Number(value) < 0 || Number(value) >= upperBound)) {
    throw new GraphKernelError('EDITORIAL_INPUT_INVALID', `${label} contains invalid indexes`);
  }
  return [...new Set(input.map(Number))];
}

function requireStringArray(input: unknown, label: string): string[] {
  if (!Array.isArray(input) || input.some((value) => typeof value !== 'string' || !value.trim())) {
    throw new GraphKernelError('EDITORIAL_INPUT_INVALID', `${label} must contain text`);
  }
  return input.map((value) => String(value).trim());
}

function isDefined<T>(value: T | undefined): value is T {
  return value !== undefined;
}
