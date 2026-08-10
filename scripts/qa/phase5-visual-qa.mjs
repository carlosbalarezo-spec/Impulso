import fs from 'node:fs';
import path from 'node:path';
import { openBrowser } from '@remotion/renderer';

const target = process.env.IMPULSO_QA_URL ?? 'http://127.0.0.1:3101/editorial';
const outputDirectory = path.join(process.cwd(), '.alpha', 'phase5-visual-qa');
fs.mkdirSync(outputDirectory, { recursive: true });

const fixture = createFixture();
const errors = [];
const failedResponses = [];
const browser = await openBrowser('chrome', {
  browserExecutable: process.env.IMPULSO_QA_CHROME ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  chromiumOptions: { disableWebSecurity: false },
  logLevel: 'error',
});

try {
  const page = await browser.newPage({ context: () => null, logLevel: 'error', indent: false, pageIndex: 0, onBrowserLog: null, onLog: () => undefined });
  page.on('error', (error) => errors.push(error.message));
  await page.evaluateOnNewDocument((data) => {
    const nativeFetch = window.fetch.bind(window);
    window.__phase5PostCount = 0;
    window.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = String(init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET')).toUpperCase();
      if (method !== 'GET') window.__phase5PostCount += 1;
      const response = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
      if (url.includes('/api/profile-anamnesis')) return response(data.profiles);
      if (url.includes('/api/editorial-workflow')) return response(data.editorial);
      if (url.includes('/api/production-workflow')) return response(data.production);
      return nativeFetch(input, init);
    };
  }, fixture);
  const client = page._client();
  client.on('Network.responseReceived', ({ response }) => { if (response.status >= 400 && !response.url.endsWith('/favicon.ico')) failedResponses.push({ status: response.status, url: response.url }); });
  await client.send('Network.enable');
  await page.goto({ url: target, timeout: 30_000 });
  await waitFor(page, () => document.body.innerText.includes('Editorial y producción con evidencia'));

  const results = [];
  for (const viewport of [{ name: 'desktop', width: 1440, height: 1000 }, { name: 'mobile-390', width: 390, height: 844 }, { name: 'mobile-320', width: 320, height: 800 }]) {
    await page.setViewport({ width: viewport.width, height: viewport.height, deviceScaleFactor: 1 });
    await clickRoute(page, 'Visualizar');
    await waitFor(page, () => document.body.innerText.toLocaleLowerCase().includes('productionpackage v1'));
    const visualize = await metrics(page);
    const visualizePath = path.join(outputDirectory, `${viewport.name}-visualizar.png`);
    await screenshot(client, visualizePath);
    await clickRoute(page, 'Verificar');
    await waitFor(page, () => document.body.innerText.toLocaleLowerCase().includes('fase 5 · reviewtasks de producción'));
    const verify = await metrics(page);
    const verifyPath = path.join(outputDirectory, `${viewport.name}-verificar.png`);
    await screenshot(client, verifyPath);
    await clickRoute(page, 'Preparar');
    await waitFor(page, () => document.body.innerText.includes('Fuera del alcance actual'));
    const phase6 = await metrics(page);
    const phase6Path = path.join(outputDirectory, `${viewport.name}-phase6-unavailable.png`);
    await screenshot(client, phase6Path);
    results.push({ viewport, visualize, verify, phase6, screenshots: [visualizePath, verifyPath, phase6Path] });
  }

  const postCount = await page.evaluate(() => window.__phase5PostCount);
  const result = { ok: errors.length === 0 && failedResponses.length === 0 && postCount === 0 && results.every((item) => !item.visualize.horizontalOverflow && !item.verify.horizontalOverflow && !item.phase6.horizontalOverflow && item.visualize.rootRoutes === 8 && item.verify.rootRoutes === 8 && item.phase6.phase6Unavailable), target, postCount, errors, failedResponses, results };
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
} finally {
  await browser.close({ silent: true });
}

async function clickRoute(page, label) {
  const clicked = await page.evaluate((text) => {
    const button = [...document.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim().startsWith(text));
    button?.click();
    return Boolean(button);
  }, label);
  if (!clicked) throw new Error(`Route button ${label} was not found`);
  await delay(100);
}

async function metrics(page) {
  return page.evaluate(() => ({
    title: document.querySelector('main h1')?.textContent ?? '',
    contextHeading: document.querySelector('[aria-live="polite"] h2')?.textContent ?? '',
    rootRoutes: document.querySelectorAll('ol[aria-label="Lista equivalente de rutas editoriales"] > li').length,
    reviewTasks: document.querySelectorAll('article').length,
    horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    postCount: window.__phase5PostCount,
    visibleSyntheticLabel: document.body.innerText.includes('SIMULADO'),
    phase6Unavailable: document.body.innerText.includes('Fuera del alcance actual'),
    overflowing: [...document.querySelectorAll('body *')].map((element) => ({ element, rect: element.getBoundingClientRect() })).filter(({ rect }) => rect.right > window.innerWidth + 1 || rect.left < -1).slice(0, 12).map(({ element, rect }) => ({ tag: element.tagName, className: element.className, text: element.textContent?.trim().slice(0, 80), left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width) })),
  }));
}

async function screenshot(client, destination) {
  const metricsResult = await client.send('Page.getLayoutMetrics');
  const size = metricsResult.value.cssContentSize ?? metricsResult.value.contentSize;
  const captured = await client.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: true, clip: { x: 0, y: 0, width: size.width, height: size.height, scale: 1 } });
  fs.writeFileSync(destination, Buffer.from(captured.value.data, 'base64'));
}

