import { NextResponse } from 'next/server';

export function POST() {
  return NextResponse.json(
    {
      ok: false,
      error: {
        code: 'LEGACY_EDITORIAL_ROUTE_RETIRED',
        message: 'Use the graph-backed manual source import command at /api/ingest.',
      },
    },
    { status: 410 },
  );
}
