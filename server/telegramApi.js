import { getEnvConfig } from './env.js';

export async function callTelegram(method, params = {}) {
  const { BOT_TOKEN } = getEnvConfig();
  if (!BOT_TOKEN) {
    throw new Error('BOT_TOKEN не задан');
  }
  const url = `https://api.telegram.org/bot${BOT_TOKEN}/${method}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(15000),
  });
  const body = await res.json();
  if (!body?.ok) {
    const err = new Error(body?.description || `Telegram API error ${res.status}`);
    err.code = body?.error_code || res.status;
    throw err;
  }
  return body.result;
}
