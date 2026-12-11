// Background check, run by Android about every 15 minutes while the app is closed.
// First asks the app's server data (updated every 10 minutes by GitHub Actions) for the
// stamp of this student's timetable file; if that is unreachable, asks the university's
// public share directly. If the stamp differs from the last one seen, shows a notification.
const DATA_INDEX = 'https://raw.githubusercontent.com/efeadil/ata-class-schedule/data/index.json';
const SHARE = 'https://chmurka.wseiz.pl/public.php/dav/files/DSkTIyJODIu7OJi/';
const DEFAULT_PATH = 'Schedules%20of%20classes_winter%20semester%202026_2027/Computer%20Engineering/AI%20V.pdf';
const DEFAULT_KEY = 'Computer Engineering/AI V.pdf';

function kv(key, fallback) {
  try { const v = CapacitorKV.get(key); if (v && v.value) return v.value; } catch (e) {}
  return fallback;
}
function header(res, key) {
  try {
    if (res.headers && typeof res.headers.get === 'function') return res.headers.get(key) || '';
    const h = res.headers || {};
    for (const k in h) if (k.toLowerCase() === key) return String(h[k]);
  } catch (e) {}
  return '';
}

async function stampFromServer() {
  try {
    const res = await fetch(DATA_INDEX + '?t=' + Date.now(), { method: 'GET' });
    const idx = JSON.parse(await res.text());
    const ent = idx && idx.files && idx.files[kv('key', DEFAULT_KEY)];
    return ent && ent.etag ? String(ent.etag) : '';
  } catch (e) { return ''; }
}
async function stampFromShare() {
  const url = SHARE + kv('path', DEFAULT_PATH);
  try {
    const res = await fetch(url, {
      method: 'PROPFIND',
      headers: { Depth: '0', 'Content-Type': 'application/xml' },
      body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:getetag/></d:prop></d:propfind>'
    });
    const m = (await res.text()).match(/getetag>\s*(?:&quot;|")?([^"<&]+)/i);
    if (m) return m[1].trim();
  } catch (e) {}
  try {
    const res = await fetch(url, { method: 'HEAD' });
    return header(res, 'etag').replace(/"/g, '').trim();
  } catch (e) {}
  return '';
}

addEventListener('checkSchedule', async (resolve, reject) => {
  try {
    const stamp = (await stampFromServer()) || (kv('path', '') === 'ARCH' ? '' : await stampFromShare());
    if (stamp) {
      const last = kv('etag', '');
      if (last && last !== stamp) {
        CapacitorNotifications.schedule([{
          id: 1001,
          title: 'Ders planı güncellendi',
          body: 'Ders planı dosyan değişti. Neyin değiştiğini görmek için uygulamayı aç.',
          scheduleAt: new Date(Date.now() + 1000)
        }]);
      }
      CapacitorKV.set('etag', stamp);
    }
    resolve();
  } catch (err) {
    reject(err);
  }
});

addEventListener('setEtag', (resolve, reject, args) => {
  try {
    if (args && args.path) CapacitorKV.set('path', String(args.path));
    if (args && args.key) CapacitorKV.set('key', String(args.key));
    if (args && args.etag) CapacitorKV.set('etag', String(args.etag));
    resolve();
  } catch (err) {
    reject(err);
  }
});
