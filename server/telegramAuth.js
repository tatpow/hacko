import crypto from 'node:crypto';
import { getEnvConfig, isOwnerUser } from './env.js';

/**
 * Official Telegram Mini App `initData` HMAC-SHA256 verification.
 * Returns `{ ok: true, user }` or `{ ok: false, status, error }`.
 */
export function verifyTelegramInitData(rawInitData) {
  const cfg = getEnvConfig();
  if (!cfg.BOT_TOKEN) {
    return { ok: false, status: 503, error: 'BOT_TOKEN не настроен на сервере' };
  }
  if (!rawInitData || typeof rawInitData !== 'string') {
    return { ok: false, status: 401, error: 'Отсутствует Telegram initData' };
  }

  const params = new URLSearchParams(rawInitData);
  const hash = params.get('hash');
  if (!hash) {
    return { ok: false, status: 401, error: 'Некорректный initData' };
  }
  params.delete('hash');

  const pairs = [];
  for (const [k, v] of params.entries()) {
    pairs.push(`${k}=${v}`);
  }
  pairs.sort();
  const dataCheckString = pairs.join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(cfg.BOT_TOKEN).digest();
  const expectedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, status: 401, error: 'Подпись initData не прошла проверку' };
  }

  const authDate = Number(params.get('auth_date') || 0);
  if (authDate > 0 && Math.floor(Date.now() / 1000) - authDate > 86400 * 2) {
    return { ok: false, status: 401, error: 'Сессия Telegram устарела, переоткройте Mini App' };
  }

  let user = null;
  try {
    user = JSON.parse(params.get('user') || 'null');
  } catch {
    return { ok: false, status: 401, error: 'Не удалось прочитать user из initData' };
  }

  if (!user || !user.id) {
    return { ok: false, status: 401, error: 'Пользователь не определён' };
  }

  if (!isOwnerUser(user.id, cfg)) {
    return { ok: false, status: 403, error: 'Доступ ограничен' };
  }

  return { ok: true, user };
}
