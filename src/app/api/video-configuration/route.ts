import { NextResponse } from 'next/server';
import { getSafeConfigurationHealth } from '@/lib/video/config';
import { videoApiErrorResponse } from '@/lib/video/api';
import { getVideoServerRuntime } from '@/lib/video/serverRuntime';

export async function GET(): Promise<NextResponse> {
  try {
    const runtime = getVideoServerRuntime();
    const availability = await runtime.ffmpeg.checkAvailability();
    const health = getSafeConfigurationHealth(runtime.config);
    return NextResponse.json({
      success: true,
      health,
      mediaTools: {
        ffmpeg: { available: availability.ffmpeg.available },
        ffprobe: { available: availability.ffprobe.available },
      },
    });
  } catch (error) {
    return videoApiErrorResponse(error);
  }
}
