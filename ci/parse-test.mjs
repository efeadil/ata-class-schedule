// CI check: downloads the real AI V.pdf from the public share, parses it with
// www/parser.js and prints the classes of Adil's groups. Writes ci-out/parsed.json.
import { writeFileSync, mkdirSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { extractPages, parsePages } from '../www/parser.js';
const URL_ = 'https://chmurka.wseiz.pl/public.php/dav/files/DSkTIyJODIu7OJi/Schedules%20of%20classes_winter%20semester%202026_2027/Computer%20Engineering/AI%20V.pdf';
const MINE = new Set(['AI V', 'AI V AP', 'AI V 01', 'AI V A', 'AI V AP D']);
mkdirSync('ci-out', { recursive: true });
const res = await fetch(URL_);
console.log('HTTP', res.status, 'etag', res.headers.get('etag'), 'last-modified', res.headers.get('last-modified'));
const data = new Uint8Array(await res.arrayBuffer());
const rows = parsePages(await extractPages(pdfjs, data));
const mine = rows.filter(r => MINE.has(r[3]));
writeFileSync('ci-out/parsed.json', JSON.stringify({ etag: res.headers.get('etag'), lastModified: res.headers.get('last-modified'), total: rows.length, mine: mine.length, rows }, null, 1));
console.log('rows', rows.length, 'mine', mine.length);
for (const r of mine) console.log(r.slice(0, 9).join(' | '), r[9] ? '| zoom' : '', r[10] ? '| E' : '');
if (rows.length < 40 || mine.length < 20) { console.error('PARSE CHECK FAILED'); process.exit(1); }
