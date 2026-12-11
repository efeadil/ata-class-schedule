// Runs on GitHub Actions every 10 minutes.
// 1) Asks the university's public share for the "last changed" stamp (ETag) of every timetable PDF.
// 2) Downloads and parses only the files that changed, using the same parser as the app.
// 3) Writes index.json (small: one stamp per file) and one <slug>.json per timetable into the output folder,
//    which the workflow commits to the `data` branch. The app reads them from raw.githubusercontent.com.
// Group lists (student numbers) are deliberately NOT processed or published here.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { extractPages, parsePages } from '../../www/parser.js';

const OUT = process.argv[2] || 'out';
const SHARE = 'https://chmurka.wseiz.pl/public.php/dav/files/DSkTIyJODIu7OJi/';
const TERM = 'Schedules of classes_winter semester 2026_2027';
const enc = p => p.split('/').map(encodeURIComponent).join('/');
const slug = p => p.replace(/\.pdf$/i, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() + '.json';

mkdirSync(OUT, { recursive: true });
const idxPath = `${OUT}/index.json`;
const prev = existsSync(idxPath) ? JSON.parse(readFileSync(idxPath, 'utf8')) : { files: {} };

const res = await fetch(SHARE + enc(TERM), {
  method: 'PROPFIND',
  headers: { Depth: 'infinity', 'Content-Type': 'application/xml' },
  body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:getetag/><d:getlastmodified/><d:resourcetype/></d:prop></d:propfind>'
});
if (res.status !== 207) { console.error('PROPFIND failed', res.status); process.exit(1); }
const xml = await res.text();
const remote = {};
for (const block of xml.split(/<d:response>/i).slice(1)) {
  const href = decodeURIComponent((block.match(/<d:href>([^<]+)<\/d:href>/i) || [])[1] || '');
  const etag = ((block.match(/<d:getetag>([^<]+)<\/d:getetag>/i) || [])[1] || '').replace(/&quot;|"/g, '');
  const lm = (block.match(/<d:getlastmodified>([^<]+)<\/d:getlastmodified>/i) || [])[1] || '';
  const rel = href.split(TERM + '/')[1] || '';
  if (!/\.pdf$/i.test(rel) || !rel.includes('/') || /(^|\/)GROUP /i.test(rel)) continue;
  remote[rel] = { etag, modified: lm ? new Date(lm).toISOString() : null };
}
console.log('timetables on the share:', Object.keys(remote).length);

const next = { term: TERM, checkedAt: new Date().toISOString(), files: {} };
// Keep the architecture faculty entries (written by sync_xlsx.py)
for (const [k, v] of Object.entries(prev.files || {})) if (k.startsWith('ARCH:')) next.files[k] = v;
let changed = 0, failed = 0;
for (const [rel, r] of Object.entries(remote)) {
  const old = prev.files[rel];
  if (old && old.etag === r.etag && existsSync(`${OUT}/${old.json}`)) { next.files[rel] = old; continue; }
  try {
    const pdf = await fetch(SHARE + enc(TERM + '/' + rel));
    if (!pdf.ok) throw new Error('http ' + pdf.status);
    const rows = parsePages(await extractPages(pdfjs, new Uint8Array(await pdf.arrayBuffer())));
    if (rows.length < 3) throw new Error('only ' + rows.length + ' rows');
    const json = slug(rel);
    writeFileSync(`${OUT}/${json}`, JSON.stringify({ file: rel, etag: r.etag, modified: r.modified, rows }));
    const groups = [...new Set(rows.flatMap(x => String(x[3]).split(/[,+]/).map(g => g.trim()).filter(Boolean)))].sort();
    next.files[rel] = { etag: r.etag, modified: r.modified, changedAt: next.checkedAt, json, rows: rows.length, faculty: 'Engineering and Management', program: rel.split('/')[0], code: rel.split('/').pop().replace(/\.pdf$/i, ''), groups };
    changed++;
    console.log('updated', rel, rows.length, 'rows');
  } catch (e) {
    failed++;
    console.error('FAILED', rel, e.message);
    if (old) next.files[rel] = old;
  }
}
// Only rewrite index.json when something changed, so the data branch gets a commit only on real changes.
const same = JSON.stringify(Object.keys(next.files).sort().map(k => [k, next.files[k].etag])) === JSON.stringify(Object.keys(prev.files || {}).sort().map(k => [k, prev.files[k].etag]));
if (!same) writeFileSync(idxPath, JSON.stringify(next, null, 1));
console.log(`changed ${changed}, failed ${failed}, index ${same ? 'unchanged' : 'written'}`);
