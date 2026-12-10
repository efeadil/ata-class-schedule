// Reads the ATA timetable PDF (e.g. "AI V.pdf") and returns one row per class.
// Shared by the app (in the WebView) and by the CI test (in Node).
// Row format: [day 1-5, start, end, group, name, type, dates, teacher, room, zoom, exam]
// dates: "W" whole semester | "F" first half | "S" second half | "5.10,12.10,..."

const COLS = [
  ['s', 0, 30], ['e', 30, 55], ['dur', 55, 75], ['hrs', 75, 120], ['grp', 120, 200],
  ['name', 200, 340], ['type', 340, 360], ['dates', 360, 478], ['tt', 478, 500],
  ['tch', 500, 585], ['place', 585, 680], ['pw', 680, 755], ['room', 755, 780], ['tot', 780, 2000]
];
const DAYS = { Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5 };
const HEADER_WORDS = new Set(['room', 'hours', 'link / place', 'passcode', 'link', 'place']);
const TYPES = ['lab', 'L', 'a', 'p'];
const colOf = x => { for (const [n, a, b] of COLS) if (x >= a && x < b) return n; return '?'; };

export async function extractPages(pdfjs, data) {
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false, useSystemFonts: true }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const pg = await doc.getPage(p);
    const vp = pg.getViewport({ scale: 1 });
    const tc = await pg.getTextContent();
    pages.push(tc.items.filter(i => i.str && i.str.trim()).map(i => [i.str, Math.round(i.transform[4]), Math.round(vp.height - i.transform[5])]));
  }
  return pages;
}

export function parsePages(pages) {
  const rows = [];
  let day = null, prev = null;
  for (const items0 of pages) {
    const items = items0.slice().sort((a, b) => a[2] - b[2] || a[1] - b[1]);
    const anchors = items.filter(i => i[1] < 30 && /^\d{1,2}:\d{2}$/.test(i[0].trim()))
      .filter((a, k, arr) => !arr.slice(0, k).some(b => Math.abs(b[2] - a[2]) <= 1));
    const marks = items.filter(i => i[1] < 30 && DAYS[i[0].trim()]);
    for (let k = 0; k < anchors.length; k++) {
      const y = anchors[k][2];
      const prevY = k ? anchors[k - 1][2] : -1e9, nextY = k < anchors.length - 1 ? anchors[k + 1][2] : 1e9;
      const dm = marks.filter(d => d[2] > prevY && d[2] <= y + 1);
      if (dm.length) day = DAYS[dm[dm.length - 1][0].trim()];
      let y0 = k ? (prevY + y) / 2 : y - 8;
      for (const d of dm) y0 = Math.max(y0, d[2] + 3);
      let y1 = k < anchors.length - 1 ? (y + nextY) / 2 : y + 10;
      const dmNext = marks.filter(d => d[2] > y && d[2] < nextY);
      if (dmNext.length) y1 = Math.min(y1, dmNext[0][2] - 1);
      const r = {};
      for (const i of items) {
        if (i[2] < y0 || i[2] >= y1) continue;
        const c = colOf(i[1]), s = i[0].trim();
        if (c === 'pw' || c === '?' || HEADER_WORDS.has(s.toLowerCase()) || DAYS[s]) continue;
        (r[c] = r[c] || []).push(s);
      }
      const times = (r.s || []).concat(r.e || []).filter(s => /^\d{1,2}:\d{2}$/.test(s));
      if (times.length < 2 || !day) continue;
      const start = times[0].padStart(5, '0'), end = times[1].padStart(5, '0');
      const typeWords = (r.type || []).join(' ').split(/\s+/);
      const type = TYPES.find(tp => typeWords.includes(tp)) || '';
      const dateText = (r.type || []).concat(r.dates || []).join(' ');
      let dates;
      if (/whole semester/i.test(dateText)) dates = 'W';
      else if (/first half/i.test(dateText)) dates = 'F';
      else if (/second half/i.test(dateText)) dates = 'S';
      else dates = (dateText.match(/\d{1,2}\.\d{1,2}/g) || []).map(s => { const [d, m] = s.split('.'); return `${+d}.${m.padStart(2, '0')}`; }).join(',');
      const place = (r.place || []).join('');
      const zi = place.indexOf('https://');
      const zoom = zi >= 0 ? place.slice(zi).replace(/\s+/g, '') : '';
      let room = (r.room || []).join(' ').trim();
      if (/^(as above|jw\.?)$/i.test(room)) room = prev ? prev[8] : '';
      if (zoom) room = '';
      let tot = (r.tot || []).join(' ').trim();
      let exam = /\bE\b/.test(tot);
      if (/^(as above|jw\.?)$/i.test(tot) && prev) exam = prev[10];
      const row = [day, start, end, (r.grp || []).join(' ').replace(/\s+/g, ' ').trim(), (r.name || []).join(' ').replace(/\s+/g, ' ').trim(),
        type, dates, [...(r.tt || []), ...(r.tch || [])].join(' ').replace(/\s+/g, ' ').trim(), room, zoom, exam && type === 'L'];
      if (!row[3] || !row[4] || !row[6]) continue;
      rows.push(row);
      prev = row;
    }
  }
  return rows;
}
