'use strict';

const config = require('./config');
const { createWebhook, listWebhooks, deleteWebhook } = require('./trello');

const [command, argument] = process.argv.slice(2);
const callbackURL = argument || process.env.CALLBACK_URL;

if (!config.configured) {
  console.error(`Missing required env vars: ${config.missing.join(', ')}`);
  process.exit(1);
}

(async () => {
  if (command === 'create') {
    if (!callbackURL) {
      console.error('Usage: node register-webhook.js create https://trello.eorsini.xyz/trello/webhook');
      process.exit(1);
    }
    const webhook = await createWebhook(callbackURL);
    console.log('Webhook created:');
    console.log(JSON.stringify(webhook, null, 2));
  } else if (command === 'list') {
    const webhooks = await listWebhooks();
    console.log(JSON.stringify(webhooks, null, 2));
  } else if (command === 'delete') {
    if (!argument) {
      console.error('Usage: node register-webhook.js delete <webhookId>');
      process.exit(1);
    }
    await deleteWebhook(argument);
    console.log(`Deleted webhook ${argument}`);
  } else {
    console.log(`Usage:
  node register-webhook.js create <callbackURL>
  node register-webhook.js list
  node register-webhook.js delete <webhookId>`);
  }
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
