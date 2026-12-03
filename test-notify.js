'use strict';

const config = require('./config');
const { buildPayload, send } = require('./discord');

if (!config.discord.webhookUrl) {
  console.error('DISCORD_WEBHOOK_URL is not configured');
  process.exit(1);
}

const now = new Date().toISOString();
const action = {
  id: 'smoke-test',
  type: 'createCard',
  date: now,
  memberCreator: { id: 'test', fullName: 'Bridge smoke test', username: 'bridgetest' },
  data: {
    card: { id: 'test', idShort: 1, shortLink: 'test', name: 'Test card — webhook is working' },
    list: { name: 'Inbox' },
  },
};

const card = {
  id: 'test',
  idShort: 1,
  shortLink: 'test',
  name: 'Test card — webhook is working',
  desc: 'If you can see this, the Trello → Discord bridge is configured correctly.',
  labels: [{ name: 'test', color: 'green' }],
  due: new Date(Date.now() + 86400000).toISOString(),
  dueComplete: false,
};

(async () => {
  await send(buildPayload({ action, card, members: [], checklists: [] }), { label: 'smoke-test' });
  console.log('Test notification sent to Discord.');
})().catch((error) => {
  console.error('Test notification failed:', error.message);
  process.exit(1);
});
