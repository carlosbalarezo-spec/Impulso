import { NextResponse } from 'next/server';
import { getIngestHistory, getLastIngestTime } from '@/lib/db';

export async function GET() {
  try {
    const history = getIngestHistory();
    const lastIngestTime = getLastIngestTime();
    
    return NextResponse.json({ 
      success: true, 
      history: history.slice(-15), // return last 15 source logs
      lastIngestTime 
    });
  } catch (error: unknown) {
    return NextResponse.json({ success: false, error: error instanceof Error ? error.message : 'Ingest status request failed' }, { status: 500 });
  }
}
