// Email delivery via Gmail SMTP using an App Password.
// Sends the completed BGV PDF to the screening recipient ONLY.
// The candidate is never emailed.
const path = require('path');
const nodemailer = require('nodemailer');

function appPassword() {
  // Google shows app passwords in 4-char groups; spaces are cosmetic. Strip them.
  return (process.env.SMTP_APP_PASSWORD || '').replace(/\s+/g, '');
}

function makeTransport() {
  return nodemailer.createTransport({
    service: 'gmail',
    auth: { user: process.env.SMTP_USER, pass: appPassword() },
  });
}

// Authenticates with Gmail without sending anything. Used for a startup smoke test.
async function verifyTransport() {
  const t = makeTransport();
  await t.verify();
  return true;
}

// Sends the PDF. Resolves to { ok, messageId } or { ok:false, error }.
async function sendSubmission({ pdfPath, candidateName, ref }) {
  const recipient = process.env.BGV_RECIPIENT;
  const fromName = process.env.MAIL_FROM_NAME || 'DraconX Background Verification';
  const transport = makeTransport();

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;color:#16201e;line-height:1.5">
      <p>A background verification form has been submitted.</p>
      <table style="border-collapse:collapse;font-size:14px">
        <tr><td style="color:#5b6b67;padding:2px 16px 2px 0">Candidate</td><td><b>${escapeHtml(candidateName)}</b></td></tr>
        <tr><td style="color:#5b6b67;padding:2px 16px 2px 0">Reference</td><td>${escapeHtml(ref)}</td></tr>
      </table>
      <p style="font-size:13px;color:#5b6b67">The completed report is attached as a PDF. It contains personal data
      including the candidate's SSN — please handle it under your data-protection policy.</p>
      <p style="font-size:12px;color:#8a9994">DraconX Background Verification</p>
    </div>`;

  const mail = {
    from: `"${fromName}" <${process.env.SMTP_USER}>`,
    to: recipient,
    subject: `BGV submission — ${candidateName} — ${ref}`,
    html,
    attachments: [{ filename: path.basename(pdfPath), path: pdfPath }],
  };

  try {
    const info = await transport.sendMail(mail);
    return { ok: true, messageId: info.messageId };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

module.exports = { makeTransport, verifyTransport, sendSubmission };
