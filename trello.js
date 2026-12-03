'use strict';

const crypto = require('crypto');
const config = require('./config');

const API = 'https://api.trello.com/1';

const auth = () =>
  `key=${encodeURIComponent(config.trello.apiKey)}&token=${encodeURIComponent(config.trello.token)}`;

const request = async (path, options = {}) => {
  const url = `${API}${path}${path.includes('?') ? '&' : '?'}${auth()}`;
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(15000) });
  if (!response.ok) {
    throw new Error(`Trello API ${response.status} ${response.statusText} on ${path}`);
  }
  return response.json();
};

/** Validate Trello's X-Trello-Webhook: base64(HMAC-SHA1(rawBody + callbackURL, appSecret)). */
function verifySignature(rawBody, header) {
  const { appSecret, callbackUrl } = config.trello;
  if (!appSecret || !callbackUrl || !header) return false;
  const content = Buffer.concat([rawBody, Buffer.from(callbackUrl, 'utf8')]);
  const expected = Buffer.from(
    crypto.createHmac('sha1', appSecret).update(content).digest('base64')
  );
  const received = Buffer.from(header);
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
}

/** Pull the complete card plus the bits the action snapshot omits. */
async function enrichCard(cardId) {
  const base = `/cards/${cardId}`;
  const [card, members, checklists] = await Promise.all([
    request(`${base}`),
    request(`${base}/members?fields=fullName,username,avatarHash`).catch(() => []),
    request(`${base}/checklists?fields=name,checkItems`).catch(() => []),
  ]);
  return { card, members, checklists };
}

async function createWebhook(callbackURL) {
  const body = new URLSearchParams({
    callbackURL,
    idModel: config.trello.boardId,
    description: 'Trello -> Discord bridge (card creation)',
    active: 'true',
  });
  return request(`/webhooks?${body.toString()}`, { method: 'POST' });
}

async function listWebhooks() {
  return request(`/tokens/${encodeURIComponent(config.trello.token)}/webhooks`);
}

async function deleteWebhook(id) {
  const response = await fetch(`${API}/webhooks/${id}?${auth()}`, {
    method: 'DELETE',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    throw new Error(`Could not delete webhook ${id}: ${response.status}`);
  }
  return response.json();
}

module.exports = {
  verifySignature,
  enrichCard,
  createWebhook,
  listWebhooks,
  deleteWebhook,
};
