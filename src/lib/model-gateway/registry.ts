import { GraphKernelError, cloneJson } from '../graph-kernel';
import { requireCapabilities } from './policies';
import type {
  CapabilityProbeResult,
  ModelCapabilities,
  ModelCapabilityRegistry,
  ModelProviderAdapter,
  ModelProviderId,
  ModelProviderRegistry,
  ModelRegistration,
  ProviderPreset,
} from './types';

const CONSERVATIVE_COMPATIBLE_CAPABILITIES: ModelCapabilities = {
  structuredJson: true,
  schemaCompliance: false,
  reasoningControls: false,
  contextCompatibility: false,
  toolSupport: false,
  streaming: true,
  multimodality: ['text'],
  temperature: true,
  seed: false,
  tokenUsageReporting: true,
  costReporting: false,
  rateLimitHeaders: false,
  unsupportedParameters: ['reasoning', 'seed'],
};

export const PROVIDER_PRESETS: ProviderPreset[] = [
  preset({
    id: 'openai', label: 'OpenAI', protocol: 'openai-responses', compatibility: 'native',
    baseUrl: 'https://api.openai.com/v1', apiPath: '/responses', authentication: 'bearer',
    documentationUrl: 'https://platform.openai.com/docs/api-reference/responses',
    defaultModels: [],
    capabilities: { ...CONSERVATIVE_COMPATIBLE_CAPABILITIES, schemaCompliance: true, reasoningControls: true, contextCompatibility: true, toolSupport: true, multimodality: ['text', 'image'], rateLimitHeaders: true },
    parameters: { reasoning: 'reasoning.effort', temperature: 'temperature', maxOutputTokens: 'max_output_tokens' },
    notes: ['Native Responses adapter. Model identifiers and pricing must be configured explicitly.'],
  }),
  preset({
    id: 'anthropic', label: 'Anthropic Claude', protocol: 'anthropic-messages', compatibility: 'native',
    baseUrl: 'https://api.anthropic.com/v1', apiPath: '/messages', authentication: 'x-api-key',
    documentationUrl: 'https://docs.anthropic.com/en/api/messages',
    defaultModels: [],
    capabilities: { ...CONSERVATIVE_COMPATIBLE_CAPABILITIES, schemaCompliance: true, reasoningControls: true, contextCompatibility: true, toolSupport: true, multimodality: ['text', 'image', 'document'] },
    parameters: { reasoning: 'thinking.budget_tokens', temperature: 'temperature', maxOutputTokens: 'max_tokens' },
    notes: ['Native Messages adapter. Extended thinking is sent only after the capability probe validates it.'],
  }),
  preset({
    id: 'google-gemini', label: 'Google Gemini', protocol: 'google-generate-content', compatibility: 'native',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta', apiPath: '/models/{model}:generateContent', authentication: 'x-goog-api-key',
    documentationUrl: 'https://ai.google.dev/api/generate-content',
    defaultModels: [],
    capabilities: { ...CONSERVATIVE_COMPATIBLE_CAPABILITIES, schemaCompliance: true, reasoningControls: true, contextCompatibility: true, toolSupport: true, multimodality: ['text', 'image', 'audio', 'video', 'document'] },
    parameters: { reasoning: 'generationConfig.thinkingConfig.thinkingLevel', temperature: 'generationConfig.temperature', maxOutputTokens: 'generationConfig.maxOutputTokens' },
    notes: ['Native generateContent adapter using the x-goog-api-key header; the key is never placed in a URL.'],
  }),
  compatible('moonshot-kimi', 'Moonshot AI / Kimi', 'https://api.moonshot.ai/v1', 'https://platform.moonshot.ai/docs'),
  compatible('deepseek', 'DeepSeek', 'https://api.deepseek.com', 'https://api-docs.deepseek.com/'),
  compatible('alibaba-qwen', 'Alibaba Qwen', 'https://dashscope.aliyuncs.com/compatible-mode/v1', 'https://help.aliyun.com/en/model-studio/compatibility-of-openai-with-dashscope'),
  compatible('zhipu-glm', 'Zhipu AI / GLM', 'https://open.bigmodel.cn/api/paas/v4', 'https://docs.bigmodel.cn/cn/guide/platform/model-migration'),
  compatible('minimax', 'MiniMax', 'https://api.minimax.io/v1', 'https://platform.minimax.io/docs/token-plan/other-tools'),
  compatible('bytedance-doubao', 'ByteDance Doubao', 'https://ark.cn-beijing.volces.com/api/v3', 'https://www.volcengine.com/docs/82379/1795150'),
  compatible('custom-openai-compatible', 'Custom OpenAI-compatible endpoint', undefined, 'https://platform.openai.com/docs/api-reference/chat'),
];

