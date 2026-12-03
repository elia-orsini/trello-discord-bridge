'use strict';

const config = require('./config');
const {
  isDescriptionUpdate: isDescriptionUpdateAction,
  isArchive: isArchiveAction,
} = require('./events');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const truncate = (value, max) => {
  const text = String(value ?? '');
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
};

const escapeField = (value) => truncate(value, 1024);

function buildPayload({ action, card, members = [], checklists = [], model }) {
  const safeCard = card || action.data?.card || {};
  const creator = action.memberCreator || {};
  const listName = action.data?.list?.name || action.data?.listAfter?.name || 'Unknown list';
  const boardName = model?.name || config.trello.boardName;

  const isUpdate = action.type === 'updateCard';
  const isDescriptionUpdate = isDescriptionUpdateAction(action);
  const isArchive = isArchiveAction(action);
  const cardName = truncate(safeCard.name || 'Untitled', 220);

  const kind = isArchive
    ? 'archive'
    : isDescriptionUpdate
      ? 'description'
      : isUpdate
        ? 'update'
        : 'create';
  const titles = {
    archive: `🗃️ Card archived: ${cardName}`,
    description: `✏️ Description updated: ${cardName}`,
    update: `🔄 Card updated: ${cardName}`,
    create: `🆕 New card: ${cardName}`,
  };
  const colors = { archive: 0x607d8b, description: 0xf5a623, update: 0x95a5a6, create: 0x0079bf };

  const embed = {
    title: titles[kind],
    url: safeCard.shortUrl || `https://trello.com/c/${safeCard.shortLink}`,
    description:
      kind === 'archive'
        ? '_This card was archived._'
        : safeCard.desc
          ? truncate(safeCard.desc, 4096)
          : kind === 'description'
            ? '_Description cleared._'
            : '_No description provided._',
    color: colors[kind],
    timestamp: action.date || new Date().toISOString(),
    fields: [],
    footer: { text: `${boardName} · Trello` },
    author: {
      name: creator.fullName || creator.username || 'Trello',
      ...(creator.avatarHash
        ? { icon_url: `https://trello-members.s3.amazonaws.com/${creator.id}/${creator.avatarHash}/170.png` }
        : {}),
    },
  };

  const addField = (name, value) => {
    const text = value == null ? '' : String(value).trim();
    if (text && embed.fields.length < 25) {
      embed.fields.push({ name: truncate(name, 256), value: escapeField(text), inline: false });
    }
  };

  addField('List', listName);
  if (kind === 'archive' && safeCard.desc) {
    addField('Description', safeCard.desc);
  }
  if (kind === 'description') {
    addField('Previous description', action.data.old.desc || '_(empty)_');
  }
  addField('Card ID', `#${safeCard.idShort || safeCard.idShortId || '—'}`);

  if (safeCard.labels?.length) {
    addField(
      'Labels',
      safeCard.labels.map((label) => `${label.color || '•'} ${label.name || '(unnamed)'}`).join('\n')
    );
  }

  if (members.length) {
    addField('Members', members.map((member) => member.fullName || member.username).join(', '));
  }

  if (safeCard.due) {
    const due = new Date(safeCard.due).toUTCString();
    addField('Due date', `${due}${safeCard.dueComplete ? ' ✅' : ''}`);
  }

  if (checklists.length) {
    const total = checklists.reduce((sum, list) => sum + (list.checkItems?.length || 0), 0);
    const done = checklists.reduce(
      (sum, list) => sum + (list.checkItems || []).filter((item) => item.state === 'complete').length,
      0
    );
    addField('Checklists', `${done}/${total} items complete across ${checklists.length} checklist(s)`);
  }

  if (creator.username) {
    const actorLabel = {
      archive: 'Archived by',
      description: 'Updated by',
      update: 'Updated by',
      create: 'Created by',
    }[kind];
    addField(actorLabel, `${creator.fullName || creator.username} (@${creator.username})`);
  }

  const payload = {
    embeds: [embed],
    username: config.discord.username,
    allowed_mentions: { parse: config.discord.mention ? ['users', 'roles', 'everyone'] : [] },
  };
  if (config.discord.avatarUrl) payload.avatar_url = config.discord.avatarUrl;
  if (config.discord.mention) payload.content = config.discord.mention;

  return payload;
}

/** POST to the Discord webhook, respecting 429 retry_after and 5xx backoff. */
async function send(payload, { rawJson = null, label = 'event' } = {}) {
  if (!config.discord.webhookUrl) throw new Error('DISCORD_WEBHOOK_URL is not configured');

  for (let attempt = 1; attempt <= 5; attempt += 1) {
    let response;
    try {
      if (rawJson) {
        const form = new FormData();
        form.append('payload_json', JSON.stringify(payload));
        form.append(
          'files[0]',
          new Blob([rawJson], { type: 'application/json' }),
          `trello-${String(label).replace(/[^a-zA-Z0-9_-]/g, '_')}.json`
        );
        response = await fetch(config.discord.webhookUrl, {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(20000),
        });
      } else {
        response = await fetch(config.discord.webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(20000),
        });
      }
    } catch (error) {
      if (attempt === 5) throw error;
      await sleep(1000 * attempt);
      continue;
    }

    if (response.ok || response.status === 204) return;

    if (response.status === 429) {
      const data = await response.json().catch(() => ({}));
      const retryAfter = Number(data.retry_after) || 1;
      const wait = retryAfter < 10 ? retryAfter * 1000 : retryAfter; // s or ms
      await sleep(Math.min(wait, 30000) + 250);
      continue;
    }

    if (response.status >= 500) {
      if (attempt === 5) throw new Error(`Discord webhook ${response.status}`);
      await sleep(1000 * attempt);
      continue;
    }

    throw new Error(`Discord webhook ${response.status}: ${truncate(await response.text(), 300)}`);
  }

  throw new Error('Discord webhook failed after 5 attempts');
}

module.exports = { buildPayload, send };
