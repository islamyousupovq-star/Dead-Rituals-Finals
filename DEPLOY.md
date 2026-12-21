# Dead Rituals deployment

1. Point the `A` records for `deadrituals.ru` and `www.deadrituals.ru` to the server.
2. Open inbound TCP ports `80` and `443`.
3. Copy `.env.example` to `.env` and fill in:

```bash
cp .env.example .env
nano .env
```

At minimum, set `ROOT_ADMIN_EMAIL` and `LETSENCRYPT_EMAIL`. By default,
`test@deadrituals.ru` is protected as the main admin account.

## First HTTPS launch

Run the bootstrap script once:

```bash
chmod +x init-letsencrypt.sh
./init-letsencrypt.sh
```

It starts the application over HTTP, obtains a certificate for `deadrituals.ru`,
enables HTTPS, and starts automatic certificate renewal. Set
`LETSENCRYPT_INCLUDE_WWW=true` only when the `www.deadrituals.ru` DNS record also
points to this server.

Afterwards, normal updates use:

```bash
docker compose up -d --build
```

## Diagnose an HTTP 404

Run these commands on the server:

```bash
docker compose exec nginx wget -qO- http://app:3000/ | head
curl -i -H 'Host: deadrituals.ru' http://127.0.0.1/
```

The first command verifies the application inside Docker. The second verifies the
nginx route on the host. Both should return the beginning of the Dead Rituals HTML.
If both work but the public domain still returns `404`, the domain points to another
server or an external proxy/CDN is answering the request.

User accounts, registration dates, IDs, sessions, purchases, settings, and logs are
stored in the SQLite file `data/database.sqlite` on the host. Uploaded avatars are
stored in the host `uploads/` directory. Replaceable site images live in
`upload/icn/`, and the downloadable game installer or archive should be placed in
`upload/game/`. Let's Encrypt certificates remain in a named Docker volume.

If `data/database.json` exists and the SQLite database is still empty, the
application imports the JSON data automatically and renames the old file to
`database.json.migrated`.

Back up the application data with:

```bash
cp data/database.sqlite data/database.backup.sqlite
```