export class DefaultModelProviderRegistry implements ModelProviderRegistry {
  private readonly presets = new Map<ModelProviderId, ProviderPreset>();
  private readonly adapters = new Map<string, ModelProviderAdapter>();

  constructor(adapters: ModelProviderAdapter[] = [], presets: ProviderPreset[] = PROVIDER_PRESETS) {
    for (const adapter of adapters) this.adapters.set(adapter.protocol, adapter);
    for (const item of presets) this.registerPreset(item);
  }

  registerPreset(presetValue: ProviderPreset): void {
    if (this.presets.has(presetValue.id)) {
      throw new GraphKernelError('DUPLICATE_MODEL_PROVIDER', `Provider ${presetValue.id} is already registered`);
    }
    this.presets.set(presetValue.id, clonePreset(presetValue));
  }

  getPreset(providerId: ModelProviderId): ProviderPreset {
    const value = this.presets.get(providerId);
    if (!value) throw new GraphKernelError('UNKNOWN_MODEL_PROVIDER', `Provider ${providerId} is not registered`);
    return clonePreset(value);
  }

  listPresets(): ProviderPreset[] {
    return [...this.presets.values()].map(clonePreset);
  }

  adapterFor(providerId: ModelProviderId): ModelProviderAdapter {
    const presetValue = this.getPreset(providerId);
    const adapter = this.adapters.get(presetValue.protocol);
    if (!adapter) {
      throw new GraphKernelError('MODEL_PROVIDER_ADAPTER_UNAVAILABLE', `No adapter is registered for ${presetValue.protocol}`);
    }
    return adapter;
  }
}

export class DefaultModelCapabilityRegistry implements ModelCapabilityRegistry {
  private readonly models = new Map<string, ModelRegistration>();
  private readonly probes = new Map<string, CapabilityProbeResult>();

  registerModel(registration: ModelRegistration): void {
    const key = modelKey(registration.providerId, registration.modelId);
    if (this.models.has(key)) {
      throw new GraphKernelError('DUPLICATE_MODEL_REGISTRATION', `Model ${key} is already registered`);
    }
    this.models.set(key, cloneRegistration(registration));
  }

  getModel(providerId: ModelProviderId, modelId: string): ModelRegistration {
    const value = this.models.get(modelKey(providerId, modelId));
    if (!value) {
      throw new GraphKernelError('UNSUPPORTED_MODEL', `Model ${providerId}/${modelId} has not been registered`);
    }
    return cloneRegistration(value);
  }

  recordProbe(result: CapabilityProbeResult): void {
    this.getModel(result.providerId, result.modelId);
    this.probes.set(probeKey(result.providerId, result.modelId, normalizeEndpoint(result.endpoint)), cloneJson(result));
  }

  requireEligible(input: {
    providerId: ModelProviderId;
    modelId: string;
    endpoint: string;
    requirements: Array<keyof ModelCapabilities>;
    now: string;
  }): CapabilityProbeResult {
    this.getModel(input.providerId, input.modelId);
    const result = this.probes.get(probeKey(input.providerId, input.modelId, normalizeEndpoint(input.endpoint)));
    if (!result || !result.passed) {
      throw new GraphKernelError('MODEL_CAPABILITY_PROBE_REQUIRED', 'Provider/model must pass a capability probe before use');
    }
    if (Date.parse(result.expiresAt) <= Date.parse(input.now)) {
      throw new GraphKernelError('MODEL_CAPABILITY_PROBE_EXPIRED', 'Provider/model capability probe has expired');
    }
    requireCapabilities(result, input.requirements);
    return cloneJson(result);
  }
}

