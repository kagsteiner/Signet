let logLlm = process.env.LOG_LLM !== '0';

const providers = {
  deepseek:  { model: 'deepseek-flash',    premiumModel: 'deepseek-v4-pro',      envKey: 'DEEPSEEK_API_KEY',  baseURL: 'https://api.deepseek.com' },
  anthropic: { model: 'claude-sonnet-5-5',   premiumModel: 'claude-opus-5-5',     envKey: 'ANTHROPIC_API_KEY' },
  openai:    { model: 'gpt-6.1-terra',      premiumModel: 'gpt-6.2-sol',                   envKey: 'OPENAI_API_KEY' },
  openaiMini: { model: 'gpt-6.1-terra',      premiumModel: 'gpt-6.2-sol',       envKey: 'OPENAI_API_KEY', requestOptions: { reasoning_effort: 'none' } },
  mistral:   { model: 'mistral-large-latest',  premiumModel: 'mistral-large-latest', envKey: 'MISTRAL_API_KEY',   baseURL: 'https://api.mistral.ai/v1' },
};

const tierToProvider = {
  common: 'deepseek',
  bronze: 'deepseek',
  silver: 'deepseek',
  gold:   'anthropic',
  platinum: 'anthropic',
};

function getProviderForTier(tier) {
  return tierToProvider[tier] || tierToProvider.common;
}

function getApiKey(providerName) {
  const cfg = providers[providerName];
  return cfg ? (process.env[cfg.envKey] || '') : '';
}

async function chat(systemPrompt, userMessage, tier, user) {
  const providerName = getProviderForTier(tier);
  const config = providers[providerName];
  const apiKey = getApiKey(providerName);
  if (!apiKey) throw new Error(`${config.envKey} is not set (needed for tier "${tier}")`);
  if (logLlm) console.log(`[LLM] user=${user || '?'} tier=${tier} provider=${providerName} model=${config.model}`);
  if (providerName === 'anthropic') return anthropicChat(config, apiKey, systemPrompt, userMessage);
  const chatConfig = providerName === 'deepseek' ? { ...config, thinking: 'disabled' } : config;
  return openaiChat(chatConfig, apiKey, systemPrompt, userMessage);
}

async function openaiChat(config, apiKey, systemPrompt, userMessage) {
  const OpenAI = require('openai');
  const client = new OpenAI({
    apiKey,
    ...(config.baseURL && { baseURL: config.baseURL }),
    ...config.clientOptions,
  });
  const request = {
    model: config.model,
    ...config.requestOptions,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userMessage },
    ],
  };
  if (config.thinking) request.thinking = { type: config.thinking };
  if (config.thinking === 'enabled') request.reasoning_effort = 'high';
  const res = await client.chat.completions.create(request);
  if (!config.onUsage) return res.choices[0].message.content.trim();
  config.onUsage(res.model, res.usage?.prompt_tokens, res.usage?.completion_tokens);
  return res.choices[0]?.message?.content?.trim() || '';
}

async function anthropicChat(config, apiKey, systemPrompt, userMessage) {
  const Anthropic = require('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey, ...config.clientOptions });
  // Claude 5.5 counts thinking against the same budget as the visible reply.
  const opus = config.model === 'claude-opus-5-5';
  const sonnet = config.model === 'claude-sonnet-5-5';
  const res = await client.messages.create({
    model: config.model,
    max_tokens: opus ? 8192 : sonnet ? 4096 : 1024,
    ...(sonnet && { output_config: { effort: 'low' } }),
    ...config.requestOptions,
    system: systemPrompt,
    messages: [{ role: 'user', content: userMessage }],
  });
  const text = res.content.filter((block) => block.type === 'text').map((block) => block.text).join('\n').trim();
  if (!config.onUsage) {
    if (!text) throw new Error('Claude returned no visible text');
    return text;
  }
  const usage = res.usage;
  const inputTokens = typeof usage?.input_tokens === 'number'
    ? usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0)
    : undefined;
  config.onUsage(res.model, inputTokens, usage?.output_tokens);
  return text;
}

async function chatPremium(systemPrompt, userMessage, tier, user) {
  const providerName = getProviderForTier(tier);
  const config = providers[providerName];
  const apiKey = getApiKey(providerName);
  if (!apiKey) throw new Error(`${config.envKey} is not set (needed for tier "${tier}")`);
  const premiumConfig = providerName === 'deepseek'
    ? { ...config, model: config.premiumModel, thinking: 'enabled' }
    : { ...config, model: config.premiumModel || config.model };
  if (logLlm) {
    const thinkingNote = premiumConfig.thinking === 'enabled' ? ' thinking=enabled' : '';
    console.log(`[LLM-PREMIUM] user=${user || '?'} tier=${tier} provider=${providerName} model=${premiumConfig.model}${thinkingNote}`);
  }
  if (providerName === 'anthropic') return anthropicChat(premiumConfig, apiKey, systemPrompt, userMessage);
  return openaiChat(premiumConfig, apiKey, systemPrompt, userMessage);
}

async function chatWithProvider(systemPrompt, userMessage, providerName, user) {
  const config = providers[providerName];
  if (!config) throw new Error(`Unknown provider "${providerName}". Valid: ${Object.keys(providers).join(', ')}`);
  const apiKey = getApiKey(providerName);
  if (!apiKey) throw new Error(`${config.envKey} is not set`);
  if (logLlm) console.log(`[LLM] user=${user || '?'} tier=- provider=${providerName} model=${config.model}`);
  if (providerName === 'anthropic') return anthropicChat(config, apiKey, systemPrompt, userMessage);
  const chatConfig = providerName === 'deepseek' ? { ...config, thinking: 'disabled' } : config;
  return openaiChat(chatConfig, apiKey, systemPrompt, userMessage);
}

function getLectorModel(tier, env = process.env) {
  const providerName = env.SIGNET_LECTOR_PROVIDER || env.AI_PROVIDER || getProviderForTier(tier);
  const provider = providers[providerName];
  const apiKey = Object.hasOwn(providers, providerName) && env[provider.envKey];
  if (!apiKey) return null;

  const usePremium = providerName === 'anthropic' || providerName === 'openai';
  const model = env.SIGNET_LECTOR_MODEL || (usePremium ? provider.premiumModel : provider.model);
  const maxTokens = providerName === 'anthropic' && model === provider.premiumModel ? 8192 : 4096;
  return {
    model,
    async complete(systemPrompt, userMessage, onUsage) {
      const config = {
        ...provider,
        model,
        onUsage,
        clientOptions: { maxRetries: 0, timeout: 90_000 },
        requestOptions: {
          ...(providerName === 'openaiMini' && model === provider.model && provider.requestOptions),
          [providerName.startsWith('openai') ? 'max_completion_tokens' : 'max_tokens']: maxTokens,
          ...(providerName === 'deepseek' && { thinking: { type: 'disabled' } }),
        },
      };
      const complete = providerName === 'anthropic' ? anthropicChat : openaiChat;
      return complete(config, apiKey, systemPrompt, userMessage);
    },
  };
}

const configured = Boolean(getApiKey('deepseek')) || Boolean(getApiKey('anthropic')) || Boolean(getApiKey('openai'));

function setLogLlm(enabled) { logLlm = enabled; }

module.exports = { chat, chatPremium, chatWithProvider, configured, providers, tierToProvider, getProviderForTier, getLectorModel, setLogLlm };
