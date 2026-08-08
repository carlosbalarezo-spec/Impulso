import type { RadialStatus } from '@/lib/identity-radial';
import styles from './identity-radial.module.css';

export const RADIAL_STATUS_META: Record<RadialStatus, { label: string; symbol: string; description: string }> = {
  supported: { label: 'Evidencia suficiente', symbol: '✓', description: 'La dimensión cuenta con evidencia explícita suficiente.' },
  inference: { label: 'Inferencia', symbol: '◐', description: 'Es una lectura del sistema, no una declaración confirmada del usuario.' },
  unresolved: { label: 'Pendiente', symbol: '?', description: 'La dimensión aún no tiene base suficiente.' },
  contradiction: { label: 'Contradicción', symbol: '!', description: 'Hay evidencia en tensión que requiere aclaración.' },
  review_required: { label: 'Revisión requerida', symbol: '◆', description: 'Existe una tarea humana durable pendiente.' },
  approved: { label: 'Aprobado', symbol: '●', description: 'La identidad fue aprobada mediante una ReviewTask.' },
};

export function RadialStatusBadge({ status, compact = false }: { status: RadialStatus; compact?: boolean }) {
  const meta = RADIAL_STATUS_META[status];
  return (
    <span className={`${styles.statusBadge} ${styles[`status_${status}`]}`} aria-label={meta.description}>
      <span className={styles.statusSymbol} aria-hidden="true">{meta.symbol}</span>
      {!compact && <span>{meta.label}</span>}
    </span>
  );
}

export function RadialStatusLegend() {
  return (
    <section className={styles.statusLegend} aria-labelledby="radial-status-legend">
      <h3 id="radial-status-legend">Lenguaje de estado</h3>
      <ul>
        {(Object.keys(RADIAL_STATUS_META) as RadialStatus[]).map((status) => (
          <li key={status}>
            <RadialStatusBadge status={status} />
          </li>
        ))}
      </ul>
    </section>
  );
}
