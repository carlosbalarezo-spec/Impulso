import { randomUUID } from 'node:crypto';
import type { VideoProjectRepository } from './repository';
import type {
  HumanReviewRecord,
  VideoExportRecord,
  VideoProjectRecord,
} from './types';

export class VideoGovernanceError extends Error {
  constructor(
    public readonly code:
      | 'INVALID_STATE'
      | 'REVIEW_NOT_ALLOWED'
      | 'QA_NOT_PASSED'
      | 'RENDER_MISMATCH'
      | 'APPROVAL_REQUIRED'
      | 'FINAL_RENDER_REQUIRED',
    message: string,
  ) {
    super(message);
    this.name = 'VideoGovernanceError';
  }
}

export class VideoGovernanceService {
  constructor(
    private readonly repository: VideoProjectRepository,
    private readonly options: { id?: () => string; now?: () => string } = {},
  ) {}

  approve(input: {
    projectId: string;
    renderJobId: string;
    qaReportId: string;
    reviewer: string;
    reviewerRole: 'approver' | 'admin';
    notes: string;
    expectedRevision: number;
  }): VideoProjectRecord {
    const project = this.repository.require(input.projectId);
    if (project.pipelineState !== 'human_review') {
      throw new VideoGovernanceError('INVALID_STATE', 'Project must be in human_review');
    }
    if (!input.reviewer.trim() || !input.notes.trim()) {
      throw new VideoGovernanceError('REVIEW_NOT_ALLOWED', 'Reviewer identity and notes are required');
    }
    const job = project.renderJobs.find((item) => item.id === input.renderJobId);
    const report = project.qaReports.find((item) => item.id === input.qaReportId);
    if (!job || !report || report.renderJobId !== job.id) {
      throw new VideoGovernanceError('RENDER_MISMATCH', 'QA report and render job do not match');
    }
    if (report.checks.some((check) => check.status === 'failed') || report.status === 'failed') {
      throw new VideoGovernanceError('QA_NOT_PASSED', 'A render with failed QA checks cannot be approved');
    }
    if (
      !job.checksumSha256 ||
      job.checksumSha256 !== report.renderChecksumSha256 ||
      job.manifestVersion !== project.manifest.version
    ) {
      throw new VideoGovernanceError('RENDER_MISMATCH', 'Review target is stale or has a checksum mismatch');
    }
    const timestamp = this.options.now?.() ?? new Date().toISOString();
    const review: HumanReviewRecord = {
      id: this.options.id?.() ?? randomUUID(),
      projectId: project.id,
      renderJobId: job.id,
      qaReportId: report.id,
      manifestVersion: project.manifest.version,
      renderChecksumSha256: job.checksumSha256,
      decision: 'approved',
      reviewer: input.reviewer.trim(),
      reviewerRole: input.reviewerRole,
      notes: input.notes.trim(),
      reviewedAt: timestamp,
    };
    let updated = this.repository.addHumanReview(project.id, review, input.expectedRevision);
    updated = this.repository.update(project.id, updated.revision, (current) => ({
      ...current,
      qaReports: current.qaReports.map((item) => item.id === report.id
        ? { ...item, status: 'passed', approvedBy: review.reviewer, approvalNotes: review.notes }
        : item),
    }));
    return this.repository.transition(
      project.id,
      'approved',
      {
        actor: { type: 'user', id: review.reviewer, role: review.reviewerRole },
        reason: `Human approval recorded for manifest v${review.manifestVersion}`,
        relatedArtifactId: job.outputArtifactId,
        logs: [`human_review_id=${review.id}`, `render_checksum=${review.renderChecksumSha256}`],
      },
      updated.revision,
    );
  }

  reject(input: {
    projectId: string;
    renderJobId: string;
    qaReportId: string;
    reviewer: string;
    reviewerRole: 'approver' | 'admin';
    notes: string;
    expectedRevision: number;
  }): VideoProjectRecord {
    const project = this.repository.require(input.projectId);
    if (project.pipelineState !== 'human_review') {
      throw new VideoGovernanceError('INVALID_STATE', 'Project must be in human_review');
    }
    const job = project.renderJobs.find((item) => item.id === input.renderJobId);
    const report = project.qaReports.find((item) => item.id === input.qaReportId);
    if (!job?.checksumSha256 || !report || report.renderJobId !== job.id || !input.notes.trim()) {
      throw new VideoGovernanceError('REVIEW_NOT_ALLOWED', 'A matching render, QA report and rejection notes are required');
    }
    const review: HumanReviewRecord = {
      id: this.options.id?.() ?? randomUUID(),
      projectId: project.id,
      renderJobId: job.id,
      qaReportId: report.id,
      manifestVersion: project.manifest.version,
      renderChecksumSha256: job.checksumSha256,
      decision: 'rejected',
      reviewer: input.reviewer.trim(),
      reviewerRole: input.reviewerRole,
      notes: input.notes.trim(),
      reviewedAt: this.options.now?.() ?? new Date().toISOString(),
    };
    let updated = this.repository.addHumanReview(project.id, review, input.expectedRevision);
    updated = this.repository.transition(
      project.id,
      'rejected',
      {
        actor: { type: 'user', id: review.reviewer, role: review.reviewerRole },
        reason: review.notes,
        relatedArtifactId: job.outputArtifactId,
        logs: [`human_review_id=${review.id}`],
      },
      updated.revision,
    );
    return updated;
  }

  exportApproved(input: {
    projectId: string;
    exportedBy: string;
    expectedRevision: number;
  }): VideoProjectRecord {
    const project = this.repository.require(input.projectId);
    if (project.pipelineState !== 'approved') {
      throw new VideoGovernanceError('INVALID_STATE', 'Project must be approved before export');
    }
    const review = [...project.humanReviews].reverse().find((item) => item.decision === 'approved');
    if (!review) throw new VideoGovernanceError('APPROVAL_REQUIRED', 'Human approval record is missing');
    const job = project.renderJobs.find((item) => item.id === review.renderJobId);
    if (!job || job.mode !== 'final' || !job.outputArtifactId || !job.checksumSha256) {
      throw new VideoGovernanceError('FINAL_RENDER_REQUIRED', 'Approval must target a completed final render');
    }
    if (
      job.checksumSha256 !== review.renderChecksumSha256 ||
      job.manifestVersion !== project.manifest.version
    ) {
      throw new VideoGovernanceError('RENDER_MISMATCH', 'Approved render is stale or changed');
    }
    const exportRecord: VideoExportRecord = {
      id: this.options.id?.() ?? randomUUID(),
      projectId: project.id,
      renderJobId: job.id,
      artifactId: job.outputArtifactId,
      manifestVersion: project.manifest.version,
      renderChecksumSha256: job.checksumSha256,
      humanReviewId: review.id,
      filename: `${project.manifest.slug}-v${project.manifest.version}-${job.checksumSha256.slice(0, 12)}.mp4`,
      exportedBy: input.exportedBy,
      exportedAt: this.options.now?.() ?? new Date().toISOString(),
    };
    let updated = this.repository.addExport(project.id, exportRecord, input.expectedRevision);
    updated = this.repository.transition(
      project.id,
      'exported',
      {
        actor: { type: 'user', id: input.exportedBy, role: 'admin' },
        reason: 'Checksum-bound approved export created',
        relatedArtifactId: exportRecord.artifactId,
        logs: [`export_id=${exportRecord.id}`, `filename=${exportRecord.filename}`],
      },
      updated.revision,
    );
    return updated;
  }
}