async function waitFor(page, predicate) {
  const deadline = Date.now() + 15_000;
  do {
    if (await page.evaluate(predicate)) return;
    await delay(100);
  } while (Date.now() < deadline);
  const body = await page.evaluate(() => document.body.innerText.slice(0, 4_000));
  throw new Error(`Timed out waiting for visual QA state. Visible text: ${body}`);
}

function delay(milliseconds) { return new Promise((resolve) => setTimeout(resolve, milliseconds)); }

function createFixture() {
  const now = '2026-08-10T12:00:00.000Z';
  const packageId = 'production-package-visual';
  const runId = 'production-run-visual';
  const scriptId = 'script-version-visual';
  const scene = { id: 'scene-visual', order: 1, scriptSegmentId: 'segment-visual', narration: 'La producción conserva evidencia y revisión humana.', visualDirection: 'Composición vertical sobria con jerarquía editorial.', overlayText: 'Fuente sintética · 2026', spokenCitationIds: ['citation-visual'], onScreenCitationIds: ['citation-visual'], assetIds: ['asset-visual', 'asset-overlay'] };
  const assets = ['generated_visual', 'graphic_overlay'].map((kind, index) => ({ id: index ? 'asset-overlay' : 'asset-visual', sceneId: scene.id, kind, description: `Asset ${kind}`, provenance: { source: 'script_version', scriptVersionId: scriptId, scriptSegmentId: scene.scriptSegmentId, generatedBy: 'deterministic_production_adapter' }, rightsStatus: 'approved_for_use', checksum: String(index + 1).repeat(64), disclosureRequired: index === 0 }));
  const checks = ['container', 'codec', 'portrait', 'resolution', 'duration', 'size', 'checksum', 'transcript', 'spoken_citations', 'onscreen_citations', 'asset_checksums', 'asset_rights', 'branding', 'disclosure'].map((id) => ({ id, passed: true, detail: 'Control sintético aprobado.' }));
  const workspace = {
    profileId: 'profile-visual', approvedScripts: [{ id: scriptId, version: 1, title: 'Guion visual aprobado', immutableHash: 'a'.repeat(64), createdAt: now }],
    runs: [{ id: runId, tenantId: 'tenant-visual', userId: 'owner-visual', profileId: 'profile-visual', scriptVersionId: scriptId, scriptImmutableHash: 'a'.repeat(64), status: 'awaiting_final_review', packageId, latestMediaOutputId: 'media-visual', latestQaReportId: 'qa-visual', pendingReviewTaskId: 'review-final-visual', createdAt: now, updatedAt: now }],
    packages: [{ id: packageId, tenantId: 'tenant-visual', profileId: 'profile-visual', graphRunId: runId, scriptVersionId: scriptId, scriptImmutableHash: 'a'.repeat(64), version: 1, title: 'Paquete sintético listo para QA', storyboard: [scene], assets, brandTokens: ['impulso-wordmark', 'impulso-indigo', 'source-citation-safe-area'], requiredDisclosure: 'Visuales generados o asistidos por IA; contenido editorial revisado por una persona.', status: 'approved', reviewTaskId: 'review-plan-visual', approval: { reviewTaskId: 'review-plan-visual', reviewerId: 'reviewer-visual', reviewerRole: 'production_reviewer', action: 'approve', approvedAt: now }, immutableHash: 'b'.repeat(64), createdAt: now, updatedAt: now }],
    mediaOutputs: [{ id: 'media-visual', tenantId: 'tenant-visual', profileId: 'profile-visual', graphRunId: runId, productionPackageId: packageId, fileName: 'synthetic.mp4', mimeType: 'video/mp4', codec: 'h264', width: 1080, height: 1920, durationMs: 42_000, sizeBytes: 7_000_000, sha256: 'c'.repeat(64), transcript: scene.narration, renderedCitationIds: ['citation-visual'], assetChecksums: assets.map((asset) => asset.checksum), brandTokens: ['impulso-wordmark', 'impulso-indigo', 'source-citation-safe-area'], disclosureText: 'Visuales generados o asistidos por IA; contenido editorial revisado por una persona.', synthetic: true, submittedBy: 'operator-visual', submittedAt: now }],
    qaReports: [{ id: 'qa-visual', tenantId: 'tenant-visual', profileId: 'profile-visual', graphRunId: runId, productionPackageId: packageId, mediaOutputId: 'media-visual', policyVersion: 'phase5-production-qa-v1', checks, passed: true, createdAt: now }], approvedMediaVersions: [],
    pendingReviews: [{ id: 'review-final-visual', graphRunId: runId, gateId: 'final_media_approval_gate', requiredRole: 'production_reviewer', availableActions: ['approve', 'reject', 'cancel'], createdAt: now }],
  };
  return {
    profiles: { ok: true, profiles: [{ id: 'profile-visual', name: 'Perfil sintético de QA', status: 'eligible', selected: true }] },
    editorial: { ok: true, persistence: 'postgres', workspace: { profileId: 'profile-visual', eligible: true, activeIdentityVersion: 1, runs: [], sources: [], candidates: [], claims: [], citations: [], notes: [], scriptDrafts: [], scriptVersions: [], pendingReviews: [] } },
    production: { ok: true, persistence: 'postgres', workspace },
  };
}
