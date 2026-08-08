'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

type ProviderId = 'openai' | 'anthropic' | 'google-gemini' | 'openrouter' | 'moonshot-kimi' | 'deepseek' | 'alibaba-qwen' | 'zhipu-glm' | 'minimax' | 'bytedance-doubao' | 'custom-openai-compatible';
type ReasoningLevel = 'economy' | 'balanced' | 'deep' | 'maximum';

interface ModelSettingsStatus {
  ok: true;
  configuration?: {
    providerId: ProviderId;
    credentialId: string;
    endpoint?: string;
    modelId: string;
    reasoningLevel: ReasoningLevel;
    perRunSpendingLimitMicros: string;
    pricing: {
      state: 'configured' | 'unknown' | 'stale';
      currency: 'USD';
      inputMicrosPerMillionTokens?: string;
      outputMicrosPerMillionTokens?: string;
      effectiveAt?: string;
      source?: string;
      verification?: {
        status: 'VERIFIED_ZERO_COST' | 'PAID' | 'UNKNOWN' | 'STALE';
        zeroCostEligible: boolean;
        verifiedAt: string;
        expiresAt: string;
      };
    };
    enabled: boolean;
    unknownPricingAcknowledgedAt?: string;
    paidExecutionApproval?: { acknowledgedAt: string };
    lastSuccessfulTestAt?: string;
    lastSuccessfulLiveSmokeAt?: string;
    latestProbe?: ProbeResult;
    fallback: {
      enabled: boolean;
      routes: Array<{ providerId: ProviderId; modelId: string; credentialId: string; endpoint?: string }>;
      maximumAdditionalCostMicros: string;
      dataRoutingConsent: boolean;
      eligibleErrorClasses: string[];
      crossProviderTransmissionAllowed: boolean;
    };
  };
  credentials: Array<{
    id: string;
    providerId: ProviderId;
    storageMode: 'session' | 'encrypted';
    maskedSuffix: string;
    verificationStatus: string;
    available: boolean;
    updatedAt: string;
  }>;
  providers: Array<{
    id: ProviderId;
    label: string;
    protocol: string;
    compatibility: 'native' | 'requires_probe';
    baseUrl?: string;
    credentialOwner: string;
    defaultModels: string[];
    notes: string[];
  }>;
  eligibility: Array<{
    nodeId: string;
    capability: string;
    eligible: boolean;
    minimumReasoningLevel: ReasoningLevel;
    maximumCostMicros: string;
    maximumCallCostMicros: string;
    missingCapabilities: string[];
  }>;
  pricingState: 'configured' | 'unknown' | 'stale';
  liveValidation: {
    provenanceMode: 'real_provider' | 'deterministic_demo';
    readyForSmoke: boolean;
    readyForHumanAnamnesis: boolean;
    smokeCurrent: boolean;
    lastSuccessfulLiveSmokeAt?: string;
    missingCapabilities: string[];
    credential?: { storageMode: 'session' | 'encrypted'; available: boolean; verificationStatus: string; maskedSuffix: string };
  };
  defaultModel: {
    candidate: {
      providerId: ProviderId;
      modelId: string;
      providerLabel: string;
      modelLabel: string;
      credentialOwner: string;
      recommendedReasoningLevel: ReasoningLevel;
    };
    selected: boolean;
    status: 'AVAILABLE' | 'UNAVAILABLE';
    message: string;
    pricingStatus: 'VERIFIED_ZERO_COST' | 'PAID' | 'UNKNOWN' | 'STALE';
    zeroCostEligible: boolean;
    evidence: {
      candidate: true;
      capabilityValidated: boolean;
      pricingVerified: boolean;
      liveValidatedForAnamnesis: boolean;
    };
    privacyStatement: string;
    unavailableReasons: string[];
  };
}

interface ProbeResult {
  passed: boolean;
  checkedAt: string;
  latencyMs: number;
  checks: Array<{ name: string; passed: boolean; detail: string }>;
  capabilities: Record<string, boolean | number | string[]>;
}

