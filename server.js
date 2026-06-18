require('./lib/env').loadEnv();

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');

const store = require('./lib/store');
const { buildPdf } = require('./lib/pdf');
const { sendSubmission, verifyTransport } = require('./lib/mailer');

const PORT = process.env.PORT || 8754;
const BASE = (process.env.PUBLIC_BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const PUBLIC = path.join(__dirname, 'public');
const PDF_DIR = path.join(__dirname, 'data', 'pdfs');
if (!fs.existsSync(PDF_DIR)) fs.mkdirSync(PDF_DIR, { recursive: true });

const app = express();
app.set('trust proxy', 1); // behind nginx — honor X-Forwarded-Proto/For
app.use('/assets', express.static(path.join(PUBLIC, 'assets')));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));
app.use(session({
  name: 'draconx.sid',
  secret: process.env.SESSION_SECRET || 'dev-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: 'auto', maxAge: 1000 * 60 * 60 * 8 }, // 8h; secure over HTTPS
}));

// ── helpers ──────────────────────────────────────────────────────────────────
function makeRef() {
  const t = Date.now().toString(36).toUpperCase();
  const r = crypto.randomBytes(2).toString('hex').toUpperCase();
  const tail = (t + r).slice(-7);
  return 'DRX-' + tail.slice(0, 3) + '-' + tail.slice(3);
}
function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}
function safeFile(s) { return String(s).replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '') || 'candidate'; }
function constEq(a, b) {
  const ba = Buffer.from(String(a)); const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}
function requireAuth(req, res, next) {
  if (req.session && req.session.authed) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Not authenticated' });
  return res.redirect('/admin/login');
}
function sendPage(res, file) { res.sendFile(path.join(PUBLIC, file)); }

// ── simple login throttle ──────────────────────────────────────────────────
const attempts = new Map();
function tooMany(ip) {
  const a = attempts.get(ip);
  return a && a.count >= 6 && Date.now() - a.first < 10 * 60 * 1000;
}
function noteFail(ip) {
  const a = attempts.get(ip) || { count: 0, first: Date.now() };
  if (Date.now() - a.first > 10 * 60 * 1000) { a.count = 0; a.first = Date.now(); }
  a.count++; attempts.set(ip, a);
}

// ── admin auth ───────────────────────────────────────────────────────────────
app.get('/', (req, res) => res.redirect(req.session && req.session.authed ? '/admin' : '/admin/login'));

app.get('/admin/login', (req, res) => {
  if (req.session && req.session.authed) return res.redirect('/admin');
  sendPage(res, 'admin-login.html');
});

app.post('/admin/login', (req, res) => {
  const ip = req.ip;
  if (tooMany(ip)) return res.redirect('/admin/login?error=locked');
  const { username, password } = req.body || {};
  const okUser = constEq(username || '', process.env.ADMIN_USERNAME || 'admin');
  const okPass = constEq(password || '', process.env.ADMIN_PASSWORD || '');
  if (okUser && okPass) {
    req.session.authed = true;
    req.session.user = process.env.ADMIN_USERNAME;
    attempts.delete(ip);
    return res.redirect('/admin');
  }
  noteFail(ip);
  return res.redirect('/admin/login?error=1');
});

app.post('/admin/logout', (req, res) => { req.session.destroy(() => res.redirect('/admin/login')); });

app.get('/admin', requireAuth, (req, res) => sendPage(res, 'admin.html'));

// ── admin APIs ───────────────────────────────────────────────────────────────
app.post('/api/links', requireAuth, (req, res) => {
  const name = (req.body && req.body.name ? String(req.body.name) : '').trim();
  if (!name) return res.status(400).json({ error: 'Enter a candidate name.' });
  if (name.length > 120) return res.status(400).json({ error: 'Name is too long.' });
  const link = store.createLink(name);
  res.json({ token: link.token, name: link.name, url: `${BASE}/bgv/${link.token}`, createdAt: link.createdAt });
});

app.get('/api/links', requireAuth, (req, res) => {
  res.json(store.listLinks().map((l) => ({ ...l, url: `${BASE}/bgv/${l.token}` })));
});

app.get('/api/submissions', requireAuth, (req, res) => {
  res.json(store.listSubmissions());
});

