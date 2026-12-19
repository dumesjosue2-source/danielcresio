/* Vercel Serverless Function para votación de Mejor Administrador
 * Soporta automáticamente:
 *  1) Upstash Redis / Vercel KV (variables KV_REST_API_URL / KV_REST_API_TOKEN
 *     o UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN)
 *  2) Google Apps Script Web App (variable APPS_SCRIPT_URL)
 * Sin dependencias externas (usa fetch nativo de Node 18+).
 */

function getRedisConfig() {
  let url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
  let token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';

  // Soporta prefijos personalizados creados desde Vercel Marketplace / Storage
  if (!url || !token) {
    const keys = Object.keys(process.env);
    const urlKey = keys.find((k) => /(^|_)(KV|REDIS)_REST(_API)?_URL$/i.test(k) && process.env[k]);
    if (urlKey) {
      url = process.env[urlKey];
      const prefix = urlKey.replace(/(KV|REDIS)_REST(_API)?_URL$/i, '');
      const tokenKey = keys.find(
        (k) => k.startsWith(prefix) && /(KV|REDIS)_REST(_API)?_TOKEN$/i.test(k) && process.env[k]
      ) || keys.find((k) => /(^|_)(KV|REDIS)_REST(_API)?_TOKEN$/i.test(k) && process.env[k]);
      if (tokenKey) token = process.env[tokenKey];
    }
  }

  url = String(url || '').replace(/\/+$/, '');
  token = String(token || '').trim();
  return url && token ? { url, token } : null;
}

function getSheetsUrl() {
  return (process.env.APPS_SCRIPT_URL || '').trim();
}

