import type { CSSProperties, ReactNode } from 'react';
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import type { VideoSourceCitation } from '../src/lib/video/types';

const colors = {
  navy: '#050816',
  panel: 'rgba(15, 23, 42, 0.82)',
  emerald: '#10b981',
  mint: '#6ee7b7',
  white: '#f8fafc',
  muted: '#cbd5e1',
  amber: '#fbbf24',
};

export const SafeAreaGuides = ({ visible = false }: { visible?: boolean }) => {
  if (!visible) return null;
  return (
    <AbsoluteFill
      style={{
        border: '4px dashed rgba(251, 191, 36, 0.65)',
        margin: '8% 6% 12%',
        width: '88%',
        height: '80%',
        pointerEvents: 'none',
      }}
    />
  );
};

export const SceneContainer = ({
  children,
  accent = colors.emerald,
}: {
  children: ReactNode;
  accent?: string;
}) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const drift = interpolate(frame, [0, Math.max(1, durationInFrames - 1)], [0, 80]);
  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(circle at ${20 + drift / 8}% 18%, ${accent}2b, transparent 42%), linear-gradient(155deg, #020617 0%, ${colors.navy} 52%, #0f172a 100%)`,
        color: colors.white,
        fontFamily: 'Inter, Arial, sans-serif',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          position: 'absolute',
          width: 520,
          height: 520,
          right: -160 + drift,
          top: 180,
          border: `2px solid ${accent}50`,
          borderRadius: '50%',
          boxShadow: `0 0 120px ${accent}25`,
        }}
      />
      <div
        style={{
          position: 'absolute',
          inset: 0,
          opacity: 0.1,
          backgroundImage:
            'linear-gradient(rgba(255,255,255,.09) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.09) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
        }}
      />
      {children}
    </AbsoluteFill>
  );
};

