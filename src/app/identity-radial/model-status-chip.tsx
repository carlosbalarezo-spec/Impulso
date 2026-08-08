'use client';

import { useEffect, useState } from 'react';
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
    void fetch('/api/model-settings', { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        const body = await response.json() as SafeModelStatus;
        if (!response.ok || !body.ok) throw new Error('MODEL_SETTINGS_UNAVAILABLE');
        setStatus(body);
      })
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === 'AbortError')) setUnavailable(true);
      });
    return () => controller.abort();
  }, []);

  const config = status?.configuration;
  const provider = status?.providers.find((item) => item.id === config?.providerId)?.label ?? config?.providerId;
  const ready = Boolean(config?.enabled && config.latestProbe?.passed);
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
          ? `${reasoningLabels[config.reasoningLevel]} · ${ready ? 'Conectado' : config.enabled ? 'Prueba pendiente' : 'Desactivado'}`
          : 'Modo Alpha determinista'}</small>
      </div>
    </div>
  );
}
