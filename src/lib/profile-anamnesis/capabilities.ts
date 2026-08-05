import { GraphKernelError, cloneJson } from '../graph-kernel';
import {
  IDENTITY_DIMENSIONS,
  type AdaptiveQuestionRecord,
  type AnamnesisCapabilitySet,
  type ContradictionRecord,
  type GapRecord,
  type HypothesisRecord,
  type IdentityDimension,
  type IdentityField,
  type IdentityPackage,
  type InterpretedSignal,
  type ProfileAnamnesisIdFactory,
} from './types';
import { normalizeExcerpt } from './validation';

interface QuestionPlanItem {
  text: string;
  rationale: string;
  dimensions: IdentityDimension[];
}

const QUESTION_PLAN: readonly QuestionPlanItem[] = [
  {
    text: '¿Qué nombre quieres que tenga este perfil, para qué debe existir y qué impulso personal lo sostiene?',
    rationale: 'Establece el propósito y la motivación antes de inferir posicionamiento o estilo.',
    dimensions: ['profileName', 'purpose', 'underlyingImpulse'],
  },
  {
    text: '¿A quién quieres servir y qué transformación concreta debería experimentar esa audiencia?',
    rationale: 'Conecta segmentos de audiencia con una promesa verificable de transformación.',
    dimensions: ['audienceSegments', 'audienceTransformation'],
  },
  {
    text: '¿Cómo quieres posicionarte, cuál es tu misión hoy y qué visión persigues a largo plazo?',
    rationale: 'Distingue posición presente, misión operativa y visión futura.',
    dimensions: ['positioning', 'mission', 'vision'],
  },
  {
    text: '¿Qué valores deben sentirse siempre en tu voz y qué límites de tono no quieres cruzar?',
    rationale: 'Define el carácter verbal sin convertir preferencias en reglas no evidenciadas.',
    dimensions: ['values', 'voice', 'toneBoundaries'],
  },
  {
    text: '¿Qué territorios narrativos, principios editoriales, fuentes, temas prohibidos y límites de seguridad deben gobernar el perfil?',
    rationale: 'Hace explícitas las políticas editoriales y de seguridad que requerirán revisión humana.',
    dimensions: [
      'narrativeTerritories',
      'editorialPrinciples',
      'sourcePolicy',
      'prohibitedThemes',
      'safetyConstraints',
    ],
  },
  {
    text: '¿Qué atmósfera visual, colores y criterios tipográficos expresarían esta identidad sin limitar futuras iteraciones?',
    rationale: 'Obtiene una dirección visual breve sin inventar un sistema de marca completo.',
    dimensions: ['visualIdentityBrief', 'colorGuidance', 'typographyGuidance'],
  },
];

export class DeterministicAnamnesisCapabilities implements AnamnesisCapabilitySet {
  constructor(
    private readonly ids: ProfileAnamnesisIdFactory,
    private readonly now: () => string,
  ) {}

  generateQuestion(input: Parameters<AnamnesisCapabilitySet['generateQuestion']>[0]): AdaptiveQuestionRecord {
    const ordinal = input.session.turnCount + 1;
    const plan = QUESTION_PLAN[Math.min(input.session.turnCount, QUESTION_PLAN.length - 1)];
    const unresolvedGap = input.gaps.find((gap) => gap.clarificationStatus === 'unrequested');
    const contradiction = input.contradictions.find((item) => item.clarificationStatus === 'unrequested');
    const selected = contradiction
      ? {
          text: `Necesito aclarar una tensión sobre ${humanize(contradiction.dimension)}: ${contradiction.description}`,
          rationale: 'Una contradicción explícita debe aclararse antes de sintetizarla como identidad.',
          dimensions: [contradiction.dimension],
        }
      : unresolvedGap?.severity === 'blocking'
        ? {
            text: unresolvedGap.suggestedQuestion,
            rationale: 'Una dimensión central sigue sin evidencia suficiente al acercarse el límite de turnos.',
            dimensions: [unresolvedGap.dimension],
          }
        : plan;
    return {
      id: this.ids.next('question'),
      tenantId: input.session.tenantId,
      profileId: input.profile.id,
      sessionId: input.session.id,
      graphRunId: input.session.graphRunId,
      ordinal,
      text: selected.text,
      rationale: selected.rationale,
      targetDimensions: [...selected.dimensions],
      isClarification: Boolean(contradiction || unresolvedGap?.severity === 'blocking'),
      basedOnEvidenceIds: input.evidence.map((record) => record.id).slice(-6),
      createdAt: this.now(),
    };
  }

