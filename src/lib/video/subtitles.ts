import { sha256SceneEditorialPlan, sha256Text } from './integrity';
import type { RenderEvidence, VideoProjectManifest } from './types';

export interface BrandedSubtitleDocument {
  ass: string;
  evidence: RenderEvidence;
}

function assTime(seconds: number): string {
  const bounded = Math.max(0, seconds);
  const hours = Math.floor(bounded / 3600);
  const minutes = Math.floor((bounded % 3600) / 60);
  const remaining = bounded % 60;
  return `${hours}:${String(minutes).padStart(2, '0')}:${remaining.toFixed(2).padStart(5, '0')}`;
}

function sanitizeAssText(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[{}\\]/g, '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 800);
}

function wrapMobileText(value: string, maximumCharacters = 38): string {
  const words = sanitizeAssText(value).split(' ').filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current || current.length + word.length + 1 <= maximumCharacters) {
      current = current ? `${current} ${word}` : word;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.join('\\N');
}

function sceneTimes(
  manifest: VideoProjectManifest,
): Array<{ sceneId: string; start: number; end: number }> {
  let cursor = 0;
  return manifest.scenes.map((scene) => {
    const start = scene.startTimeSeconds ?? cursor;
    const end = start + scene.durationSeconds;
    cursor = end;
    return { sceneId: scene.id, start, end };
  });
}

export function buildBrandedSubtitleDocument(
  manifest: VideoProjectManifest,
): BrandedSubtitleDocument {
  const fontScale = Math.max(0.5, manifest.format.width / 1080);
  const headlineSize = Math.round(68 * fontScale);
  const subtitleSize = Math.round(46 * fontScale);
  const citationSize = Math.round(28 * fontScale);
  const margin = Math.round(80 * fontScale);
  const events: string[] = [];
  const subtitleCues: RenderEvidence['subtitleCues'] = [];
  const citationOverlays: RenderEvidence['citationOverlays'] = [];
  const times = sceneTimes(manifest);

  for (const scene of manifest.scenes) {
    const timing = times.find((item) => item.sceneId === scene.id);
    if (!timing) continue;
    const headline = scene.onScreenText[0];
    if (headline) {
      events.push(
        `Dialogue: 1,${assTime(timing.start)},${assTime(Math.min(timing.end, timing.start + 2.5))},Headline,,0,0,0,,${wrapMobileText(headline, 30)}`,
      );
    }
    events.push(
      `Dialogue: 2,${assTime(timing.start)},${assTime(timing.end)},Subtitle,,0,0,0,,${wrapMobileText(scene.narrationText)}`,
    );
    subtitleCues.push({
      sceneId: scene.id,
      startSeconds: timing.start,
      endSeconds: timing.end,
      textSha256: sha256Text(scene.narrationText),
    });
    for (const sourceId of scene.sourceIds) {
      const source = manifest.sources.find((item) => item.id === sourceId);
      if (!source) continue;
      events.push(
        `Dialogue: 3,${assTime(timing.start)},${assTime(timing.end)},Citation,,0,0,0,,${sanitizeAssText(source.overlayCitation)}`,
      );
      citationOverlays.push({
        sceneId: scene.id,
        sourceId,
        startSeconds: timing.start,
        endSeconds: timing.end,
        textSha256: sha256Text(source.overlayCitation),
      });
    }
  }

  const disclosure = manifest.globalVisualDirection.syntheticMediaDisclosure
    ? sanitizeAssText(manifest.globalVisualDirection.visibleDisclosureText ?? '')
    : '';
  if (disclosure) {
    events.push(
      `Dialogue: 4,${assTime(0)},${assTime(manifest.format.targetDurationSeconds)},Disclosure,,0,0,0,,${disclosure}`,
    );
  }

  const ass = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${manifest.format.width}`,
    `PlayResY: ${manifest.format.height}`,
    'ScaledBorderAndShadow: yes',
    'WrapStyle: 2',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Headline,Arial,${headlineSize},&H00FFFFFF,&H000000FF,&H00221F56,&H80000000,-1,0,0,0,100,100,0,0,1,3,1,8,${margin},${margin},${Math.round(160 * fontScale)},1`,
    `Style: Subtitle,Arial,${subtitleSize},&H00FFFFFF,&H000000FF,&H0010182C,&HA0000000,-1,0,0,0,100,100,0,0,1,3,1,2,${margin},${margin},${Math.round(210 * fontScale)},1`,
    `Style: Citation,Arial,${citationSize},&H0099FFCC,&H000000FF,&H0010182C,&HA0000000,0,0,0,0,100,100,0,0,1,2,1,1,${margin},${margin},${Math.round(70 * fontScale)},1`,
    `Style: Disclosure,Arial,${citationSize},&H00FFFFFF,&H000000FF,&H00312E81,&HA0000000,-1,0,0,0,100,100,0,0,1,2,1,9,${margin},${margin},${Math.round(70 * fontScale)},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...events,
    '',
  ].join('\n');

  return {
    ass,
    evidence: {
      narrationScriptSha256: sha256Text(manifest.narration.script),
      sceneManifestSha256: sha256SceneEditorialPlan(manifest.scenes),
      subtitleCues,
      citationOverlays,
      syntheticDisclosureRendered: Boolean(disclosure),
    },
  };
}
