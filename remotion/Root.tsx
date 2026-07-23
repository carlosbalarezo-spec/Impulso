import { Composition, type AnyZodObject } from 'remotion';
import { ImpulseVideo } from './ImpulseVideo';
import { defaultImpulseVideoProps } from './defaultProps';
import type { ImpulseVideoProps } from './types';

export const ImpulseVideoRoot = () => (
  <Composition<AnyZodObject, ImpulseVideoProps>
    id="ImpulseVerticalVideo"
    component={ImpulseVideo}
    durationInFrames={180}
    fps={30}
    width={1080}
    height={1920}
    defaultProps={defaultImpulseVideoProps}
    calculateMetadata={({ props }) => ({
      durationInFrames: Math.max(
        1,
        Math.round(
          props.manifest.scenes.reduce((sum, scene) => sum + scene.durationSeconds, 0) *
            props.manifest.format.fps,
        ),
      ),
      fps: props.manifest.format.fps,
      width: props.manifest.format.width,
      height: props.manifest.format.height,
      props,
    })}
  />
);
