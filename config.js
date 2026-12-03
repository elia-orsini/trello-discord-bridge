'use strict';

require('dotenv').config();

const int = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const bool = (value, fallback = false) => {
  if (value == null || value === '') return fallback;
  return /^(1|true|yes|on)$/i.test(value);
};

const list = (value, fallback) => {
  if (!value) return fallback;
  return value.split(',').map((item) => item.trim()).filter(Boolean);
};

const config = {
  port: int(process.env.PORT, 9000),

  trello: {
    apiKey: process.env.TRELLO_API_KEY || '',
    token: process.env.TRELLO_TOKEN || '',
    appSecret: process.env.TRELLO_APP_SECRET || '',
    callbackUrl: process.env.TRELLO_CALLBACK_URL || '',
    boardId: process.env.TRELLO_BOARD_ID || '',
    boardName: process.env.TRELLO_BOARD_NAME || 'Trello board',
  },

  discord: {
    webhookUrl: process.env.DISCORD_WEBHOOK_URL || '',
    username: process.env.DISCORD_USERNAME || 'Trello Bridge',
    avatarUrl: process.env.DISCORD_AVATAR_URL || '',
    mention: process.env.DISCORD_MENTION || '',
  },

  // Comma-separated Trello action types. "all" accepts every event.
  // updateCard is limited to description changes and archivals unless "all" is set.
  events: list(process.env.EVENTS, ['createCard', 'updateCard']),

  // Fetch the full card (labels, members, due, desc, checklists) after each event.
  enrichCard: bool(process.env.ENRICH_CARD, true),
  // Attach the complete raw Trello webhook payload as a .json file on the message.
  attachRawJson: bool(process.env.ATTACH_RAW_JSON, true),

  logLevel: (process.env.LOG_LEVEL || 'info').toLowerCase(),
};

const missing = [];
if (!config.trello.apiKey) missing.push('TRELLO_API_KEY');
if (!config.trello.token) missing.push('TRELLO_TOKEN');
if (!config.trello.boardId) missing.push('TRELLO_BOARD_ID');
if (!config.trello.appSecret) missing.push('TRELLO_APP_SECRET');
if (!config.trello.callbackUrl) missing.push('TRELLO_CALLBACK_URL');
if (!config.discord.webhookUrl) missing.push('DISCORD_WEBHOOK_URL');
config.configured = missing.length === 0;
config.missing = missing;

module.exports = config;
