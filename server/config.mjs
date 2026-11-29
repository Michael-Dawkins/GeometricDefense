// Configuration: environment variables -> a plain, validated config object.
import path from 'node:path';

/**
 * @typedef {object} Config
 * @property {number} port
 * @property {string} staticDir
 * @property {string} dataDir
 * @property {string} openaiApiKey        empty string = LLM disabled (canned lines only)
 * @property {string} openaiModel
 * @property {string} openaiBaseUrl
 * @property {number} llmDailyBudgetUsd
 * @property {number} llmPriceInPerMtok   USD per million input tokens
 * @property {number} llmPriceOutPerMtok  USD per million output tokens
 * @property {number} llmTimeoutMs
 * @property {number} llmMaxTokens
 * @property {number} llmMaxConcurrent
 * @property {number} tauntCacheSize
 * @property {number} tauntRateMax
 * @property {number} tauntRateWindowMs
 * @property {number} tauntBodyLimit
 * @property {number} saveRateMax
 * @property {number} saveRateWindowMs
 * @property {number} saveBodyLimit
 * @property {number} maxSaves
 */

/** @type {Config} */
export const DEFAULTS = Object.freeze({
  port: 8080,
  staticDir: './dist',
  dataDir: './data',
  openaiApiKey: '',
  openaiModel: 'gpt-6.1-terra',
  openaiBaseUrl: 'https://api.openai.com/v1',
  llmDailyBudgetUsd: 0.5,
  llmPriceInPerMtok: 0.6,
  llmPriceOutPerMtok: 2.4,
  llmTimeoutMs: 9000,
  llmMaxTokens: 400,
  llmMaxConcurrent: 2,
  tauntCacheSize: 200,
  tauntRateMax: 12,
  tauntRateWindowMs: 10 * 60 * 1000,
  tauntBodyLimit: 4 * 1024,
  saveRateMax: 60,
  saveRateWindowMs: 10 * 60 * 1000,
  saveBodyLimit: 64 * 1024,
  maxSaves: 2000,
});

/**
 * Merge partial options over the defaults and normalise paths / URLs.
 * @param {Partial<Config>} [partial]
 * @returns {Config}
 */
export function resolveConfig(partial = {}) {
  const cfg = { ...DEFAULTS };
  for (const [k, v] of Object.entries(partial)) {
    if (v !== undefined && k in DEFAULTS) cfg[k] = v;
  }
  cfg.staticDir = path.resolve(cfg.staticDir);
  cfg.dataDir = path.resolve(cfg.dataDir);
  cfg.openaiBaseUrl = String(cfg.openaiBaseUrl).replace(/\/+$/, '');
  cfg.openaiApiKey = String(cfg.openaiApiKey || '').trim();
  return cfg;
}

function num(env, name, fallback, { min = 0, integer = false } = {}) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || (integer && !Number.isInteger(n))) {
    throw new Error(`Invalid value for environment variable ${name}`);
  }
  return n;
}

/**
 * Read the documented environment variables.
 * @param {Record<string, string | undefined>} env
 * @returns {Config}
 */
export function loadConfig(env = process.env) {
  return resolveConfig({
    port: num(env, 'PORT', DEFAULTS.port, { integer: true }),
    staticDir: env.STATIC_DIR || DEFAULTS.staticDir,
    dataDir: env.DATA_DIR || DEFAULTS.dataDir,
    openaiApiKey: env.OPENAI_API_KEY || '',
    openaiModel: env.OPENAI_MODEL || DEFAULTS.openaiModel,
    openaiBaseUrl: env.OPENAI_BASE_URL || DEFAULTS.openaiBaseUrl,
    llmDailyBudgetUsd: num(env, 'LLM_DAILY_BUDGET_USD', DEFAULTS.llmDailyBudgetUsd),
    llmPriceInPerMtok: num(env, 'LLM_PRICE_IN_PER_MTOK', DEFAULTS.llmPriceInPerMtok),
    llmPriceOutPerMtok: num(env, 'LLM_PRICE_OUT_PER_MTOK', DEFAULTS.llmPriceOutPerMtok),
  });
}
