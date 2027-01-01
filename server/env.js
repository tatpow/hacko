import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

function loadDotEnv() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
    if (!Object.prototype.hasOwnProperty.call(process.env, key)) {
      process.env[key] = val;
    }
  }
}

loadDotEnv();

export function getEnvConfig() {
  return {
    BOT_TOKEN: (process.env.BOT_TOKEN || '').trim(),
    ADMIN_TELEGRAM_ID: (process.env.ADMIN_TELEGRAM_ID || '').trim(),
    OPENROUTER_API_KEY: (process.env.OPENROUTER_API_KEY || '').trim(),
    GROQ_API_KEY: (process.env.GROQ_API_KEY || '').trim(),
    GEMINI_API_KEY: (process.env.GEMINI_API_KEY || '').trim(),
    CEREBRAS_API_KEY: (process.env.CEREBRAS_API_KEY || '').trim(),
    FIRECRAWL_API_KEY: (process.env.FIRECRAWL_API_KEY || '').trim(),
    TAVILY_API_KEY: (process.env.TAVILY_API_KEY || '').trim(),
    MINI_APP_URL: (process.env.MINI_APP_URL || '').trim(),
    PORT: Number(process.env.PORT || 3000),
    DATA_DIR: path.resolve(process.env.DATA_DIR || path.join(ROOT_DIR, 'data')),
    DIST_DIR: path.resolve(process.env.DIST_DIR || path.join(ROOT_DIR, 'dist')),
  };
}

export function isOwnerUser(userId, cfg = getEnvConfig()) {
  if (!cfg.ADMIN_TELEGRAM_ID) return false;
  return String(userId) === String(cfg.ADMIN_TELEGRAM_ID).trim();
}