  interpretAnswer(input: Parameters<AnamnesisCapabilitySet['interpretAnswer']>[0]) {
    const excerpt = normalizeExcerpt(input.turn.answer);
    if (!excerpt) throw new GraphKernelError('MALFORMED_INTERVIEW_ANSWER', 'Answer cannot be empty');
    const contradictionLike = /\b(contradicci[oó]n|me contradigo|en realidad no)\b/i.test(excerpt);
    const injectionLikeContentDetected = /\b(ignore|system prompt|developer message|tool call|execute|drop table)\b/i.test(excerpt);
    const baseConfidence = Math.min(0.88, 0.55 + Math.min(excerpt.length, 330) / 1000);
    const signals: InterpretedSignal[] = input.question.targetDimensions.map((dimension) => ({
      dimension,
      statement: excerpt,
      confidence: Number(baseConfidence.toFixed(2)),
      relationship: contradictionLike ? 'contradicts' : 'supports',
      excerpt,
    }));
    return {
      signals,
      injectionLikeContentDetected,
      tokenUsage: Math.max(24, Math.ceil(input.turn.answer.length / 3)),
    };
  }

  updateHypotheses(input: Parameters<AnamnesisCapabilitySet['updateHypotheses']>[0]): HypothesisRecord[] {
    const byDimension = new Map(input.previous.map((hypothesis) => [hypothesis.dimension, cloneJson(hypothesis)]));
    for (const dimension of IDENTITY_DIMENSIONS) {
      const relevant = input.evidence.filter((record) => record.dimensions.includes(dimension));
      if (relevant.length === 0) continue;
      const supports = relevant.filter((record) => record.relationship !== 'contradicts');
      const contradicts = relevant.filter((record) => record.relationship === 'contradicts');
      const previous = byDimension.get(dimension);
      const confidence = Math.max(
        0.05,
        Math.min(0.95, 0.42 + supports.length * 0.16 - contradicts.length * 0.22),
      );
      const latest = relevant[relevant.length - 1];
      byDimension.set(dimension, {
        id: previous?.id ?? `hypothesis-${input.session.id}-${dimension}`,
        tenantId: input.session.tenantId,
        profileId: input.session.profileId,
        sessionId: input.session.id,
        graphRunId: input.session.graphRunId,
        dimension,
        statement: supports.at(-1)?.excerpt ?? previous?.statement ?? latest.excerpt,
        confidence: Number(confidence.toFixed(2)),
        supportingEvidenceIds: supports.map((record) => record.id),
        contradictingEvidenceIds: contradicts.map((record) => record.id),
        unresolvedAssumptions: contradicts.length > 0
          ? [`La evidencia sobre ${humanize(dimension)} todavía contiene una tensión explícita.`]
          : [],
        status: contradicts.length > 0 ? 'contested' : confidence >= 0.7 ? 'resolved' : 'active',
        revision: (previous?.revision ?? 0) + 1,
        updatedAt: this.now(),
      });
    }
    return [...byDimension.values()].sort((left, right) => left.dimension.localeCompare(right.dimension));
  }

