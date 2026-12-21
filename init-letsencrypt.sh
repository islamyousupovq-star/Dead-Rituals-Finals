#!/bin/sh
set -eu

domain="deadrituals.ru"
email="${LETSENCRYPT_EMAIL:-}"
include_www="${LETSENCRYPT_INCLUDE_WWW:-false}"

if [ -f .env ]; then
  [ -n "$email" ] || email="$(sed -n 's/^LETSENCRYPT_EMAIL=//p' .env | tail -n 1 | tr -d '\r')"
  include_www="$(sed -n 's/^LETSENCRYPT_INCLUDE_WWW=//p' .env | tail -n 1 | tr -d '\r')"
  include_www="${include_www:-false}"
fi

if [ -z "$email" ]; then
  echo "Set LETSENCRYPT_EMAIL in .env before issuing the certificate."
  exit 1
fi

echo "Starting the application and HTTP nginx..."
cp nginx/deadrituals-http.conf nginx/deadrituals.conf
docker compose up -d --build app nginx

set -- -d "$domain"
if [ "$include_www" = "true" ]; then
  set -- "$@" -d "www.$domain"
fi

echo "Requesting a Let's Encrypt certificate for: $*"
docker compose run --rm --entrypoint certbot certbot certonly \
  --webroot \
  --webroot-path=/var/www/certbot \
  --email "$email" \
  --agree-tos \
  --no-eff-email \
  --non-interactive \
  --cert-name "$domain" \
  "$@"

echo "Enabling HTTPS..."
cp nginx/deadrituals-https.conf nginx/deadrituals.conf
docker compose up -d nginx certbot
docker compose exec nginx nginx -t
docker compose exec nginx nginx -s reload

echo "HTTPS is enabled for https://$domain"