export function resolveProviderEndpoint(presetValue: ProviderPreset, configuredEndpoint?: string): string {
  const candidate = configuredEndpoint?.trim() || presetValue.baseUrl;
  if (!candidate) {
    throw new GraphKernelError('MODEL_ENDPOINT_REQUIRED', `Provider ${presetValue.id} requires an explicit endpoint`);
  }
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new GraphKernelError('INVALID_MODEL_ENDPOINT', 'Model endpoint must be a valid URL');
  }
  const loopback = ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && loopback)) {
    throw new GraphKernelError('INSECURE_MODEL_ENDPOINT', 'Model endpoints require HTTPS except for explicit loopback development');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new GraphKernelError('INVALID_MODEL_ENDPOINT', 'Model endpoint cannot contain credentials, query parameters, or fragments');
  }
  return parsed.toString().replace(/\/$/, '');
}

function compatible(
  id: ModelProviderId,
  label: string,
  baseUrl: string | undefined,
  documentationUrl: string,
): ProviderPreset {
  return preset({
    id,
    label,
    protocol: 'openai-compatible',
    compatibility: 'requires_probe',
    baseUrl,
    apiPath: '/chat/completions',
    authentication: 'bearer',
    documentationUrl,
    defaultModels: [],
    capabilities: CONSERVATIVE_COMPATIBLE_CAPABILITIES,
    parameters: { temperature: 'temperature', maxOutputTokens: 'max_tokens' },
    notes: ['Compatibility is never assumed from this preset; the configured endpoint and model must pass a live capability probe.'],
  });
}

function preset(input: {
  id: ModelProviderId;
  label: string;
  protocol: ProviderPreset['protocol'];
  compatibility: ProviderPreset['compatibility'];
  baseUrl?: string;
  apiPath: string;
  authentication: ProviderPreset['authentication'];
  documentationUrl: string;
  defaultModels: string[];
  capabilities: ModelCapabilities;
  parameters: ProviderPreset['parameterNames'];
  notes: string[];
}): ProviderPreset {
  return {
    id: input.id,
    label: input.label,
    protocol: input.protocol,
    compatibility: input.compatibility,
    baseUrl: input.baseUrl,
    authentication: input.authentication,
    apiPath: input.apiPath,
    documentationUrl: input.documentationUrl,
    defaultModels: input.defaultModels,
    declaredCapabilities: cloneCapabilities(input.capabilities),
    parameterNames: { ...input.parameters },
    notes: [...input.notes],
  };
}

function clonePreset(value: ProviderPreset): ProviderPreset {
  return {
    ...value,
    defaultModels: [...value.defaultModels],
    declaredCapabilities: cloneCapabilities(value.declaredCapabilities),
    parameterNames: { ...value.parameterNames },
    notes: [...value.notes],
  };
}

function cloneRegistration(value: ModelRegistration): ModelRegistration {
  return {
    ...value,
    capabilities: cloneCapabilities(value.capabilities),
    pricing: { ...value.pricing },
  };
}

function cloneCapabilities(value: ModelCapabilities): ModelCapabilities {
  return {
    ...value,
    multimodality: [...value.multimodality],
    unsupportedParameters: [...value.unsupportedParameters],
  };
}

function modelKey(providerId: ModelProviderId, modelId: string): string {
  return `${providerId}:${modelId}`;
}

function probeKey(providerId: ModelProviderId, modelId: string, endpoint: string): string {
  return `${modelKey(providerId, modelId)}:${endpoint}`;
}

function normalizeEndpoint(endpoint: string): string {
  return endpoint.replace(/\/$/, '').toLowerCase();
}
