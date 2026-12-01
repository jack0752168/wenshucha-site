#!/bin/sh
set -eu
root=/opt/wsc-oauth
nginx=/www/server/nginx/sbin/nginx
inc=/etc/wsc-wechat-kf-verify/oauth.nginx.inc
"$nginx" -t
if ! id -u wsc-oauth >/dev/null 2>&1; then useradd --system --home-dir /var/lib/wsc-oauth --shell /usr/sbin/nologin wsc-oauth; fi
install -d -m 755 "$root"
install -m 644 /tmp/wsc-oauth-release/gateway.mjs "$root/gateway.mjs"
install -m 644 /tmp/wsc-oauth-release/wsc-oauth.service /etc/systemd/system/wsc-oauth.service
systemctl daemon-reload
systemctl enable --now wsc-oauth.service
for n in 1 2 3 4 5; do
  if curl -fsS --max-time 3 http://127.0.0.1:18320/oauth/health >/dev/null; then break; fi
  sleep 1
done
curl -fsS --max-time 3 http://127.0.0.1:18320/oauth/health
install -m 644 /tmp/wsc-oauth-release/nginx.inc "$inc"
if ! "$nginx" -t; then rm -f "$inc"; exit 1; fi
"$nginx" -s reload
echo 'OAuth route deployed; original /mcp upstream untouched.'
