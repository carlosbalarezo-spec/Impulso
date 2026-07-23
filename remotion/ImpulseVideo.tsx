import { AbsoluteFill, OffthreadVideo, Sequence, useCurrentFrame, useVideoConfig } from 'remotion';
import {
  AnimatedHeadline,
  EndCard,
  LowerThird,
  NarrationSyncedScene,
  ProgressBar,
  SafeAreaGuides,
  SceneContainer,
  SourceCitationOverlay,
  SubtitleTrack,
} from './components';
import type { ImpulseVideoProps } from './types';

const totalFrames = (durations: number[], fps: number): number =>
  durations.reduce((sum, duration) => sum + Math.max(1, Math.round(duration * fps)), 0);

export const ImpulseVideo = ({
  manifest,
  sceneAssetUrls = {},
  showSafeAreas = false,
}: ImpulseVideoProps) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const durationInFrames = totalFrames(
    manifest.scenes.map((scene) => scene.durationSeconds),
    fps,
  );
  const scheduledScenes = manifest.scenes.map((scene, index) => ({
    scene,
    index,
    durationInFrames: Math.max(1, Math.round(scene.durationSeconds * fps)),
    from: totalFrames(
      manifest.scenes.slice(0, index).map((previousScene) => previousScene.durationSeconds),
      fps,
    ),
  }));

  return (
    <AbsoluteFill style={{ background: '#050816' }}>
      {scheduledScenes.map(({ scene, index, durationInFrames: sceneDuration, from }) => {
        const source = manifest.sources.find((item) => scene.sourceIds.includes(item.id));
        const assetUrl = sceneAssetUrls[scene.id];
        const isEndCard = scene.purpose === 'conclusion' || scene.purpose === 'call_to_action';
        return (
          <Sequence key={scene.id} from={from} durationInFrames={sceneDuration}>
            <NarrationSyncedScene durationInFrames={sceneDuration}>
              <SceneContainer>
                {assetUrl ? (
                  <OffthreadVideo
                    src={assetUrl}
                    muted
                    style={{ width: '100%', height: '100%', objectFit: 'cover', opacity: 0.58 }}
                  />
                ) : null}
                {isEndCard ? (
                  <EndCard />
                ) : (
                  <>
                    <LowerThird label="IMPULSO" value={`ESCENA ${index + 1}`} />
                    <AnimatedHeadline lines={scene.onScreenText} />
                    <SubtitleTrack text={scene.narrationText} />
                    {source ? <SourceCitationOverlay source={source} /> : null}
                  </>
                )}
                <SafeAreaGuides visible={showSafeAreas} />
              </SceneContainer>
            </NarrationSyncedScene>
          </Sequence>
        );
      })}
      <ProgressBar progress={durationInFrames <= 1 ? 1 : frame / (durationInFrames - 1)} />
    </AbsoluteFill>
  );
};