async function redisPipeline(cfg, commands) {
  const resp = await fetch(`${cfg.url}/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(commands)
  });
  if (!resp.ok) {
    throw new Error(`Redis HTTP ${resp.status}`);
  }
  const data = await resp.json();
  if (!Array.isArray(data)) {
    throw new Error('Respuesta inesperada de Redis');
  }
  for (const item of data) {
    if (item && item.error) throw new Error(item.error);
  }
  return data.map((item) => item.result);
}

function hgetallToObject(arr) {
  const counts = {};
  if (Array.isArray(arr)) {
    for (let i = 0; i < arr.length; i += 2) {
      const code = String(arr[i] || '').toUpperCase();
      const val = Math.max(0, Number(arr[i + 1]) || 0);
      if (code) counts[code] = val;
    }
  } else if (arr && typeof arr === 'object') {
    for (const [k, v] of Object.entries(arr)) {
      counts[String(k).toUpperCase()] = Math.max(0, Number(v) || 0);
    }
  }
  return counts;
}

function sanitizeRound(raw) {
  return String(raw || '2026').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || '2026';
}

function parseBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'object') return req.body;
  try {
    return JSON.parse(req.body);
  } catch {
    return {};
  }
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const redis = getRedisConfig();
  const sheetsUrl = getSheetsUrl();

  if (!redis && !sheetsUrl) {
    const hasRedisTcpUrl = Boolean(process.env.REDIS_URL || process.env.KV_URL);
    return res.status(200).json({
      ok: true,
      backend: 'unconfigured',
      total: 0,
      counts: {},
      envStatus: {
        hasRedisRest: false,
        hasSheetsUrl: false,
        hasRedisTcpUrl
      },
      message: hasRedisTcpUrl
        ? 'Se detectó REDIS_URL pero falta UPSTASH_REDIS_REST_URL y UPSTASH_REDIS_REST_TOKEN (crea Upstash Redis en Vercel → Storage).'
        : 'Falta conectar Upstash Redis (en Vercel → Storage → Create Database → Upstash Redis → Connect → Redeploy) o APPS_SCRIPT_URL.'
    });
  }

  try {
    if (req.method === 'GET') {
      const round = sanitizeRound(req.query && req.query.round);

      if (redis) {
        const [rawCounts, rawReasons] = await redisPipeline(redis, [
          ['HGETALL', `admin_counts:${round}`],
          ['LRANGE', `admin_reasons:${round}`, 0, 99]
        ]);
        const counts = hgetallToObject(rawCounts);
        const total = Object.values(counts).reduce((s, n) => s + n, 0);
        const reasons = Array.isArray(rawReasons)
          ? rawReasons.map((r) => { try { return JSON.parse(r); } catch { return null; } }).filter(Boolean)
          : [];
        return res.status(200).json({ ok: true, backend: 'redis', round, total, counts, reasons });
      }

      const sep = sheetsUrl.includes('?') ? '&' : '?';
      const resp = await fetch(`${sheetsUrl}${sep}action=results&round=${encodeURIComponent(round)}`);
      if (!resp.ok) throw new Error(`Sheets HTTP ${resp.status}`);
      const data = await resp.json();
      const counts = data && data.counts ? data.counts : {};
      const total = Object.values(counts).reduce((s, n) => s + (Number(n) || 0), 0);
      return res.status(200).json({ ok: true, backend: 'sheets', round, total, counts });
    }

    if (req.method === 'POST') {
      const body = parseBody(req);
      const round = sanitizeRound(body.round);

      // Reset action (optional host cleanup before starting real event)
      if (body.action === 'reset') {
        const requiredKey = (process.env.ADMIN_RESET_KEY || '').trim();
        if (requiredKey && String(body.key || '') !== requiredKey) {
          return res.status(403).json({ ok: false, message: 'Clave incorrecta para reiniciar' });
        }
        if (redis) {
          await redisPipeline(redis, [
            ['DEL', `admin_counts:${round}`],
            ['DEL', `admin_voters:${round}`],
            ['DEL', `admin_reasons:${round}`]
          ]);
          return res.status(200).json({ ok: true, backend: 'redis', reset: true });
        }
        return res.status(200).json({ ok: false, message: 'Para reiniciar en Google Sheets, borra las filas de la pestaña Votos.' });
      }

      const code = String(body.code || '').trim().toUpperCase().slice(0, 24);
      const name = String(body.name || '').trim().toUpperCase().slice(0, 80);
      const reason = String(body.reason || '').trim().slice(0, 240);
      const deviceId = String(body.deviceId || '').trim().slice(0, 80);

      if (!code || !name) {
        return res.status(400).json({ ok: false, message: 'Candidato inválido.' });
      }

      if (redis) {
        if (deviceId) {
          const [added] = await redisPipeline(redis, [
            ['SADD', `admin_voters:${round}`, deviceId]
          ]);
          if (Number(added) === 0) {
            return res.status(200).json({
              ok: false,
              backend: 'redis',
              error: 'duplicate',
              message: 'Ya registraste tu voto desde este dispositivo.'
            });
          }
        }

        const cmds = [['HINCRBY', `admin_counts:${round}`, code, 1]];
        if (reason) {
          cmds.push(['LPUSH', `admin_reasons:${round}`, JSON.stringify({ code, name, reason, ts: new Date().toISOString() })]);
          cmds.push(['LTRIM', `admin_reasons:${round}`, 0, 199]);
        }
        await redisPipeline(redis, cmds);
        return res.status(200).json({ ok: true, backend: 'redis', saved: true });
      }

      const resp = await fetch(sheetsUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ code, name, reason, deviceId, round, ts: new Date().toISOString() })
      });
      if (!resp.ok) throw new Error(`Sheets HTTP ${resp.status}`);
      const data = await resp.json().catch(() => ({ ok: true }));
      return res.status(200).json(Object.assign({ backend: 'sheets' }, data));
    }

    return res.status(405).json({ ok: false, message: 'Método no permitido' });
  } catch (err) {
    return res.status(500).json({ ok: false, message: String(err && err.message ? err.message : err) });
  }
};
