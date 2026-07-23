import type { ApprovalChecklist, Candidate, EditorialPackage } from '../../lib/db';
import { generateEditorialPackage } from '../../lib/editorial/packageGenerator';
import { calculateRanking, type Penalties, type RankingCriteria } from '../../lib/ranking';

const criteria: RankingCriteria = {
  sportMentalHealth: 90,
  publicInterest: 80,
  sportImpact: 80,
  publicMentalHealth: 80,
  economicImpact: 50,
  novelty: 80,
  pedagogicalPotential: 90,
  audiovisualClarity: 80,
  brandAlignment: 90,
};

const penalties: Penalties = {
  isRumor: false,
  isWeakSource: false,
  hasDefamationRisk: false,
  hasMinorWithoutFocus: false,
  hasDiagnosticRisk: false,
  hasNoOwnStance: false,
};

export function createApprovedEditorialFixture(): {
  candidate: Candidate;
  editorialPackage: EditorialPackage;
} {
  const candidate: Candidate = {
    id: 'candidate-real-1',
    title: 'Preparar decisiones ayuda a gestionar la presión competitiva',
    source: 'Fuente Ejemplo',
    language: 'ES',
    date: '2026-07-22',
    link: 'https://example.com/report',
    sourceUrl: 'https://example.com/report',
    sourceName: 'Fuente Ejemplo',
    sourcePublishedAt: '2026-07-22T10:00:00.000Z',
    verificationStatus: 'source_verified',
    summary: 'Un informe describe métodos de preparación de decisiones en competencia.',
    entities: [],
    tags: ['Psicología deportiva'],
    criteria,
    penalties,
    scoreResult: calculateRanking(
      criteria,
      penalties,
      'Preparar decisiones ayuda a gestionar la presión competitiva',
      'REAL_SOURCE',
      'high',
      'source_verified',
      '2026-07-22',
    ),
    status: 'approved',
    isMock: false,
    dataType: 'REAL_SOURCE',
    editorialCard: {
      summary: 'Preparación y presión competitiva.',
      context: 'La preparación anticipada reduce la improvisación en competencia.',
      whyItMatters: 'Permite explicar una herramienta práctica sin diagnosticar.',
      psychologicalAngle: 'Preparación de respuestas bajo presión.',
      managementAngle: 'Diseño de rutinas y apoyo del equipo.',
      salvadorStance: 'La presión también se entrena con decisiones preparadas.',
      counterArgument: 'La improvisación puede parecer suficiente en entornos simples.',
      simplificationRisk: 'Presentar una herramienta como solución universal.',
      phrasesToAvoid: ['diagnóstico clínico'],
      verifiedSources: ['Fuente Ejemplo'],
      complianceNote: 'Mantener el alcance del informe y la atribución visible.',
    },
    scripts: {
      s30: '', s60: '', s90: '',
      captionTiktok: 'Preparación deportiva.',
      captionInstagram: 'Preparación deportiva.',
      hashtags: ['deporte', 'preparación'],
    },
    overlayPlan: {
      background: 'Gráficos propios de IMPULSO.',
      headline: 'La presión también se entrena',
      sourceCitation: 'Fuente: Fuente Ejemplo',
      salvadorPosition: 'Centro inferior',
      largeText: 'PREPARAR DECISIONES',
      timeline: [{ time: '0:00', action: 'Mostrar titular y fuente.' }],
      recsTiktok: 'Texto vertical legible.',
      recsInstagram: 'Texto vertical legible.',
    },
    history: [],
  };
  const checklist: ApprovalChecklist = {
    sourceVisible: true,
    urlSaved: true,
    noClinicalDiagnosis: true,
    noMockery: true,
    noMinorExposed: true,
    noPrivateContent: true,
    noThirdPartyVideoDownloaded: true,
    noFullArticleCopied: true,
    ownStancePresent: true,
    humanReviewPending: true,
    sourceCitedInNarrative: true,
    sourceCitedInOverlay: true,
    sourceUrlAvailable: true,
  };
  const editorialPackage = generateEditorialPackage(candidate);
  editorialPackage.status = 'approved';
  editorialPackage.approvalChecklist = checklist;
  editorialPackage.complianceResult = { passed: true, reasons: [] };
  return { candidate, editorialPackage };
}