app.get('/admin/submissions/:id/pdf', requireAuth, (req, res) => {
  const sub = store.getSubmission(req.params.id);
  if (!sub || !sub.pdfFile) return res.status(404).send('Not found');
  const file = path.join(PDF_DIR, sub.pdfFile);
  if (!fs.existsSync(file)) return res.status(404).send('PDF not found');
  res.download(file, sub.pdfFile);
});

// ── candidate form ─────────────────────────────────────────────────────────
function simplePage(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <link rel="icon" type="image/png" href="/assets/favicon.png"><title>${title}</title>
  <style>body{margin:0;font-family:"DM Sans",system-ui,sans-serif;background:#f2f5f1;color:#16201e;
  display:grid;place-items:center;min-height:100vh;text-align:center;padding:24px}
  .box{background:#fff;border:1.5px solid #dde4df;border-radius:16px;padding:48px 40px;max-width:440px}
  h1{font-family:"Times New Roman",serif;font-weight:400;font-size:28px;margin:0 0 10px;color:#0f3d3a}
  p{color:#5b6b67;font-size:15px;line-height:1.5;margin:0}
  .mark{width:48px;height:48px;border-radius:12px;background:#0f3d3a;margin:0 auto 20px}</style></head>
  <body><div class="box"><div class="mark"></div><h1>${title}</h1><p>${body}</p></div></body></html>`;
}

app.get('/bgv/:token', (req, res) => {
  const link = store.getLink(req.params.token);
  if (!link) {
    return res.status(404).send(simplePage('Link not found',
      'This verification link is invalid or has expired. Please ask your DraconX contact for a new one.'));
  }
  if (link.status === 'submitted') {
    return res.status(200).send(simplePage('Already completed',
      'This verification has already been submitted. Thank you — there is nothing more to do.'));
  }
  let html = fs.readFileSync(path.join(PUBLIC, 'form.html'), 'utf8');
  html = html.replace(/__CANDIDATE_NAME__/g, escapeHtml(link.name))
             .replace(/__TOKEN__/g, encodeURIComponent(link.token));
  res.type('html').send(html);
});

app.post('/api/bgv/:token', async (req, res) => {
  const link = store.getLink(req.params.token);
  if (!link) return res.status(404).json({ error: 'Invalid link.' });

  const b = req.body || {};
  const ref = makeRef();
  // Build the structured record. (Never log this object — it holds the SSN.)
  const data = {
    candidateName: link.name,
    ref,
    submittedAt: new Date().toISOString(),
    identity: b.identity || {},
    address: b.address || {},
    prevAddress: b.prevAddress || null,
    work: b.work || {},
    employers: Array.isArray(b.employers) ? b.employers : [],
    consent: b.consent || {},
    signature: b.signature || '',
    signDate: b.signDate || '',
  };

  const pdfName = `BGV_${safeFile(link.name)}_${ref}.pdf`;
  const pdfPath = path.join(PDF_DIR, pdfName);

  try {
    await buildPdf(data, pdfPath);
  } catch (err) {
    console.error('PDF build failed:', err.message);
    return res.status(500).json({ error: 'Could not generate the report. Please try again.' });
  }

  // Email the PDF to the screening recipient (candidate is never emailed).
  const mail = await sendSubmission({
    pdfPath,
    candidateName: link.name,
    ref,
  });

  store.addSubmission({
    token: link.token,
    name: link.name,
    email: (data.identity && data.identity.email) || '',
    ref,
    pdfFile: pdfName,
    emailStatus: mail.ok ? 'sent' : 'failed',
    emailError: mail.ok ? null : mail.error,
  });

  if (!mail.ok) console.error('Email delivery failed for', ref, '-', mail.error);

  // The candidate sees success regardless of email delivery; admins see delivery status.
  res.json({ ok: true, ref });
});

app.listen(PORT, () => {
  console.log(`DraconX BGV running → ${BASE}`);
  console.log(`Admin: ${BASE}/admin/login  (user: ${process.env.ADMIN_USERNAME})`);
  console.log(`Sending to: ${process.env.BGV_RECIPIENT}  via ${process.env.SMTP_USER}`);
  verifyTransport()
    .then(() => console.log('SMTP: Gmail authenticated OK ✓'))
    .catch((e) => console.warn('SMTP: could not verify Gmail login —', e.message,
      '\n      (Emails will be attempted on submit; check the app password / network.)'));
});