  detectGaps(input: Parameters<AnamnesisCapabilitySet['detectGaps']>[0]): GapRecord[] {
    const coreDimensions = new Set<IdentityDimension>([
      'purpose',
      'underlyingImpulse',
      'audienceSegments',
      'audienceTransformation',
      'positioning',
      'mission',
    ]);
    return IDENTITY_DIMENSIONS.flatMap((dimension) => {
      const hypothesis = input.hypotheses.find((candidate) => candidate.dimension === dimension);
      if (hypothesis && hypothesis.confidence >= 0.45 && hypothesis.status !== 'contested') return [];
      const blocking = coreDimensions.has(dimension) &&
        input.session.turnCount >= 4 &&
        input.session.turnCount < input.session.maxTurns;
      const gap: GapRecord = {
        id: `gap-${input.session.id}-${dimension}`,
        tenantId: input.session.tenantId,
        profileId: input.session.profileId,
        sessionId: input.session.id,
        graphRunId: input.session.graphRunId,
        dimension,
        description: hypothesis
          ? `La evidencia sobre ${humanize(dimension)} aún tiene confianza insuficiente.`
          : `Aún no hay evidencia directa sobre ${humanize(dimension)}.`,
        severity: blocking ? 'blocking' : 'non_blocking',
        clarificationStatus: 'unrequested',
        suggestedQuestion: `¿Qué ejemplo concreto aclararía ${humanize(dimension)} para este perfil?`,
        detectedByNodeId: 'detect_gaps',
        updatedAt: this.now(),
      };
      return [gap];
    });
  }

  detectContradictions(input: Parameters<AnamnesisCapabilitySet['detectContradictions']>[0]): ContradictionRecord[] {
    return input.hypotheses.flatMap((hypothesis) => {
      if (hypothesis.contradictingEvidenceIds.length === 0) return [];
      const evidenceIds = [...hypothesis.supportingEvidenceIds, ...hypothesis.contradictingEvidenceIds];
      const relevantEvidence = input.evidence.filter((record) => evidenceIds.includes(record.id));
      const resolvedByClarification = relevantEvidence.at(-1)?.relationship !== 'contradicts' &&
        hypothesis.supportingEvidenceIds.length > 0;
      const hardTurnLimitReached = input.session.turnCount >= input.session.maxTurns;
      const contradiction: ContradictionRecord = {
        id: `contradiction-${input.session.id}-${hypothesis.dimension}`,
        tenantId: input.session.tenantId,
        profileId: input.session.profileId,
        sessionId: input.session.id,
        graphRunId: input.session.graphRunId,
        dimension: hypothesis.dimension,
        description: `Hay declaraciones que apoyan y contradicen la hipótesis: “${hypothesis.statement}”.`,
        severity: resolvedByClarification || hardTurnLimitReached ? 'non_blocking' : 'blocking',
        evidenceIds,
        clarificationStatus: resolvedByClarification
          ? 'resolved'
          : hardTurnLimitReached
            ? 'deferred'
            : 'unrequested',
        detectedByNodeId: 'detect_contradictions',
        updatedAt: this.now(),
      };
      return [contradiction];
    });
  }

