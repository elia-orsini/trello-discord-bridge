#!/usr/bin/env bash
# Run from this directory. Deploys the bridge to the remote server.
set -euo pipefail

HOST="${SERVER_HOST:-43.155.223.128}"
REMOTE_DIR="/home/ubuntu/trello-discord-bridge"

echo "→ Copying files to ${HOST}:${REMOTE_DIR}"
ssh "$HOST" "mkdir -p ${REMOTE_DIR}/systemd ${REMOTE_DIR}/nginx"
rsync -az --exclude '.env' --exclude 'node_modules' --exclude '.git' ./ "${HOST}:${REMOTE_DIR}/"

echo "→ Installing dependencies and service"
ssh "$HOST" "cd ${REMOTE_DIR} && [ -f .env ] || cp .env.example .env && npm install --omit=dev --no-audit --no-fund"
ssh "$HOST" "sudo install -m 644 ${REMOTE_DIR}/systemd/trello-discord-bridge.service /etc/systemd/system/trello-discord-bridge.service"
ssh "$HOST" "sudo install -m 644 ${REMOTE_DIR}/nginx/trello.eorsini.xyz.conf /etc/nginx/sites-available/trello"
ssh "$HOST" "sudo ln -sfn /etc/nginx/sites-available/trello /etc/nginx/sites-enabled/trello"
ssh "$HOST" "sudo systemctl daemon-reload && sudo systemctl enable --now trello-discord-bridge && sudo nginx -t && sudo systemctl reload nginx"

echo "→ Status"
ssh "$HOST" "systemctl is-active trello-discord-bridge; curl -fsS http://127.0.0.1:9000/health"
