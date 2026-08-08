import { useMemo, useRef, type CSSProperties, type KeyboardEvent } from 'react';
import {
  createRadialGeometry,
  type IdentityProgressSummary,
  type ProjectedRadialNode,
} from '@/lib/identity-radial';
import { RADIAL_STATUS_META, RadialStatusBadge } from './radial-status';
import styles from './identity-radial.module.css';

type SectorStyle = CSSProperties & { '--sector-x': string; '--sector-y': string };

interface RadialRingNavigatorProps {
  ring: ProjectedRadialNode;
  profileName: string;
  progress: IdentityProgressSummary;
  depth: number;
  onSelect(nodeId: string, trigger: HTMLButtonElement): void;
}

export default function RadialRingNavigator({ ring, profileName, progress, depth, onSelect }: RadialRingNavigatorProps) {
  const children = useMemo(() => ring.children ?? [], [ring.children]);
  const geometry = useMemo(() => createRadialGeometry(children.map((node) => node.id)), [children]);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  function handleArrow(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const direction = event.key === 'ArrowRight' || event.key === 'ArrowDown'
      ? 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
        ? -1
        : 0;
    if (!direction || children.length === 0) return;
    event.preventDefault();
    const next = (index + direction + children.length) % children.length;
    buttonRefs.current[next]?.focus();
  }

  return (
    <section className={styles.navigatorSection} aria-labelledby="radial-ring-heading">
      <div className={styles.ringHeading}>
        <div>
          <p className={styles.eyebrow}>Nivel {depth + 1} · navegación radial</p>
          <h2 id="radial-ring-heading">{ring.label}</h2>
        </div>
        <span>{children.length} {children.length === 1 ? 'destino' : 'destinos'}</span>
      </div>

      <div className={styles.ringCanvas} data-depth={depth}>
        <svg
          className={styles.ringSvg}
          viewBox="0 0 600 600"
          aria-hidden="true"
          focusable="false"
          data-testid="radial-ring-svg"
        >
          <circle className={styles.orbitOuter} cx="300" cy="300" r="282" />
          <circle className={styles.orbitInner} cx="300" cy="300" r="121" />
          {geometry.map((sector, index) => {
            const node = children[index];
            return <path key={sector.id} className={`${styles.sectorPath} ${styles[`sector_${node.status}`]}`} d={sector.path} data-sector-id={sector.id} />;
          })}
          <circle className={styles.centerHalo} cx="300" cy="300" r="108" />
        </svg>

        {geometry.map((sector, index) => {
          const node = children[index];
          const meta = RADIAL_STATUS_META[node.status];
          const style: SectorStyle = {
            '--sector-x': `${(sector.labelX / 600) * 100}%`,
            '--sector-y': `${(sector.labelY / 600) * 100}%`,
          };
          return (
            <button
              key={node.id}
              ref={(element) => { buttonRefs.current[index] = element; }}
              type="button"
              className={`${styles.sectorButton} ${styles[`sectorButton_${node.status}`]}`}
              style={style}
              aria-label={`${node.label}. ${node.accessibleStatus}. ${node.children?.length ? 'Abrir anillo secundario' : 'Inspeccionar detalle'}.`}
              onClick={(event) => onSelect(node.id, event.currentTarget)}
              onKeyDown={(event) => handleArrow(event, index)}
              data-radial-node={node.id}
            >
              <span className={styles.sectorStatus} aria-hidden="true">{meta.symbol}</span>
              <span className={styles.sectorLabel}>{node.shortLabel ?? node.label}</span>
              <span className={styles.sectorHint} aria-hidden="true">{node.children?.length ? '↘' : '＋'}</span>
            </button>
          );
        })}

        <div className={styles.centerNode} aria-label={`Perfil ${profileName}. ${progress.covered} de ${progress.total} dimensiones desarrolladas.`}>
          <span>Perfil activo</span>
          <strong>{profileName}</strong>
          <small>Identidad</small>
          <b>{progress.covered} / {progress.total}</b>
          <em>dimensiones desarrolladas</em>
          {progress.approvedVersion && <RadialStatusBadge status="approved" compact />}
        </div>
      </div>

      <p className={styles.ringInstruction}>Selecciona un sector para profundizar. Las flechas recorren el anillo; Enter o Espacio activa el destino.</p>
      <ul className={styles.linearRing} aria-label={`Representación lineal del anillo ${ring.label}`}>
        {children.map((node) => (
          <li key={node.id}>
            <span>{node.label}</span>
            <span>{RADIAL_STATUS_META[node.status].label}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
