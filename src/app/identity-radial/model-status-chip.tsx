'use client';

import { useEffect, useState } from 'react';
import { MODEL_SETTINGS_UPDATED_EVENT } from '../model-settings-policy';
import styles from './identity-radial.module.css';

interface SafeModelStatus {
  ok: true;
  configuration?: {
    providerId: string;
    modelId: string;
    reasoningLevel: 'economy' | 'balanced' | 'deep' | 'maximum';
    enabled: boolean;
    latestProbe?: { passed: boolean };
  };
  providers: Array<{ id: string; label: string }>;
  liveValidation: {
    provenanceMode: 'real_provider' | 'deterministic_demo';
    readyForHumanAnamnesis: boolean;
    smokeCurrent: boolean;
    credential?: { storageMode: 'session' | 'encrypted'; available: boolean };
  };
}

const reasoningLabels: Record<string, string> = {
  economy: 'Economy',
  balanced: 'Balanced',
  deep: 'Deep',
  maximum: 'Maximum',
};

export default function ModelStatusChip() {
  const [status, setStatus] = useState<SafeModelStatus>();
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const load = () => {
      void fetch('/api/model-settings', { cache: 'no-store', signal: controller.signal })
        .then(async (response) => {
          const body = await response.json() as SafeModelStatus;
          if (!response.ok || !body.ok) throw new Error('MODEL_SETTINGS_UNAVAILABLE');
          setStatus(body);
          setUnavailable(false);
        })
        .catch((error: unknown) => {
          if (!(error instanceof DOMException && error.name === 'AbortError')) setUnavailable(true);
        });
    };
    load();
    window.addEventListener(MODEL_SETTINGS_UPDATED_EVENT, load);
    return () => {
      controller.abort();
      window.removeEventListener(MODEL_SETTINGS_UPDATED_EVENT, load);
    };
  }, []);

  const config = status?.configuration;
  const provider = status?.providers.find((item) => item.id === config?.providerId)?.label ?? config?.providerId;
  const ready = Boolean(config?.enabled && config.latestProbe?.passed && status?.liveValidation.readyForHumanAnamnesis);
  const connection = ready
    ? 'Modelo real activo'
    : status?.liveValidation.credential?.storageMode === 'session' && !status.liveValidation.credential.available
      ? 'Reconectar credencial'
      : status?.liveValidation.smokeCurrent ? 'Listo' : 'Lane A pendiente';
  return (
    <div className={styles.modelChip} aria-label="Estado compacto del proveedor de modelo">
      <span className={ready ? styles.modelReady : styles.modelPending} aria-hidden="true" />
      <div>
        <strong>{unavailable
          ? 'Estado de modelo no disponible'
          : config
            ? `${provider} · ${config.modelId}`
            : 'Sin proveedor real configurado'}</strong>
        <small>{config
          ? `${reasoningLabels[config.reasoningLevel]} · ${connection}`
          : 'Modo determinista explícito'}</small>
      </div>
    </div>
  );
}