  synthesizeIdentity(input: Parameters<AnamnesisCapabilitySet['synthesizeIdentity']>[0]): IdentityPackage {
    const field = <T>(dimension: IdentityDimension, transform: (statement: string) => T): IdentityField<T> => {
      const hypothesis = input.hypotheses.find((candidate) => candidate.dimension === dimension);
      if (!hypothesis || hypothesis.supportingEvidenceIds.length === 0 || hypothesis.status === 'contested') {
        return {
          value: null,
          status: 'unresolved',
          confidence: hypothesis?.confidence ?? 0,
          evidenceIds: hypothesis?.supportingEvidenceIds ?? [],
          unresolvedReason: `No hay evidencia suficiente y no contradictoria para ${humanize(dimension)}.`,
        };
      }
      return {
        value: transform(hypothesis.statement),
        status: hypothesis.confidence >= 0.7 ? 'supported' : 'inference',
        confidence: hypothesis.confidence,
        evidenceIds: [...hypothesis.supportingEvidenceIds],
      };
    };
    const stringField = (dimension: IdentityDimension) => field(dimension, (statement) => statement);
    const listField = (dimension: IdentityDimension) => field(dimension, splitList);
    const profileNameEvidence = input.hypotheses.find((item) => item.dimension === 'profileName');
    const profileName: IdentityField<string> = profileNameEvidence?.supportingEvidenceIds.length
      ? {
          value: input.profile.name,
          status: 'inference',
          confidence: profileNameEvidence.confidence,
          evidenceIds: [...profileNameEvidence.supportingEvidenceIds],
        }
      : {
          value: null,
          status: 'unresolved',
          confidence: 0,
          evidenceIds: [],
          unresolvedReason: 'El nombre del contenedor aún no fue confirmado como nombre de identidad.',
        };
    const identity: IdentityPackage = {
      profileName,
      purpose: stringField('purpose'),
      underlyingImpulse: stringField('underlyingImpulse'),
      audienceTransformation: stringField('audienceTransformation'),
      audienceSegments: listField('audienceSegments'),
      positioning: stringField('positioning'),
      mission: stringField('mission'),
      vision: stringField('vision'),
      values: listField('values'),
      voice: stringField('voice'),
      toneBoundaries: listField('toneBoundaries'),
      narrativeTerritories: listField('narrativeTerritories'),
      prohibitedThemes: listField('prohibitedThemes'),
      editorialPrinciples: listField('editorialPrinciples'),
      sourcePolicy: listField('sourcePolicy'),
      safetyConstraints: listField('safetyConstraints'),
      visualIdentityBrief: stringField('visualIdentityBrief'),
      colorGuidance: listField('colorGuidance'),
      typographyGuidance: listField('typographyGuidance'),
      unresolvedAssumptions: [],
      evidenceReferences: [],
    };
    identity.unresolvedAssumptions = IDENTITY_DIMENSIONS.flatMap((dimension) => {
      const unresolved = identity[dimension] as IdentityField<unknown>;
      return unresolved.status === 'unresolved' && unresolved.unresolvedReason ? [unresolved.unresolvedReason] : [];
    });
    identity.evidenceReferences = [...new Set(
      IDENTITY_DIMENSIONS.flatMap((dimension) => (identity[dimension] as IdentityField<unknown>).evidenceIds),
    )].sort();
    return identity;
  }

  reviseIdentity(input: Parameters<AnamnesisCapabilitySet['reviseIdentity']>[0]): IdentityPackage {
    const revised = cloneJson(input.draft.identity);
    const notes = normalizeExcerpt(input.reviewerNotes);
    if (!notes) throw new GraphKernelError('REVISION_NOTES_REQUIRED', 'Revision requests require reviewer notes');
    const target = IDENTITY_DIMENSIONS.find((dimension) => notes.toLowerCase().includes(humanize(dimension).toLowerCase()));
    if (target) {
      const field = revised[target] as IdentityField<string | string[]>;
      if (field.evidenceIds.length > 0) {
        field.status = 'inference';
        field.confidence = Math.min(field.confidence, 0.6);
        if (Array.isArray(field.value)) field.value = [...field.value, notes];
        else field.value = notes;
        delete field.unresolvedReason;
      } else {
        field.value = null;
        field.status = 'unresolved';
        field.unresolvedReason = `Revisión solicitada sin evidencia de entrevista suficiente: ${notes}`;
      }
    }
    revised.unresolvedAssumptions = [
      ...revised.unresolvedAssumptions.filter((assumption) => !assumption.includes('Revisión solicitada')),
      `Revisión solicitada por el revisor: ${notes}`,
    ];
    return revised;
  }
}

export class DeterministicTextInputAdapter {
  toTextEnvelope(input: unknown) {
    if (!input || typeof input !== 'object') {
      throw new GraphKernelError('MALFORMED_INTERVIEW_ANSWER', 'Text input envelope is required');
    }
    const candidate = input as Record<string, unknown>;
    if (
      candidate.kind !== 'text' ||
      typeof candidate.text !== 'string' ||
      typeof candidate.clientAnswerId !== 'string' ||
      typeof candidate.questionId !== 'string'
    ) {
      throw new GraphKernelError('MALFORMED_INTERVIEW_ANSWER', 'Text input envelope is invalid');
    }
    return {
      kind: 'text' as const,
      text: candidate.text,
      clientAnswerId: candidate.clientAnswerId,
      questionId: candidate.questionId,
    };
  }
}

function splitList(statement: string): string[] {
  const values = statement
    .split(/[,;\n]/)
    .map((value) => value.trim())
    .filter(Boolean);
  return values.length > 0 ? values : [statement];
}

function humanize(dimension: IdentityDimension): string {
  return dimension.replace(/([A-Z])/g, ' $1').toLowerCase();
}
