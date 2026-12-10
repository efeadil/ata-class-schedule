// Background check, run by Android about once an hour while the app is closed.
// Reads the "last changed" stamp of AI V.pdf from the public share (no login).
// If it differs from the last stamp seen, shows a notification.
const DEFAULT_URL = 'https://chmurka.wseiz.pl/public.php/dav/files/DSkTIyJODIu7OJi/Schedules%20of%20classes_winter%20semester%202026_2027/Computer%20Engineering/AI%20V.pdf';

function header(res, key) {
  try {
    if (res.headers && typeof res.headers.get === 'function') return res.headers.get(key) || '';
    const h = res.headers || {};
    for (const k in h) if (k.toLowerCase() === key) return String(h[k]);
  } catch (e) {}
  return '';
}

function fileUrl() {
  try { const v = CapacitorKV.get('path'); if (v && v.value) return 'https://chmurka.wseiz.pl/public.php/dav/files/DSkTIyJODIu7OJi/' + v.value; } catch (e) {}
  return DEFAULT_URL;
}

async function currentStamp() {
  const FILE_URL = fileUrl();
  try {
    const res = await fetch(FILE_URL, {
      method: 'PROPFIND',
      headers: { Depth: '0', 'Content-Type': 'application/xml' },
      body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:getetag/><d:getlastmodified/></d:prop></d:propfind>'
    });
    const xml = await res.text();
    const m = xml.match(/getetag>\s*"?([^"<]+)"?\s*</i) || xml.match(/getlastmodified>\s*([^<]+)</i);
    if (m) return m[1].trim();
  } catch (e) {}
  try {
    const res = await fetch(FILE_URL, { method: 'HEAD' });
    return (header(res, 'etag') || header(res, 'last-modified')).replace(/"/g, '').trim();
  } catch (e) {}
  return '';
}

addEventListener('checkSchedule', async (resolve, reject) => {
  try {
    const stamp = await currentStamp();
    if (stamp) {
      const prev = CapacitorKV.get('etag');
      const last = prev && prev.value;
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
    if (args && args.etag) CapacitorKV.set('etag', String(args.etag));
    resolve();
  } catch (err) {
    reject(err);
  }
});
