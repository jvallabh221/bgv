// Builds the branded BGV report PDF from a submission object.
// NOTE: this document intentionally contains the full SSN and other PII —
// it is the artifact the screening team needs. Treat the file as confidential.
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');

const INK = '#0f3d3a';
const LIME = '#7bbf5a';      // print-safe lime (the screen lime is too pale on white)
const TEXT = '#16201e';
const MUTED = '#5b6b67';
const BORDER = '#dde4df';
const LOGO = path.join(__dirname, '..', 'public', 'assets', 'logo.png');

const MX = 54;               // left/right margin
const LABEL_W = 150;

function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return iso;
  return d.toLocaleString('en-US', {
    year: 'numeric', month: 'long', day: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

function buildPdf(data, outPath) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'LETTER', margin: MX, bufferPages: true });
    const stream = fs.createWriteStream(outPath);
    doc.pipe(stream);
    const contentW = doc.page.width - MX * 2;

    // ── Header band ─────────────────────────────────────────────
    doc.rect(0, 0, doc.page.width, 96).fill(INK);
    try { doc.image(LOGO, MX, 30, { height: 26 }); } catch { /* logo optional */ }
    doc.fillColor('#c8f8a9').font('Helvetica-Bold').fontSize(8)
      .text('CONFIDENTIAL', MX, 64, { characterSpacing: 1.5 });
    doc.fillColor('#ffffff').font('Times-Roman').fontSize(17)
      .text('Background Verification Report', MX, 30, { width: contentW, align: 'right' });
    doc.fillColor('#a8c8bd').font('Helvetica').fontSize(9)
      .text(`Reference  ${data.ref || '—'}`, MX, 54, { width: contentW, align: 'right' })
      .text(`Submitted  ${fmtDate(data.submittedAt)}`, MX, 67, { width: contentW, align: 'right' });

    doc.y = 124;
    doc.x = MX;

    // ── helpers ─────────────────────────────────────────────────
    function sectionTitle(t) {
      if (doc.y > doc.page.height - 130) doc.addPage();
      const y = doc.y;
      doc.save();
      doc.rect(MX, y + 2, 4, 13).fill(LIME);
      doc.restore();
      doc.fillColor(INK).font('Times-Roman').fontSize(14)
        .text(t, MX + 12, y, { width: contentW - 12 });
      doc.moveTo(MX, doc.y + 4).lineTo(MX + contentW, doc.y + 4)
        .lineWidth(0.5).strokeColor(BORDER).stroke();
      doc.moveDown(0.8);
      doc.x = MX;
    }

    function row(label, value) {
      value = (value === undefined || value === null || value === '') ? '—' : String(value);
      const startY = doc.y;
      const valW = contentW - LABEL_W;
      const valH = doc.font('Helvetica').fontSize(10.5).heightOfString(value, { width: valW });
      if (startY + valH > doc.page.height - 70) { doc.addPage(); }
      const y = doc.y;
      doc.fillColor(MUTED).font('Helvetica').fontSize(9.5)
        .text(label, MX, y + 1, { width: LABEL_W - 12 });
      doc.fillColor(TEXT).font('Helvetica').fontSize(10.5)
        .text(value, MX + LABEL_W, y, { width: valW });
      doc.y = Math.max(doc.y, y + valH) + 7;
      doc.x = MX;
    }

    function note(t) {
      doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(9).text(t, MX, doc.y, { width: contentW });
      doc.moveDown(0.4);
      doc.x = MX;
    }

    const id = data.identity || {};
    const ad = data.address || {};
    const wk = data.work || {};

    // ── Candidate / identity ────────────────────────────────────
    sectionTitle('Identity');
    const fullName = [id.firstName, id.middleName, id.lastName].filter(Boolean).join(' ');
    row('Legal name', fullName);
    row('Other names used', id.otherNames);
    row('Date of birth', id.dob);
    row('Social Security No.', id.ssn);          // full SSN for the screener
    row('Email', id.email);
    row('Mobile phone', id.phone);

    // ── Address ─────────────────────────────────────────────────
    sectionTitle('Address history');
    const cur = [ad.addr1, ad.addr2].filter(Boolean).join(', ');
    row('Current address', cur);
    row('City / State / ZIP', [ad.city, ad.state, ad.zip].filter(Boolean).join(', '));
    const tenure = `${ad.resYears || '0'} yr${ad.resMonths ? ' ' + ad.resMonths + ' mo' : ''}`;
    row('Time at address', tenure);
    if (data.prevAddress) {
      const p = data.prevAddress;
      row('Previous address', [p.paddr1, p.pcity, p.pstate, p.pzip].filter(Boolean).join(', '));
    }

    // ── Work authorization ──────────────────────────────────────
    sectionTitle('Work authorization & identification');
    row('Authorized to work in U.S.', wk.workAuth);
    row('Requires sponsorship', wk.sponsor);
    row('Government ID type', wk.idType);
    row('Issuing state / country', wk.idRegion);
    row('ID number', wk.idNumber);

    // ── Employment ──────────────────────────────────────────────
    sectionTitle('Employment history');
    const emps = Array.isArray(data.employers) ? data.employers : [];
    if (!emps.length) note('No employment entries provided.');
    emps.forEach((e, i) => {
      if (doc.y > doc.page.height - 150) doc.addPage();
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(10.5)
        .text(`${i === 0 ? 'Most recent' : 'Employer ' + (i + 1)} — ${e.employer || '—'}`, MX, doc.y, { width: contentW });
      doc.moveDown(0.3);
      row('Job title', e.title);
      row('Dates', `${e.startDate || '—'} – ${e.current ? 'Present' : (e.endDate || '—')}`);
      row('Supervisor', [e.supervisor, e.supervisorContact].filter(Boolean).join(' · '));
      row('Reason for leaving', e.reasonLeaving);
      row('May contact employer', e.mayContact);
      doc.moveDown(0.2);
    });

    // ── Authorization ───────────────────────────────────────────
    sectionTitle('Disclosure & authorization');
    const c = data.consent || {};
    const tick = (v) => (v ? '[x]' : '[ ]');
    row(tick(c.ackDisclosure), 'Read and understood the FCRA disclosure.');
    row(tick(c.authorize), 'Authorized DraconX to obtain background verification reports.');
    row(tick(c.certify), 'Certified the information provided is true and complete.');
    doc.moveDown(0.2);
    row('Electronic signature', data.signature);
    row('Signed (date)', data.signDate);

    // ── Footer on every page ────────────────────────────────────
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(range.start + i);
      const fy = doc.page.height - 42;
      doc.moveTo(MX, fy).lineTo(doc.page.width - MX, fy).lineWidth(0.5).strokeColor(BORDER).stroke();
      doc.fillColor(MUTED).font('Helvetica').fontSize(7.5)
        .text('DraconX — Confidential. Contains personal data including SSN. Handle under your data-protection policy.',
          MX, fy + 6, { width: contentW - 60, lineBreak: false });
      doc.fillColor(MUTED).font('Helvetica').fontSize(7.5)
        .text(`Page ${i + 1} of ${range.count}`, MX, fy + 6, { width: contentW, align: 'right' });
    }

    doc.end();
    stream.on('finish', () => resolve(outPath));
    stream.on('error', reject);
  });
}

module.exports = { buildPdf };
