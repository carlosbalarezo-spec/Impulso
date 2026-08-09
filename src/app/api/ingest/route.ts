import { NextResponse } from 'next/server';
import { ingestAllFeeds } from '@/lib/sources/ingest';

export async function POST() {
  try {
    const result = await ingestAllFeeds();
    return NextResponse.json(result);
  } catch (error: unknown) {
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : 'Ingest request failed' }, { status: 500 });
  }
}
