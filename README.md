# Trello → Discord Bridge

A small server that turns Trello card events into rich Discord webhook messages. It uses
**native Trello webhooks**, so events arrive in seconds instead of the 5–20 minute polling
delay of [TrellordConnector](https://github.com/IOxee/TrellordConnector). No polling, no
background queue, no database.

```
Trello board ──POST──> https://<your-host>/trello/webhook ──> Discord channel webhook
                         │
                         ├─ verify X-Trello-Webhook signature
                         ├─ keep only the configured action types
                         ├─ fetch full card details from the Trello API
                         └─ post an embed (no raw JSON attachment by default)
```

## Events

| Trello action | Discord message | Detected by |
| --- | --- | --- |
| `createCard` | 🆕 New card | action type |
| `updateCard` (description) | ✏️ Description updated | `data.old.desc` present |
| `updateCard` (archive) | 🗃️ Card archived | `old.closed === false`, `card.closed === true` |

Other `updateCard` changes (name, due date, list moves, labels, members) are ignored. Set
`EVENTS=all` to forward every board event, or `EVENTS=createCard` to restrict to new cards.

Each message includes the card name and link, description, list, card ID, labels, members,
due date, checklist progress, and who performed the action. Trello may deliver the same
event more than once; duplicate action IDs are ignored for one hour.

## Requirements

- A server with a **public HTTPS URL** for the callback (Trello allows only port 443).
- Node.js 18+ and npm (tested on Node 22 / Ubuntu 24.04).
- A reverse proxy for TLS — nginx config included below.
- A Trello app (API key, user token, app secret) and a Discord channel webhook.

## 1. Get the credentials

### Trello

1. **API key and token** — open <https://trello.com/app-key> while logged in as the user
   who owns the board. Copy the **API key**, then click the **Token** link and authorize;
   copy the generated token.
2. **App secret** — open <https://trello.com/apps/admin>, select your app, go to
   **Authorization → Trello Auth** and copy the application secret (also called the
   OAuth 1.0 secret). This is *not* the API key or token: Trello signs webhooks with it.
3. **Board ID** — open the board; the URL is `https://trello.com/b/<id>/board-name`. Use the
   `<id>` segment. (A short link works for API calls, but use the full ID for the webhook's
   `idModel` so the board filter matches webhook payloads.)

### Discord

In the target server: **Server Settings → Integrations → Webhooks → New Webhook**, choose
the channel, then **Copy Webhook URL**. It looks like
`https://discord.com/api/webhooks/<id>/<token>`. You need "Manage Webhooks" permission.

## 2. Configure

```bash
cp .env.example .env
chmod 600 .env
```

Edit `.env`:

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `PORT` | no | `9000` | Local listen port; the service binds to `127.0.0.1` only |
| `TRELLO_API_KEY` | yes | — | From `trello.com/app-key` |
| `TRELLO_TOKEN` | yes | — | User token from the "Token" link |
| `TRELLO_APP_SECRET` | yes | — | App secret from the Trello Auth tab; verifies webhooks |
| `TRELLO_CALLBACK_URL` | yes | — | Must **exactly** match the callbackURL used at webhook creation |
| `TRELLO_BOARD_ID` | yes | — | Full 24-character board ID |
| `TRELLO_BOARD_NAME` | no | `Trello board` | Display name in the embed footer |
| `DISCORD_WEBHOOK_URL` | yes | — | Channel webhook URL |
| `DISCORD_USERNAME` | no | `Trello Bridge` | Webhook display name |
| `DISCORD_AVATAR_URL` | no | — | Webhook avatar image URL |
| `DISCORD_MENTION` | no | — | e.g. `@everyone` or `<@&ROLE_ID>` |
| `EVENTS` | no | `createCard,updateCard` | Comma-separated action types, or `all` |
| `ENRICH_CARD` | no | `true` | Fetch full card, members and checklists |
| `ATTACH_RAW_JSON` | no | `false` | Attach the complete raw payload as a `.json` file |
| `LOG_LEVEL` | no | `info` | `debug`, `info`, `warn`, `error` |

The service refuses to start forwarding until all required values are present; `GET /health`
reports `configured: false` and lists what is missing (never the values themselves).

## 3. Run locally (optional)

```bash
npm install
npm start
curl -s http://127.0.0.1:9000/health
```

The callback must be publicly reachable for Trello to create a webhook, so for local testing
use a tunnel such as `ngrok http 9000` and set `TRELLO_CALLBACK_URL` to that public URL.
Discord delivery can be tested without Trello:

```bash
node test-notify.js
```

## 4. Deploy to an Ubuntu server

The steps below match the included `systemd/` and `nginx/` files. Paths use
`/home/ubuntu/trello-discord-bridge` and user `ubuntu`; adjust if your server differs.

### DNS and TLS

Point a hostname (e.g. `trello.example.com`) at the server's public IP. If the origin uses a
Cloudflare Origin CA certificate, leave the DNS record **proxied** (orange cloud) so clients
see Cloudflare's public certificate. Otherwise issue a public certificate, for example:

```bash
sudo certbot certonly --nginx -d trello.example.com
```

### Install

```bash
sudo apt update
sudo apt install -y nodejs npm nginx
mkdir -p /home/ubuntu/trello-discord-bridge
# copy the project files there (or use the included deploy.sh from a local checkout)
cd /home/ubuntu/trello-discord-bridge
npm install --omit=dev --no-audit --no-fund
cp .env.example .env
chmod 600 .env
# fill in .env (see step 2)
```

The included `deploy.sh` does the file copy, dependency install, unit/nginx installation and
restart in one shot. From a local checkout:

```bash
SERVER_HOST=your.server.ip ./deploy.sh
```

It will create `.env` from `.env.example` on first deploy if one does not exist — fill it in
before registering the webhook.

### systemd service

```bash
sudo install -m 644 systemd/trello-discord-bridge.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now trello-discord-bridge
systemctl status trello-discord-bridge
```

### nginx

Create `/etc/nginx/sites-available/trello` (replace host, listen address and certificate
paths):

```nginx
server {
    listen 80;
    server_name trello.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    server_name trello.example.com;

    ssl_certificate     /etc/letsencrypt/live/trello.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/trello.example.com/privkey.pem;

    client_max_body_size 2m;

    location / {
        proxy_pass http://127.0.0.1:9000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/trello /etc/nginx/sites-enabled/trello
sudo nginx -t && sudo systemctl reload nginx
```

### Verify the callback and register it

Trello sends a `HEAD` request to the callback URL when creating a webhook and requires a
`200`. Check both endpoints first:

```bash
curl -I https://trello.example.com/trello/webhook   # 200
curl    https://trello.example.com/health           # "configured": true
```

Then register the webhook with Trello:

```bash
node register-webhook.js create https://trello.example.com/trello/webhook
node register-webhook.js list
```

`TRELLO_CALLBACK_URL` in `.env` must be byte-for-byte the same URL used here — it is part of
Trello's signature. To remove the webhook later:

```bash
node register-webhook.js delete <webhookId>
```

## 5. Operations

```bash
systemctl status trello-discord-bridge
journalctl -u trello-discord-bridge -f
sudo systemctl restart trello-discord-bridge
curl -s http://127.0.0.1:9000/health
```

To add or remove events, edit `EVENTS` in `.env` and restart the service. To update the code,
copy the new files over, run `npm install --omit=dev`, then restart.

**Troubleshooting**

| Symptom | Check |
| --- | --- |
| Webhook creation fails | Callback `HEAD` must return 200; TLS must be valid; URL must be public on port 443 |
| `Rejected request: invalid X-Trello-Webhook signature` | `TRELLO_APP_SECRET` wrong, or `TRELLO_CALLBACK_URL` differs from the registered callbackURL |
| Webhook fires but no Discord message | `node test-notify.js`; check the Discord webhook URL and channel permissions |
| `configured: false` | `/health` lists the missing env vars |
| Events stop arriving | `node register-webhook.js list`; Trello disables webhooks after long periods of failures |

## Security notes

- Trello signs each POST as base64 `HMAC-SHA1(rawBody + callbackURL, appSecret)` in the
  `X-Trello-Webhook` header; the service verifies it with a constant-time comparison.
- `.env` is mode `600` and excluded from git via `.gitignore`. Never commit real keys,
  tokens, secrets or webhook URLs.
- The HTTP server binds only to `127.0.0.1`; all public access goes through the TLS proxy.
- The service only forwards events to the configured Discord webhook — it does not write to
  Trello or store event data anywhere.

## Files

| Path | Purpose |
| --- | --- |
| `server.js` | HTTP receiver, validation, filtering, dispatch |
| `config.js` | Environment parsing and validation |
| `trello.js` | Signature check, Trello API calls, webhook management |
| `events.js` | Event classification helpers |
| `discord.js` | Embed construction and delivery with retry/backoff |
| `register-webhook.js` | CLI to create/list/delete the Trello webhook |
| `test-notify.js` | Sends a sample embed to Discord |
| `.env.example` | Configuration template |
| `deploy.sh` | Deploy helper (rsync + systemd + nginx) |
| `systemd/` | Service unit file |
| `nginx/` | Reverse-proxy site config |
