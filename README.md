# DraconX — Background Verification

An admin console for sending pre-employment background-verification (BGV) requests, plus a branded candidate form. When a candidate submits, the app builds a PDF and emails it to the screening team. **The candidate is never emailed.**

- **Admin** (`/admin`) — sign in, then:
  1. **Send BGV** — type a candidate's name, get a unique one-time link.
  2. **Submitted** — see completed forms and download each PDF.
- **Candidate** (`/bgv/<token>`) — opens their link, is greeted by name, fills a 5-step form, submits.
- On submit → PDF generated → emailed to `BGV_RECIPIENT` → stored under `data/`.

Stack: Node.js + Express, PDFKit (PDF), Nodemailer (Gmail SMTP). No database — a small JSON store + PDF files under `data/`.

---

## Configuration

All config is via environment variables. Copy `.env.example` to `.env` and fill it in. **`.env` is gitignored — never commit it.**

| Variable | Purpose |
|---|---|
| `PORT` | App port (default `8754`). |
| `PUBLIC_BASE_URL` | Origin used to build candidate links, e.g. `https://bgv.draconx.in`. |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | Console login. |
| `SESSION_SECRET` | Long random string for session signing. |
| `SMTP_USER` | Gmail address that sends the mail. |
| `SMTP_APP_PASSWORD` | Gmail **App Password** (not the account password). Spaces are fine. |
| `BGV_RECIPIENT` | Mailbox that receives every completed PDF (`amy@draconx.com`). |
| `MAIL_FROM_NAME` | Display name on the outgoing email. |

> The Gmail app password and admin password are supplied to you separately — paste them into the server's `.env`. They are intentionally kept out of this repo.

---

## Run locally

```bash
npm install
cp .env.example .env   # then edit .env
npm start              # http://localhost:8754
```

## Run with Docker

```bash
cp .env.example .env   # then edit .env
docker compose up -d --build
```

The container listens on `127.0.0.1:8754` and persists `./data` (PDFs + store).

---

## Deploy to the Hostinger VPS

Server: `82.112.238.52` · Subdomain `bgv.draconx.in` (DNS already pointed) · existing host **nginx** + Docker.

This deployment is **additive**: it runs one new container on `127.0.0.1:8754` and adds one nginx site. It does **not** touch your existing containers or their ports (n8n 5678, paperless 8000, openwebui 3000, bookstack 8085, vaultwarden 8081/3013, twenty 3001, etc.) — `8754` is free.

### 1. Get the code and configure

```bash
ssh root@82.112.238.52
cd /opt
git clone https://github.com/jvallabh221/bgv.git draconx-bgv
cd draconx-bgv

cp .env.example .env
nano .env        # set the real values (admin login, Gmail app password, etc.)
#   PUBLIC_BASE_URL=https://bgv.draconx.in
#   BGV_RECIPIENT=amy@draconx.com
```

### 2. Start the container

```bash
docker compose up -d --build
docker compose logs -f       # expect "SMTP: Gmail authenticated OK ✓", then Ctrl-C
curl -I http://127.0.0.1:8754/admin/login   # expect HTTP/1.1 200 OK
```

### 3. Add the nginx site

```bash
cp deploy/nginx-bgv.conf /etc/nginx/sites-available/bgv.draconx.in
ln -s /etc/nginx/sites-available/bgv.draconx.in /etc/nginx/sites-enabled/
nginx -t            # test config — must say "syntax is ok" / "test is successful"
systemctl reload nginx
```

> If your nginx uses `/etc/nginx/conf.d/*.conf` instead of `sites-available`, copy it there as `bgv.draconx.in.conf` and skip the symlink.

### 4. Issue the SSL certificate (Let's Encrypt)

```bash
# Install certbot's nginx plugin if it isn't already present:
apt-get update && apt-get install -y certbot python3-certbot-nginx

certbot --nginx -d bgv.draconx.in \
  --email hr@draconx.com --agree-tos --no-eff-email --redirect
```

Certbot edits **only** the `bgv.draconx.in` server block — it adds the HTTPS (443) listener, installs the cert, and sets up the HTTP→HTTPS redirect. Renewal is automatic (`certbot.timer`).

Visit **https://bgv.draconx.in/admin** and sign in.

### 5. Updating later

```bash
cd /opt/draconx-bgv
git pull
docker compose up -d --build
```

---

## Operational notes

- **Data & PII.** Submitted PDFs live in `data/pdfs/` and contain SSNs. They are gitignored and bind-mounted into the container. Back this directory up securely and restrict access; it falls under your data-protection policy.
- **Email.** Uses Gmail SMTP. If Google rejects the login, regenerate the App Password (Google Account → Security → App passwords) and update `.env`, then `docker compose up -d`.
- **Links are one-time.** After a candidate submits, their link shows "already completed".
- **Don't expose 8754 publicly.** Keep the `127.0.0.1:` prefix in `docker-compose.yml` so only nginx can reach the app.
