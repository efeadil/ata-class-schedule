"""Architecture faculty: checks the public share every run, parses changed timetable
spreadsheets with xlsx_parser.py and merges them into out/index.json under keys 'ARCH:<path>'.
Student lists in that share are never read or published."""
import json
import os
import re
import sys
import tempfile
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

from xlsx_parser import parse_workbook, squash

OUT = sys.argv[1] if len(sys.argv) > 1 else 'out'
SHARE = 'https://chmurka.wseiz.pl/public.php/dav/files/GkSiPpX6WVg324k/'


def propfind():
    body = b'<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:getetag/><d:getlastmodified/></d:prop></d:propfind>'
    req = urllib.request.Request(SHARE, data=body, method='PROPFIND', headers={'Depth': 'infinity', 'Content-Type': 'application/xml'})
    with urllib.request.urlopen(req, timeout=60) as r:
        xml = r.read().decode('utf-8', 'replace')
    files = {}
    for block in re.split(r'<d:response>', xml, flags=re.I)[1:]:
        href = urllib.parse.unquote((re.search(r'<d:href>([^<]+)</d:href>', block, re.I) or [None, ''])[1])
        etag = (re.search(r'<d:getetag>([^<]+)</d:getetag>', block, re.I) or [None, ''])[1].replace('&quot;', '').replace('"', '')
        lm = (re.search(r'<d:getlastmodified>([^<]+)</d:getlastmodified>', block, re.I) or [None, ''])[1]
        rel = href.split('/GkSiPpX6WVg324k/', 1)[-1]
        name = rel.rsplit('/', 1)[-1]
        # current winter timetables only
        if not name.lower().endswith('.xlsx') or 'ROZK' not in name.upper():
            continue
        if not re.search(r'2026\s*-?\s*2027', rel) or not re.search(r'ZIMOW', rel, re.I):
            continue
        files[rel] = {'etag': etag, 'modified': parsedate_to_datetime(lm).astimezone(timezone.utc).isoformat() if lm else None}
    return files


def slug(rel):
    s = re.sub(r'\.xlsx$', '', rel, flags=re.I)
    s = s.encode('ascii', 'ignore').decode()
    return 'arch-' + re.sub(r'[^A-Za-z0-9]+', '-', s).strip('-').lower()[-80:] + '.json'


def faculty_part(rel):
    parts = rel.split('/')
    return ' / '.join(p for p in parts[:-1] if not re.search(r'ROZK|SEMESTR|semestr|20\d\d', p))


def main():
    os.makedirs(OUT, exist_ok=True)
    idx_path = os.path.join(OUT, 'index.json')
    idx = json.load(open(idx_path)) if os.path.exists(idx_path) else {'files': {}}
    idx.setdefault('files', {})
    remote = propfind()
    print('architecture timetables on the share:', len(remote))
    changed = failed = 0
    keep = set()
    for rel, r in remote.items():
        key = 'ARCH:' + rel
        keep.add(key)
        old = idx['files'].get(key)
        if old and old.get('etag') == r['etag'] and os.path.exists(os.path.join(OUT, old['json'])):
            continue
        try:
            with urllib.request.urlopen(SHARE + urllib.parse.quote(rel), timeout=60) as resp, tempfile.NamedTemporaryFile(suffix='.xlsx', delete=False) as tmp:
                tmp.write(resp.read())
            data = parse_workbook(tmp.name, rel.rsplit('/', 1)[-1])
            os.unlink(tmp.name)
            if len(data['rows']) < 3:
                raise ValueError(f"only {len(data['rows'])} rows")
            js = slug(rel)
            json.dump({'file': rel, 'etag': r['etag'], 'modified': r['modified'], 'rows': data['rows']}, open(os.path.join(OUT, js), 'w'), ensure_ascii=False)
            idx['files'][key] = {
                'etag': r['etag'], 'modified': r['modified'], 'changedAt': datetime.now(timezone.utc).isoformat(), 'json': js,
                'rows': len(data['rows']), 'faculty': 'Architecture', 'program': faculty_part(rel), 'code': data['code'] or squash(rel)[-8:],
                'title': data['title'], 'weekend': data['weekend'], 'groups': data['groups'], 'file': rel.rsplit('/', 1)[-1]
            }
            changed += 1
            print('updated', rel, len(data['rows']), 'rows')
        except Exception as e:  # keep the previous version if a file can't be read
            failed += 1
            print('FAILED', rel, e)
    for key in [k for k in idx['files'] if k.startswith('ARCH:') and k not in keep]:
        del idx['files'][key]
        changed += 1
    if changed:
        idx['checkedAt'] = datetime.now(timezone.utc).isoformat()
        json.dump(idx, open(idx_path, 'w'), ensure_ascii=False, indent=1)
    print(f'architecture: changed {changed}, failed {failed}')


if __name__ == '__main__':
    main()