const REASONING_LABELS: Record<ReasoningLevel, string> = {
  economy: 'Economy', balanced: 'Balanced', deep: 'Deep', maximum: 'Maximum',
};

export default function ModelSettingsPanel() {
  const [status, setStatus] = useState<ModelSettingsStatus>();
  const [providerId, setProviderId] = useState<ProviderId>('openai');
  const [modelId, setModelId] = useState('');
  const [endpoint, setEndpoint] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [storageMode, setStorageMode] = useState<'session' | 'encrypted'>('session');
  const [reasoningLevel, setReasoningLevel] = useState<ReasoningLevel>('balanced');
  const [runLimit, setRunLimit] = useState('0.50');
  const [inputPrice, setInputPrice] = useState('');
  const [outputPrice, setOutputPrice] = useState('');
  const [unknownPricingAcknowledged, setUnknownPricingAcknowledged] = useState(false);
  const [paidExecutionAcknowledged, setPaidExecutionAcknowledged] = useState(false);
  const [liveCostAcknowledged, setLiveCostAcknowledged] = useState(false);
  const [fallbackEnabled, setFallbackEnabled] = useState(false);
  const [fallbackProvider, setFallbackProvider] = useState<ProviderId>('openai');
  const [fallbackModel, setFallbackModel] = useState('');
  const [fallbackCredential, setFallbackCredential] = useState('');
  const [fallbackEndpoint, setFallbackEndpoint] = useState('');
  const [fallbackLimit, setFallbackLimit] = useState('0.25');
  const [routingConsent, setRoutingConsent] = useState(false);
  const [crossProviderConsent, setCrossProviderConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string }>();
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const applyStatus = useCallback((next: ModelSettingsStatus) => {
    setStatus(next);
    const config = next.configuration;
    if (!config) return;
    setProviderId(config.providerId);
    setModelId(config.modelId);
    setEndpoint(config.endpoint ?? '');
    setReasoningLevel(config.reasoningLevel);
    setRunLimit(microsToDollars(config.perRunSpendingLimitMicros));
    setInputPrice(config.pricing.inputMicrosPerMillionTokens ? microsToDollars(config.pricing.inputMicrosPerMillionTokens) : '');
    setOutputPrice(config.pricing.outputMicrosPerMillionTokens ? microsToDollars(config.pricing.outputMicrosPerMillionTokens) : '');
    setUnknownPricingAcknowledged(Boolean(config.unknownPricingAcknowledgedAt));
    setPaidExecutionAcknowledged(Boolean(config.paidExecutionApproval));
    setFallbackEnabled(config.fallback.enabled);
    setFallbackLimit(microsToDollars(config.fallback.maximumAdditionalCostMicros));
    setRoutingConsent(config.fallback.dataRoutingConsent);
    setCrossProviderConsent(config.fallback.crossProviderTransmissionAllowed);
    const route = config.fallback.routes[0];
    if (route) {
      setFallbackProvider(route.providerId);
      setFallbackModel(route.modelId);
      setFallbackCredential(route.credentialId);
      setFallbackEndpoint(route.endpoint ?? '');
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/model-settings', { cache: 'no-store' });
      const body = await response.json() as ModelSettingsStatus | { ok: false; error: { message: string } };
      if (!response.ok || !body.ok) throw new Error('error' in body ? body.error.message : 'No se pudo cargar la configuración.');
      applyStatus(body);
    } catch (error) {
      setMessage({ kind: 'error', text: error instanceof Error ? error.message : 'No se pudo cargar la configuración.' });
    }
  }, [applyStatus]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const selectedProvider = status?.providers.find((provider) => provider.id === providerId);
  const providerCredentials = useMemo(
    () => status?.credentials.filter((credential) => credential.providerId === providerId) ?? [],
    [providerId, status?.credentials],
  );
  const fallbackCredentials = useMemo(
    () => status?.credentials.filter((credential) => credential.providerId === fallbackProvider) ?? [],
    [fallbackProvider, status?.credentials],
  );
  const activeCredential = status?.configuration?.providerId === providerId
    ? status.configuration.credentialId
    : providerCredentials[0]?.id;

  function useDefaultCandidate() {
    const candidate = status?.defaultModel.candidate;
    if (!candidate) return;
    setProviderId(candidate.providerId);
    setModelId(candidate.modelId);
    setEndpoint('');
    setReasoningLevel(candidate.recommendedReasoningLevel);
    setRunLimit('0');
    setInputPrice('');
    setOutputPrice('');
    setUnknownPricingAcknowledged(false);
    setPaidExecutionAcknowledged(false);
    setFallbackEnabled(false);
    setAdvancedOpen(true);
    setMessage({ kind: 'success', text: 'Candidato predeterminado seleccionado. Añade tu clave de OpenRouter y guarda la configuración.' });
  }

  function selectProvider(value: ProviderId) {
    setProviderId(value);
    const preset = status?.providers.find((provider) => provider.id === value);
    if (preset?.defaultModels[0]) setModelId(preset.defaultModels[0]);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(undefined);
    try {
      let credentialId = activeCredential;
      if (apiKey) {
        const credentialResponse = await command({ action: 'save_credential', providerId, apiKey, storageMode }) as ModelSettingsStatus & { credential: { id: string } };
        credentialId = credentialResponse.credential.id;
        applyStatus(credentialResponse);
      }
      if (!credentialId) throw new Error('Introduce una clave o selecciona una credencial existente.');
      if (!modelId.trim()) throw new Error('Indica el identificador exacto del modelo.');
      if (Boolean(inputPrice) !== Boolean(outputPrice)) throw new Error('Configura ambos precios por millon o deja ambos vacios.');
      if (fallbackEnabled && (!fallbackCredential || !fallbackModel.trim())) {
        throw new Error('El fallback explícito requiere modelo y credencial.');
      }
      const body = await command({
        action: 'save_configuration', providerId, credentialId, modelId: modelId.trim(),
        endpoint: endpoint.trim() || undefined, reasoningLevel,
        perRunSpendingLimitMicros: dollarsToMicros(runLimit), warningThresholdBps: 8_000,
        pricing: providerId !== 'openrouter' && inputPrice && outputPrice ? {
          state: 'configured', currency: 'USD',
          inputMicrosPerMillionTokens: dollarsToMicros(inputPrice),
          outputMicrosPerMillionTokens: dollarsToMicros(outputPrice),
        } : { state: 'unknown', currency: 'USD' },
        unknownPricingAcknowledged: !inputPrice && !outputPrice && unknownPricingAcknowledged,
        paidExecutionAcknowledged,
        fallback: fallbackEnabled ? {
          enabled: true,
          routes: [{ providerId: fallbackProvider, modelId: fallbackModel.trim(), credentialId: fallbackCredential, endpoint: fallbackEndpoint.trim() || undefined }],
          maximumAdditionalCostMicros: dollarsToMicros(fallbackLimit),
          dataRoutingConsent: routingConsent,
          eligibleErrorClasses: ['rate_limit', 'timeout', 'provider'],
          crossProviderTransmissionAllowed: crossProviderConsent,
        } : {
          enabled: false, routes: [], maximumAdditionalCostMicros: '0', dataRoutingConsent: false,
          eligibleErrorClasses: [], crossProviderTransmissionAllowed: false,
        },
      }) as ModelSettingsStatus;
      applyStatus(body);
      setMessage({ kind: 'success', text: 'Configuración guardada. Debe pasar la prueba antes de ser elegible.' });
    } catch (error) {
      setMessage({ kind: 'error', text: error instanceof Error ? error.message : 'No se pudo guardar.' });
    } finally {
      setApiKey('');
      setBusy(false);
    }
  }

  async function testConnection() {
    setBusy(true);
    setMessage(undefined);
    try {
      const body = await command({ action: 'test_connection' }) as ModelSettingsStatus & { probe: ProbeResult };
      applyStatus(body);
      setMessage({ kind: body.probe.passed ? 'success' : 'error', text: body.probe.passed ? 'Conexión y salida estructurada validadas.' : 'El modelo no superó la prueba de capacidades.' });
    } catch (error) {
      setMessage({ kind: 'error', text: error instanceof Error ? error.message : 'La prueba falló.' });
    } finally { setBusy(false); }
  }

  async function runLiveSmoke() {
    setBusy(true);
    setMessage(undefined);
    try {
      const body = await liveCommand({ action: 'synthetic_smoke', costAcknowledged: liveCostAcknowledged });
      setLiveCostAcknowledged(false);
      await load();
      setMessage({
        kind: 'success',
        text: `Lane A superada con modelo real: ${body.smoke.provider}/${body.smoke.model} · ${body.smoke.latencyMs} ms.`,
      });
    } catch (error) {
      setMessage({ kind: 'error', text: error instanceof Error ? error.message : 'La prueba live falló.' });
    } finally { setBusy(false); }
  }

  async function disableProvider() {
    setBusy(true);
    try {
      applyStatus(await command({ action: 'disable_provider' }) as ModelSettingsStatus);
      setMessage({ kind: 'success', text: 'Proveedor desactivado. No se enviarán respuestas de entrevista.' });
    } catch (error) {
      setMessage({ kind: 'error', text: error instanceof Error ? error.message : 'No se pudo desactivar.' });
    } finally { setBusy(false); }
  }

  async function deleteCredential() {
    const credentialId = activeCredential;
    if (!credentialId) return;
    setBusy(true);
    try {
      applyStatus(await command({ action: 'delete_credential', credentialId }) as ModelSettingsStatus);
      setMessage({ kind: 'success', text: 'Credencial eliminada y configuración asociada desactivada.' });
    } catch (error) {
      setMessage({ kind: 'error', text: error instanceof Error ? error.message : 'No se pudo eliminar.' });
    } finally { setBusy(false); }
  }

  return (
    <details className="model-settings-panel">
      <summary>
        <span><strong>Proveedor de modelo</strong><small>{settingsSummary(status)}</small></span>
        <span className={`model-status-dot ${status?.configuration?.latestProbe?.passed ? 'ready' : 'pending'}`} aria-hidden="true" />
      </summary>
      <div className="model-settings-body">
        <p className="settings-boundary">La clave se envía una sola vez al servidor, nunca se vuelve a mostrar y no se guarda en el navegador.</p>
        {message && <p className={`notice ${message.kind}`} role={message.kind === 'error' ? 'alert' : 'status'}>{message.text}</p>}
        <section className="ai-engine-default" aria-labelledby="ai-engine-title">
          <div>
            <small id="ai-engine-title">AI engine</small>
            <strong>Default</strong>
            <span>{status?.defaultModel.candidate.providerLabel ?? 'OpenRouter'} · MAI-DS-R1</span>
            <em>Zero-cost candidate</em>
          </div>
          <div className="default-evidence" aria-label="Evidencia del modelo predeterminado">
            <EvidenceBadge label="Candidate" ready />
            <EvidenceBadge label="Capability validated" ready={status?.defaultModel.evidence.capabilityValidated === true} />
            <EvidenceBadge label="Pricing verified" ready={status?.defaultModel.evidence.pricingVerified === true} />
            <EvidenceBadge label="Live validated for Anamnesis" ready={status?.defaultModel.evidence.liveValidatedForAnamnesis === true} />
          </div>
          <p>{status?.defaultModel.message ?? 'Modelo gratuito predeterminado no disponible actualmente.'}</p>
          <p className="privacy-statement">{status?.defaultModel.privacyStatement ?? 'No se afirma Zero Data Retention antes de verificar la ruta.'}</p>
          <button type="button" onClick={useDefaultCandidate} disabled={busy || !status}>Use default</button>
        </section>
        <details className="advanced-model-settings" open={advancedOpen} onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}>
          <summary><span><strong>Advanced</strong><small>Bring your own model</small></span><span>Configure</span></summary>
        <form onSubmit={save} className="model-settings-form">
          <label>Proveedor
            <select value={providerId} onChange={(event) => selectProvider(event.target.value as ProviderId)} disabled={busy}>
              {status?.providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.label}</option>)}
            </select>
          </label>
          <label>Modelo exacto<input value={modelId} onChange={(event) => setModelId(event.target.value)} placeholder="Identificador del proveedor" required /></label>
          {(providerId === 'custom-openai-compatible' || endpoint) && <label>Endpoint compatible<input type="url" value={endpoint} onChange={(event) => setEndpoint(event.target.value)} placeholder={selectedProvider?.baseUrl ?? 'https://…/v1'} required={providerId === 'custom-openai-compatible'} /></label>}
          <label>Clave API {activeCredential && <small>Actual: {providerCredentials.find((item) => item.id === activeCredential)?.maskedSuffix}</small>}<input type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} autoComplete="new-password" placeholder={activeCredential ? 'Dejar vacío para conservar' : 'Introduce la clave'} /></label>
          <label>Almacenamiento de la nueva clave<select value={storageMode} onChange={(event) => setStorageMode(event.target.value as 'session' | 'encrypted')}><option value="session">Session only · desaparece al terminar el runtime</option><option value="encrypted">Encrypted at rest · servidor y master key</option></select></label>
          <label>Nivel de razonamiento<select value={reasoningLevel} onChange={(event) => setReasoningLevel(event.target.value as ReasoningLevel)}>{Object.entries(REASONING_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label>Límite por ejecución (USD, no es un cargo garantizado)<input inputMode="decimal" value={runLimit} onChange={(event) => setRunLimit(event.target.value)} pattern="\d+(\.\d{1,6})?" required /></label>
          <fieldset className="pricing-settings">
            <legend>Precios para estimacion (USD por millon de tokens)</legend>
            {providerId === 'openrouter'
              ? <p>OpenRouter se verifica con metadatos vigentes del proveedor. El sufijo <code>:free</code> no demuestra costo cero.</p>
              : <p>Opcional. Verifica la tarifa vigente del modelo; una estimacion no garantiza el cargo final.</p>}
            {providerId !== 'openrouter' && <div className="fallback-grid">
              <label>Tokens de entrada<input inputMode="decimal" value={inputPrice} onChange={(event) => setInputPrice(event.target.value)} pattern="\d+(\.\d{1,6})?" placeholder="Desconocido" /></label>
              <label>Tokens de salida<input inputMode="decimal" value={outputPrice} onChange={(event) => setOutputPrice(event.target.value)} pattern="\d+(\.\d{1,6})?" placeholder="Desconocido" /></label>
            </div>}
            {providerId !== 'openrouter' && !inputPrice && !outputPrice && <label className="checkbox-label"><input type="checkbox" checked={unknownPricingAcknowledged} onChange={(event) => setUnknownPricingAcknowledged(event.target.checked)} /> Reconozco que el precio del modelo es desconocido; el costo real puede no estimarse antes de la llamada.</label>}
            <label className="checkbox-label paid-activation"><input type="checkbox" checked={paidExecutionAcknowledged} onChange={(event) => setPaidExecutionAcknowledged(event.target.checked)} /> Activo explícitamente la primera ejecución potencialmente pagada para {selectedProvider?.label ?? providerId} / {modelId || 'modelo pendiente'}, razonamiento {REASONING_LABELS[reasoningLevel]}, precio {priceDisclosure(inputPrice, outputPrice)}, presupuesto máximo USD {runLimit || '0'}.</label>
          </fieldset>
          <fieldset className="fallback-settings">
            <legend>Fallback explícito</legend>
            <label className="checkbox-label"><input type="checkbox" checked={fallbackEnabled} onChange={(event) => setFallbackEnabled(event.target.checked)} /> Configurar fallback</label>
            {fallbackEnabled && <div className="fallback-grid">
              <label>Proveedor alternativo<select value={fallbackProvider} onChange={(event) => setFallbackProvider(event.target.value as ProviderId)}>{status?.providers.map((provider) => <option key={provider.id} value={provider.id}>{provider.label}</option>)}</select></label>
              <label>Modelo alternativo<input value={fallbackModel} onChange={(event) => setFallbackModel(event.target.value)} required /></label>
              <label>Credencial alterna<select value={fallbackCredential} onChange={(event) => setFallbackCredential(event.target.value)} required><option value="">Seleccionar…</option>{fallbackCredentials.map((item) => <option key={item.id} value={item.id}>{item.maskedSuffix}</option>)}</select></label>
              <label>Endpoint alternativo<input type="url" value={fallbackEndpoint} onChange={(event) => setFallbackEndpoint(event.target.value)} placeholder="Usar preset" /></label>
              <label>Costo adicional máximo (USD)<input inputMode="decimal" value={fallbackLimit} onChange={(event) => setFallbackLimit(event.target.value)} /></label>
              <label className="checkbox-label"><input type="checkbox" checked={routingConsent} onChange={(event) => setRoutingConsent(event.target.checked)} required /> Autorizo el enrutamiento alternativo para errores elegibles.</label>
              <label className="checkbox-label"><input type="checkbox" checked={crossProviderConsent} onChange={(event) => setCrossProviderConsent(event.target.checked)} /> Autorizo transmisión entre proveedores distintos.</label>
            </div>}
          </fieldset>
          <div className="settings-actions">
            <button type="submit" disabled={busy}>Guardar configuración</button>
            <button type="button" className="secondary" onClick={testConnection} disabled={busy || !status?.configuration}>Probar conexión</button>
            <button type="button" className="secondary" onClick={runLiveSmoke} disabled={busy || !status?.liveValidation.readyForSmoke || !liveCostAcknowledged}>Ejecutar Lane A live</button>
            <button type="button" className="secondary" onClick={disableProvider} disabled={busy || !status?.configuration?.enabled}>Desactivar</button>
            <button type="button" className="danger" onClick={deleteCredential} disabled={busy || !activeCredential}>Eliminar credencial</button>
          </div>
          <label className="checkbox-label"><input type="checkbox" checked={liveCostAcknowledged} onChange={(event) => setLiveCostAcknowledged(event.target.checked)} /> Entiendo que Lane A enviará un fixture sintético al proveedor real y puede generar un costo pequeño.</label>
        </form>
        </details>
        <section className="model-status-grid" aria-label="Estado del modelo">
          <StatusItem label="Proveedor" value={selectedProvider?.label ?? 'Sin seleccionar'} />
          <StatusItem label="Modelo" value={status?.configuration?.modelId ?? 'Sin configurar'} />
          <StatusItem label="Razonamiento" value={status?.configuration ? REASONING_LABELS[status.configuration.reasoningLevel] : '—'} />
          <StatusItem label="Credencial" value={credentialLabel(providerCredentials.find((item) => item.id === activeCredential))} />
          <StatusItem label="Costo estimado" value={pricingLabel(status)} />
          <StatusItem label="Última prueba" value={status?.configuration?.lastSuccessfulTestAt ? formatDate(status.configuration.lastSuccessfulTestAt) : 'Nunca'} />
          <StatusItem label="Fallback" value={status?.configuration?.fallback.enabled ? 'Configurado explícitamente' : 'Desactivado'} />
          <StatusItem label="Proveniencia" value={status?.liveValidation.provenanceMode === 'real_provider' ? 'Modelo real configurado' : 'Modo determinista explícito'} />
          <StatusItem label="Lane A" value={status?.liveValidation.smokeCurrent ? `Superada · ${formatDate(status.liveValidation.lastSuccessfulLiveSmokeAt!)}` : 'Pendiente'} />
        </section>
        {status?.liveValidation.credential?.storageMode === 'session' && !status.liveValidation.credential.available && <p className="notice error" role="alert">La credencial Session only expiró con el runtime. Vuelve a introducirla aquí y repite la prueba de conexión; nunca la pegues en Codex.</p>}
        {status?.configuration?.latestProbe && <section className="capability-results">
          <h3>Validación de capacidades</h3>
          <p>{status.configuration.latestProbe.passed ? 'Probe vigente y satisfactorio.' : 'Probe fallido; el modelo no es elegible.'} · {status.configuration.latestProbe.latencyMs} ms</p>
          <ul>{status.eligibility.map((item) => <li key={item.nodeId}><span>{humanize(item.capability)}</span><strong className={item.eligible ? 'eligible' : 'ineligible'}>{item.eligible ? 'Elegible' : `No elegible${item.missingCapabilities.length ? ` · falta ${item.missingCapabilities.join(', ')}` : ''}`}</strong></li>)}</ul>
        </section>}
      </div>
    </details>
  );
}

