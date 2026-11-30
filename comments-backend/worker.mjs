import moderationPage from './moderation-page.mjs';

const site = 'https://rakka-r1a.github.io';
const homepage = site + '/XATUer_select_food/';
const encoder = new TextEncoder();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function reply(status, body, origin = '') {
  const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' };
  if (origin === site) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type';
  }
  if (body !== null) headers['Content-Type'] = 'application/json; charset=utf-8';
  return new Response(body === null ? null : JSON.stringify(body), { status, headers });
}

async function readSubmission(request) {
  const type = request.headers.get('content-type')?.split(';')[0].trim();
  if (!['application/json', 'application/x-www-form-urlencoded'].includes(type)) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let raw = '';
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > 6000) {
        await reader.cancel();
        return null;
      }
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();
    return type === 'application/json' ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw));
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

async function signature(secret, value) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name:'HMAC', hash:'SHA-256' }, false, ['sign']);
  return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(value))),
    byte => byte.toString(16).padStart(2, '0')).join('');
}

async function isModerator(request, env) {
  const token = request.headers.get('authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!token || !env.MODERATION_KEY) return false;
  const actual = await signature(env.MODERATION_KEY, token);
  const expected = await signature(env.MODERATION_KEY, env.MODERATION_KEY);
  let differences = 0;
  for (let i = 0; i < expected.length; i++) differences |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return differences === 0;
}

// 仅公开审核通过的纯文本。查询参数只参与绑定参数，不拼接 SQL。
async function listComments(env, stall, origin) {
  if (!/^stall-\d{3}$/.test(stall ?? '')) return reply(400, { error:'invalid_stall' }, origin);
  const result = await env.DB.prepare(
    "SELECT id, body, created_at AS createdAt FROM comments WHERE stall = ? AND status = 'published' ORDER BY created_at DESC, id DESC LIMIT 30"
  ).bind(stall).all();
  return reply(200, { comments:result.results }, origin);
}

async function sendComment(request, env, origin) {
  if (origin !== site) return reply(403, { error:'origin' });
  if (!env.RATE_KEY || !env.MODERATION_KEY) return reply(503, { error:'unavailable' }, origin);
  const input = await readSubmission(request);
  const body = typeof input?.body === 'string' ? input.body.trim() : '';
  if (!input || input.website || !/^stall-\d{3}$/.test(input.stall ?? '') ||
      typeof input.request_id !== 'string' || !uuid.test(input.request_id) ||
      !body || body.length > 300 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(body)) {
    return reply(400, { error:'invalid_comment' }, origin);
  }
  const now = Date.now();
  const id = input.request_id.toLowerCase();
  const network = request.headers.get('cf-connecting-ip') || 'unknown';
  const peer = await signature(env.RATE_KEY, Math.floor(now / 86400000) + ':' + network);
  // 去重与限频由数据库的同一条写入语句完成，重复提交不会生成新留言。
  const result = await env.DB.prepare(`
    INSERT INTO comments (id, stall, body, created_at, peer)
    SELECT ?, ?, ?, ?, ? WHERE
      (SELECT count(*) FROM comments WHERE peer = ? AND created_at > ?) < 4 AND
      (SELECT count(*) FROM comments WHERE created_at > ?) < 150
    ON CONFLICT (id) DO NOTHING
  `).bind(id, input.stall, body, now, peer, peer, now - 600000, now - 86400000).run();
  if (!result.meta.changes) {
    const previous = await env.DB.prepare('SELECT stall, body FROM comments WHERE id = ?').bind(id).first();
    if (!previous) return reply(429, { error:'rate_limit' }, origin);
    if (previous.stall !== input.stall || previous.body !== body) return reply(409, { error:'request_conflict' }, origin);
  }
  if (request.headers.get('content-type').startsWith('application/x-www-form-urlencoded')) {
    return new Response('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>留言已提交</title><h1>留言已提交</h1><p>审核后公开。</p><a href="' + homepage + '">返回选餐站</a></html>', {
      status:202, headers:{ 'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'no-store' }
    });
  }
  return reply(202, { status:'pending' }, origin);
}

async function moderate(request, env, url) {
  if (!await isModerator(request, env)) return reply(401, { error:'unauthorized' });
  if (request.method === 'GET') {
    const status = url.searchParams.get('status') === 'published' ? 'published' : 'pending';
    const result = await env.DB.prepare(
      'SELECT id, stall, body, created_at AS createdAt FROM comments WHERE status = ? ORDER BY created_at DESC LIMIT 50'
    ).bind(status).all();
    return reply(200, { comments:result.results });
  }
  if (request.method !== 'POST' || request.headers.get('origin') !== url.origin) return reply(403, { error:'origin' });
  const data = await readSubmission(request);
  if (!uuid.test(data?.id ?? '') || !['published', 'hidden'].includes(data?.status)) return reply(400, { error:'invalid_action' });
  const result = await env.DB.prepare(
    "UPDATE comments SET status = ? WHERE id = ? AND status IN ('pending', 'published')"
  ).bind(data.status, data.id).run();
  return result.meta.changes ? reply(200, { ok:true }) : reply(404, { error:'missing' });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('origin') || '';
    try {
      if (url.pathname === '/moderate' && request.method === 'GET') return moderationPage();
      if (url.pathname === '/api/moderation') return await moderate(request, env, url);
      if (url.pathname !== '/api/comments') return reply(404, { error:'missing' });
      if (origin && origin !== site) return reply(403, { error:'origin' });
      if (request.method === 'OPTIONS') return origin === site ? reply(204, null, origin) : reply(403, null);
      if (request.method === 'GET') return await listComments(env, url.searchParams.get('stall'), origin);
      if (request.method === 'POST') return await sendComment(request, env, origin);
      return reply(405, { error:'method' }, origin);
    } catch {
      return reply(503, { error:'unavailable' }, origin);
    }
  }
};