export const NarrationSyncedScene = ({
  children,
  durationInFrames,
}: {
  children: ReactNode;
  durationInFrames: number;
}) => {
  const frame = useCurrentFrame();
  const opacity = interpolate(
    frame,
    [0, Math.min(8, durationInFrames / 4), Math.max(8, durationInFrames - 8), durationInFrames],
    [0, 1, 1, 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
  );
  return <AbsoluteFill style={{ opacity }}>{children}</AbsoluteFill>;
};

export const AnimatedHeadline = ({ lines }: { lines: string[] }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <div
      style={{
        position: 'absolute',
        left: '7%',
        right: '7%',
        top: '21%',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      {lines.slice(0, 3).map((line, index) => {
        const entrance = spring({ frame: frame - index * 5, fps, config: { damping: 18 } });
        return (
          <div
            key={`${line}-${index}`}
            style={{
              fontSize: line.length > 32 ? 64 : 82,
              fontWeight: 900,
              letterSpacing: '-0.045em',
              lineHeight: 0.94,
              textTransform: 'uppercase',
              transform: `translateY(${(1 - entrance) * 60}px)`,
              opacity: entrance,
              textShadow: '0 14px 40px rgba(0,0,0,.42)',
            }}
          >
            {line}
          </div>
        );
      })}
    </div>
  );
};

export const SubtitleTrack = ({ text }: { text: string }) => (
  <div
    style={{
      position: 'absolute',
      left: '7%',
      right: '7%',
      bottom: '19%',
      padding: '20px 24px',
      borderRadius: 22,
      background: 'rgba(2, 6, 23, 0.84)',
      border: '1px solid rgba(148, 163, 184, 0.28)',
      fontSize: 34,
      fontWeight: 650,
      lineHeight: 1.22,
      textAlign: 'center',
      boxShadow: '0 18px 60px rgba(0,0,0,.35)',
    }}
  >
    {text}
  </div>
);

export const SourceCitationOverlay = ({
  source,
  sourceTitle,
  sourceDate,
}: {
  source: VideoSourceCitation;
  sourceTitle?: string;
  sourceDate?: string;
}) => (
  <div
    style={{
      position: 'absolute',
      left: '7%',
      right: '7%',
      bottom: '8%',
      display: 'flex',
      alignItems: 'center',
      gap: 16,
      padding: '15px 20px',
      borderRadius: 18,
      background: colors.panel,
      borderLeft: `6px solid ${colors.emerald}`,
      fontSize: 24,
      lineHeight: 1.15,
    }}
  >
    <span style={{ color: colors.mint, fontWeight: 850 }}>FUENTE</span>
    <span style={{ color: colors.white, fontWeight: 700 }}>{source.sourceName}</span>
    {sourceTitle ? <span style={{ color: colors.muted }}>· {sourceTitle}</span> : null}
    {sourceDate ? <span style={{ color: colors.muted }}>· {sourceDate}</span> : null}
  </div>
);

export const LowerThird = ({ label, value }: { label: string; value: string }) => (
  <div
    style={{
      position: 'absolute',
      left: '7%',
      top: '8%',
      padding: '12px 18px',
      borderRadius: 999,
      background: 'rgba(16,185,129,.14)',
      border: '1px solid rgba(110,231,183,.4)',
      fontSize: 22,
      letterSpacing: '.08em',
      textTransform: 'uppercase',
      fontWeight: 800,
    }}
  >
    <span style={{ color: colors.mint }}>{label}</span>
    <span style={{ marginLeft: 12, color: colors.white }}>{value}</span>
  </div>
);

export const StatisticCard = ({
  value,
  label,
  source,
}: {
  value: string;
  label: string;
  source: string;
}) => (
  <div
    style={{
      padding: 30,
      borderRadius: 28,
      background: colors.panel,
      border: '1px solid rgba(148,163,184,.28)',
      maxWidth: 620,
    }}
  >
    <div style={{ fontSize: 76, color: colors.mint, fontWeight: 900 }}>{value}</div>
    <div style={{ fontSize: 30, color: colors.white, fontWeight: 700 }}>{label}</div>
    <div style={{ marginTop: 14, fontSize: 20, color: colors.muted }}>Fuente: {source}</div>
  </div>
);

export const ComparisonGraphic = ({
  left,
  right,
}: {
  left: { label: string; value: string };
  right: { label: string; value: string };
}) => (
  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18 }}>
    {[left, right].map((item) => (
      <div
        key={item.label}
        style={{
          padding: 24,
          borderRadius: 24,
          background: colors.panel,
          borderTop: `5px solid ${colors.emerald}`,
        }}
      >
        <div style={{ fontSize: 24, color: colors.muted }}>{item.label}</div>
        <div style={{ fontSize: 48, fontWeight: 900 }}>{item.value}</div>
      </div>
    ))}
  </div>
);

export const ProgressBar = ({ progress }: { progress: number }) => {
  const safeProgress = Math.min(1, Math.max(0, progress));
  return (
    <div
      style={{
        position: 'absolute',
        left: '7%',
        right: '7%',
        bottom: '4.5%',
        height: 6,
        borderRadius: 99,
        background: 'rgba(148,163,184,.22)',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          width: `${safeProgress * 100}%`,
          height: '100%',
          background: colors.emerald,
        }}
      />
    </div>
  );
};

export const EndCard = ({ title = 'IMPULSO' }: { title?: string }) => {
  const frame = useCurrentFrame();
  const style: CSSProperties = {
    position: 'absolute',
    inset: 0,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    opacity: interpolate(frame, [0, 12], [0, 1], { extrapolateRight: 'clamp' }),
  };
  return (
    <div style={style}>
      <div style={{ fontSize: 108, fontWeight: 950, letterSpacing: '-.06em' }}>{title}</div>
      <div style={{ width: 180, height: 10, marginTop: 18, background: colors.emerald }} />
      <div style={{ marginTop: 28, color: colors.muted, fontSize: 28 }}>
        Análisis deportivo con contexto
      </div>
    </div>
  );
};
