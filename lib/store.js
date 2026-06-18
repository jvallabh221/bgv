// Tiny JSON-file store. Holds candidate LINKS and SUBMISSION METADATA only.
// Sensitive field data (SSN, etc.) is never persisted here — it lives solely
// in the generated PDF, which is emailed and kept under data/pdfs for download.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

function ensure() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify({ links: [], submissions: [] }, null, 2));
  }
}

function load() {
  ensure();
  try {
    return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch {
    return { links: [], submissions: [] };
  }
}

function save(db) {
  ensure();
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE); // atomic-ish replace
}

function token() {
  return crypto.randomBytes(32).toString('base64url'); // 43 url-safe chars — unguessable
}

function id() {
  return crypto.randomBytes(4).toString('hex');
}

// ── Links ──────────────────────────────────────────────────────────────────
function createLink(name) {
  const db = load();
  const link = {
    token: token(),
    name: String(name).trim(),
    createdAt: new Date().toISOString(),
    status: 'pending',
    submissionId: null,
  };
  db.links.unshift(link);
  save(db);
  return link;
}

function getLink(tok) {
  return load().links.find((l) => l.token === tok) || null;
}

function listLinks() {
  return load().links;
}

// ── Submissions ──────────────────────────────────────────────────────────────
function addSubmission(sub) {
  const db = load();
  const record = {
    id: id(),
    token: sub.token,
    name: sub.name,
    email: sub.email || '',
    ref: sub.ref,
    pdfFile: sub.pdfFile,
    emailStatus: sub.emailStatus || 'pending',
    emailError: sub.emailError || null,
    submittedAt: new Date().toISOString(),
  };
  db.submissions.unshift(record);
  // flip the matching link to submitted
  const link = db.links.find((l) => l.token === sub.token);
  if (link) {
    link.status = 'submitted';
    link.submissionId = record.id;
  }
  save(db);
  return record;
}

function updateSubmission(id, patch) {
  const db = load();
  const rec = db.submissions.find((s) => s.id === id);
  if (rec) Object.assign(rec, patch);
  save(db);
  return rec;
}

function listSubmissions() {
  return load().submissions;
}

function getSubmission(id) {
  return load().submissions.find((s) => s.id === id) || null;
}

module.exports = {
  createLink, getLink, listLinks,
  addSubmission, updateSubmission, listSubmissions, getSubmission,
};