function StatusItem({ label, value }: { label: string; value: string }) { return <div><small>{label}</small><strong>{value}</strong></div>; }

function EvidenceBadge({ label, ready }: { label: string; ready: boolean }) {
  return <span className={ready ? 'verified' : 'pending'}>{label} · {ready ? 'sí' : 'pendiente'}</span>;
}

async function command(payload: Record<string, unknown>) {
  const response = await fetch('/api/model-settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  const body = await response.json() as { ok: boolean; error?: { message: string } };
  if (!response.ok || !body.ok) throw new Error(body.error?.message ?? 'La operación no pudo completarse.');
  return body;
}

async function liveCommand(payload: Record<string, unknown>) {
  const response = await fetch('/api/alpha-live', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  const body = await response.json() as {
    ok: boolean;
    error?: { message: string };
    smoke: { provider: string; model: string; latencyMs: number };
  };
  if (!response.ok || !body.ok) throw new Error(body.error?.message ?? 'La operación live no pudo completarse.');
  return body;
}

function credentialLabel(value: ModelSettingsStatus['credentials'][number] | undefined): string {
  if (!value) return 'sin credencial';
  if (!value.available) return `${value.verificationStatus} · reconexión requerida`;
  return `${value.verificationStatus} · ${value.storageMode === 'session' ? 'Session only' : 'Encrypted at rest'}`;
}

function dollarsToMicros(value: string): string {
  const match = /^(\d+)(?:\.(\d{1,6}))?$/.exec(value.trim());
  if (!match) throw new Error('El límite debe usar hasta seis decimales.');
  return `${match[1]}${(match[2] ?? '').padEnd(6, '0')}`.replace(/^0+(?=\d)/, '');
}

function microsToDollars(value: string): string {
  const normalized = value.padStart(7, '0');
  const whole = normalized.slice(0, -6);
  const fraction = normalized.slice(-6).replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
}

function settingsSummary(status: ModelSettingsStatus | undefined): string {
  const config = status?.configuration;
  if (!config) return 'Deterministic demo · configura BYOK para usar un modelo real';
  if (!config.enabled) return `${config.providerId} desactivado`;
  return `${config.providerId} · ${config.modelId} · ${config.latestProbe?.passed ? 'validado' : 'pendiente de prueba'}`;
}

function pricingLabel(status: ModelSettingsStatus | undefined): string {
  if (status?.defaultModel.selected) {
    if (status.defaultModel.pricingStatus === 'VERIFIED_ZERO_COST') return 'Costo cero verificado · metadatos de OpenRouter';
    if (status.defaultModel.pricingStatus === 'PAID') return 'Pagado · requiere activación explícita';
    if (status.defaultModel.pricingStatus === 'STALE') return 'No gratuito · verificación de precio obsoleta';
    return 'No gratuito · precio sin verificar';
  }
  if (status?.pricingState === 'configured') return 'Estimable · tarifa configurada por el usuario';
  if (status?.pricingState === 'stale') return 'Desconocido · tarifa marcada como obsoleta';
  return 'Desconocido · precios no configurados';
}

function priceDisclosure(inputPrice: string, outputPrice: string): string {
  return inputPrice && outputPrice
    ? `entrada USD ${inputPrice}/M y salida USD ${outputPrice}/M`
    : 'desconocido o pendiente de verificación';
}

function humanize(value: string): string { return value.replaceAll('_', ' '); }

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}
