'use strict';

const express = require('express');
const config = require('./config');
const { verifySignature, enrichCard } = require('./trello');
const { buildPayload, send } = require('./discord');
const { isRelevantUpdate, describe } = require('./events');

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const threshold = LEVELS[config.logLevel] ?? LEVELS.info;
const log = (level, message, meta) => {
  if (LEVELS[level] < threshold) return;
  const suffix = meta == null ? '' : ` ${meta instanceof Error ? meta.message : JSON.stringify(meta)}`;
  console.log(`[${new Date().toISOString()}] ${level.toUpperCase()} ${message}${suffix}`);
};

// Trello guarantees at-least-once delivery; remember processed action ids for 1 hour.
const seen = new Map();
setInterval(() => {
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const [id, timestamp] of seen) if (timestamp < cutoff) seen.delete(id);
}, 10 * 60 * 1000).unref();

async function handleAction(data) {
  const action = data.action;
  if (!action) return;

  if (!config.events.includes('all') && !config.events.includes(action.type)) {
    log('debug', `Ignored event type ${action.type}`);
    return;
  }
  // updateCard fires for many reasons (name, due, list, ...). Only description changes
  // and archivals are wanted unless the bridge is explicitly set to forward all events.
  if (
    !config.events.includes('all') &&
    action.type === 'updateCard' &&
    !isRelevantUpdate(action)
  ) {
    log('debug', 'Ignored updateCard without a description change or archival');
    return;
  }
  if (config.trello.boardId && data.model?.id && data.model.id !== config.trello.boardId) {
    log('debug', `Ignored event from board ${data.model.id}`);
    return;
  }
  if (seen.has(action.id)) {
    log('debug', `Ignored duplicate action ${action.id}`);
    return;
  }
  seen.set(action.id, Date.now());

  const snapshot = action.data?.card || {};
  let card = snapshot;
  let members = [];
  let checklists = [];

  if (config.enrichCard && snapshot.id) {
    try {
      ({ card, members, checklists } = await enrichCard(snapshot.id));
    } catch (error) {
      log('warn', `Card enrichment failed for ${snapshot.id}; using action snapshot`, error);
    }
  }

  const payload = buildPayload({ action, card, members, checklists, model: data.model });
  await send(payload, {
    rawJson: config.attachRawJson ? JSON.stringify(data, null, 2) : null,
    label: action.id || snapshot.shortLink || 'card',
  });

  log('info', `Forwarded ${describe(action)}: "${card.name || snapshot.name}" (${card.shortLink || ''})`);
}

const app = express();
app.disable('x-powered-by');

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    configured: config.configured,
    missing: config.missing,
    uptimeSeconds: Math.floor(process.uptime()),
    events: config.events,
    boardId: config.trello.boardId || null,
  });
});

// Trello sends a HEAD (sometimes GET) to confirm the callback during webhook creation.
app.head('/trello/webhook', (_req, res) => res.status(200).end());
app.get('/trello/webhook', (_req, res) => res.status(200).send('ok'));

app.post(
  '/trello/webhook',
  express.raw({ type: () => true, limit: '2mb' }),
  async (req, res) => {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));

    if (!verifySignature(raw, req.get('X-Trello-Webhook'))) {
      log('warn', 'Rejected request: invalid X-Trello-Webhook signature');
      return res.status(401).send('invalid signature');
    }

    let data;
    try {
      data = JSON.parse(raw.toString('utf8'));
    } catch {
      return res.status(400).send('invalid JSON');
    }

    // Acknowledge immediately; Trello expects a fast response.
    res.status(200).send('ok');

    try {
      await handleAction(data);
    } catch (error) {
      log('error', 'Failed to forward webhook', error);
    }
  }
);

app.listen(config.port, '127.0.0.1', () => {
  log('info', `Trello -> Discord bridge listening on 127.0.0.1:${config.port}`);
  if (!config.configured) log('warn', `Missing config: ${config.missing.join(', ')}`);
});
