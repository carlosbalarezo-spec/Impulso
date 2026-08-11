import { useMemo, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import {
  createRadialGeometry,
  rotationForFocusedSector,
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
  focusedNodeId?: string;
  parentRing?: ProjectedRadialNode;
  parentNodeId?: string;
  leafNode?: ProjectedRadialNode;
  onFocus(nodeId: string): void;
  onSelect(nodeId: string, trigger: HTMLButtonElement): void;
}

export default function RadialRingNavigator({ ring, profileName, progress, depth, focusedNodeId, parentRing, parentNodeId, leafNode, onFocus, onSelect }: RadialRingNavigatorProps) {
  const children = useMemo(() => ring.children ?? [], [ring.children]);
  const focusedIndex = Math.max(0, children.findIndex((node) => node.id === focusedNodeId));
  const rotation = rotationForFocusedSector(children.length, focusedIndex);
  const geometry = useMemo(() => createRadialGeometry(children.map((node) => node.id), { startAngle: -90 + rotation }), [children, rotation]);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const dragStart = useRef<{ x: number; y: number } | undefined>(undefined);

  function handleArrow(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const direction = event.key === 'ArrowRight' || event.key === 'ArrowDown'
      ? 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
        ? -1
        : 0;
    if (!direction || children.length === 0) return;
    event.preventDefault();
    const next = (index + direction + children.length) % children.length;
    onFocus(children[next].id);
    buttonRefs.current[next]?.focus();
  }

  function beginDrag(event: PointerEvent<HTMLDivElement>) { dragStart.current = { x: event.clientX, y: event.clientY }; event.currentTarget.setPointerCapture(event.pointerId); }
  function endDrag(event: PointerEvent<HTMLDivElement>) {
    const start = dragStart.current; dragStart.current = undefined;
    if (!start || children.length < 2) return;
    const delta = Math.abs(event.clientX - start.x) >= Math.abs(event.clientY - start.y) ? event.clientX - start.x : event.clientY - start.y;
    if (Math.abs(delta) < 28) return;
    const next = (focusedIndex + (delta < 0 ? 1 : -1) + children.length) % children.length;
    onFocus(children[next].id); buttonRefs.current[next]?.focus();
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

      <div className={styles.ringStage} data-depth={depth} data-leaf-active={Boolean(leafNode)}>
        {(parentRing || leafNode) && <div className={styles.parentArc} aria-hidden="true" data-parent-node={leafNode ? ring.id : parentNodeId}><svg viewBox="0 0 600 600"><circle cx="300" cy="300" r="218" /><circle cx="300" cy="300" r="132" /></svg><span>{leafNode ? ring.label : parentRing?.label}</span></div>}
      {!leafNode && <div className={styles.ringCanvas} data-depth={depth} onPointerDown={beginDrag} onPointerUp={endDrag}>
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
              aria-current={node.id === children[focusedIndex]?.id ? 'true' : undefined}
              onPointerDown={(event) => { event.stopPropagation(); if (event.pointerType === 'mouse') event.preventDefault(); }}
              onPointerUp={(event) => event.stopPropagation()}
              onFocus={() => onFocus(node.id)}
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
      </div>}
      {leafNode && <div className={styles.leafStage} tabIndex={-1}><p>Contenido terminal</p><strong>{leafNode.label}</strong><span>{leafNode.accessibleStatus}</span></div>}
      </div>

      {!leafNode && children[focusedIndex] && <div className={styles.focusedReadout} aria-live="polite"><span>Sector enfocado · 3 en punto</span><strong>{children[focusedIndex].label}</strong><small>{children[focusedIndex].accessibleStatus}</small></div>}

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
