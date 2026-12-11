"""Reads an Architecture-faculty timetable spreadsheet (ROZKŁAD ... .xlsx) and returns rows
in the same shape the app uses for the PDF timetables:

    [day, start, end, group, name, type, dates, teacher, room, zoom, exam]

day:   0-6 (0 = Sunday), dates: "W" whole semester | "F" first half | "S" second half |
       "5.10,12.10,..." explicit dates. Weekend timetables always get explicit dates.
type:  "L" lecture | "a" exercises | "lab" laboratory | "p" project
"""
import datetime
import os
import re
from collections import Counter

import openpyxl

DAYS = {
    'PONIEDZIAŁEK': 1, 'WTOREK': 2, 'ŚRODA': 3, 'CZWARTEK': 4, 'PIĄTEK': 5, 'SOBOTA': 6, 'NIEDZIELA': 0,
}
DAY_ADJ = {  # how the legend names the weekday ("środy ###")
    'poniedział': 1, 'wtork': 2, 'środ': 3, 'srod': 3, 'czwart': 4, 'piąt': 5, 'piat': 5, 'sobot': 6, 'niedziel': 0,
}
MONTHS = {
    'stycz': 1, 'lut': 2, 'mar': 3, 'kwie': 4, 'maj': 5, 'czerw': 6, 'lip': 7, 'sierp': 8,
    'wrze': 9, 'paźdz': 10, 'pazdz': 10, 'listop': 11, 'grud': 12,
}
TYPES = {'w': 'L', 'wykład': 'L', 'ć': 'a', 'c': 'a', 'ćw': 'a', 's': 'a', 'l': 'lab', 'lab': 'lab', 'p': 'p', 'proj': 'p'}
FIRST = re.compile(r"^'{3,}$")
SECOND = re.compile(r'^\+{3,}$')
HALF_SPLIT = '2026-11-25'  # first half: before this date (weekend timetables)


def cell_text(v):
    if v is None:
        return ''
    if isinstance(v, (datetime.time, datetime.datetime)):
        return v.strftime('%H:%M')
    return str(v).replace('\xa0', ' ').strip()


def as_time(v):
    if isinstance(v, datetime.datetime):
        return v.strftime('%H:%M')
    if isinstance(v, datetime.time):
        return v.strftime('%H:%M')
    if isinstance(v, float) and 0 < v < 1:  # Excel fraction of a day
        mins = round(v * 24 * 60)
        return f'{mins // 60:02d}:{mins % 60:02d}'
    s = cell_text(v)
    m = re.match(r'^(\d{1,2})[:.](\d{2})(?::\d{2})?$', s)
    return f'{int(m.group(1)):02d}:{m.group(2)}' if m else None


def day_of(text):
    t = text.upper().strip()
    for name, n in DAYS.items():
        if t == name or t.startswith(name + ' ') or t.startswith(name + ':'):
            return n
    return None


def polish_dates(text):
    """'3 października, 17 października, 5 grudnia 2026' -> ['3.10', '17.10', '5.12']"""
    out = []
    for d, mon in re.findall(r'(\d{1,2})\s+([a-ząćęłńóśźż]+)', text.lower()):
        for key, m in MONTHS.items():
            if mon.startswith(key):
                out.append(f'{int(d)}.{m:02d}')
                break
    return out


def numeric_dates(text):
    """'5.10, 12.10, 23.12.2026, 20.01.2027' -> ['5.10', '12.10', '23.12', '20.01']"""
    return [f'{int(d)}.{int(m):02d}' for d, m in re.findall(r'(?<![\d.])(\d{1,2})\.(\d{1,2})(?:\.\d{4})?', text)]


def zjazd_dates(text):
    """'10 - 11 październik 2026; 24 - 25 październik' -> ['10.10','11.10','24.10','25.10']"""
    out = []
    for d1, d2, mon in re.findall(r'(\d{1,2})\s*[-–]\s*(\d{1,2})\s+([a-ząćęłńóśźż]+)', text.lower()):
        m = next((n for k, n in MONTHS.items() if mon.startswith(k)), None)
        if m:
            out += [f'{d}.{m:02d}' for d in range(int(d1), int(d2) + 1)]
    return out


def weekday(dm):
    y, m, d = (int(x) for x in iso(dm).split('-'))
    return (datetime.date(y, m, d).weekday() + 1) % 7  # 0 = Sunday


PLURAL_DAYS = {'PONIEDZIAŁK': 1, 'WTORK': 2, 'ŚROD': 3, 'CZWARTK': 4, 'PIĄTK': 5, 'SOBOT': 6, 'NIEDZIEL': 0}


def iso(dm):
    d, m = (int(x) for x in dm.split('.'))
    return f'{2026 if m >= 8 else 2027}-{m:02d}-{d:02d}'


def norm_room(s):
    s = s.strip()
    if not s or s.upper() in ('ONLINE', 'SALA'):
        return ''
    m = re.match(r'^s\.?\s*(.+?)\s+([ROA])$', s, re.I)
    if m:
        return f'{m.group(2).upper()} {m.group(1).strip()}'
    return s


def parse_workbook(path, file_name=None):
    wb = openpyxl.load_workbook(path, data_only=True, read_only=True)
    ws = wb.worksheets[0]
    grid = [list(r) for r in ws.iter_rows(values_only=True)]
    texts = [[cell_text(v) for v in r] for r in grid]

    # Header information
    flat = [t for r in texts[:12] for t in r if t]
    title = next((t for t in flat if t.upper().startswith('KIERUNEK')), '')
    weekend = any(re.search(r'NIESTACJONARN|SOBOTNIO', t.upper()) for t in flat)
    zjazdy, half_split = [], HALF_SPLIT
    for i, r in enumerate(texts):
        j = ' '.join(t for t in r if t)
        if re.search(r'terminy zjazd', j, re.I) and not re.search(r'dodatkowe', j, re.I):
            zjazdy += zjazd_dates(j)
            for k in range(i + 1, min(i + 4, len(texts))):
                nxt = ' '.join(t for t in texts[k] if t)
                if re.search(r'sesja|SOBOTA|NIEDZIELA', nxt, re.I) or any(as_time(v) for v in grid[k]):
                    break
                zjazdy += zjazd_dates(nxt)
        m = re.search(r'sobota\s*-\s*od\s+(.+?)\s+do\s+(.+?)\s*(?:\||$)', j, re.I)
        if m:
            end = (numeric_dates(m.group(2)) or polish_dates(m.group(2)))
            if end:
                y, mo, d = (int(x) for x in iso(end[0]).split('-'))
                half_split = (datetime.date(y, mo, d) + datetime.timedelta(days=1)).isoformat()
    zjazdy = list(dict.fromkeys(zjazdy))

    # Legend: "środy ### | 7.10, 21.10, ..."  (alternating weeks per weekday)
    marker_dates = {}
    for r in texts:
        joined = ' | '.join(t for t in r if t)
        m = re.search(r'([a-ząćęłńóśźż]+)\s*:?\s*(#{3}|\*{3})\s*[|:]?\s*(.*)$', joined, re.I)
        if m:
            word = m.group(1).lower()
            dow = next((n for k, n in DAY_ADJ.items() if word.startswith(k)), None)
            dates = numeric_dates(m.group(3))
            if dow is not None and dates:
                marker_dates[(dow, m.group(2))] = dates

    rows = []
    day = None
    block_dates = []      # weekend: dates of the current day block
    collecting = False    # weekend: date lines may continue on the following rows
    for raw, txt in zip(grid, texts):
        # Is there a day header in this row?
        hdr = None
        for i, t in enumerate(txt[:8]):
            if t and day_of(t) is not None:
                hdr = (i, day_of(t))
                break
        times = [i for i, v in enumerate(raw) if as_time(v)]
        if hdr is not None and not (len(times) >= 2 and times[0] > hdr[0]):
            day = hdr[1]
            rest = ' '.join(txt[hdr[0] + 1:])
            block_dates = polish_dates(rest) + numeric_dates(rest)
            if weekend and not block_dates:
                block_dates = [d for d in zjazdy if weekday(d) == day]
            collecting = True
            continue
        if len(times) < 2 or times[1] != times[0] + 1:
            j = ' '.join(t for t in txt if t)
            if not weekend or not j or re.search(r'sesja|terminy zjazd|\bod\b.+\bdo\b|OZNACZENIA|Uwaga', j, re.I):
                continue
            found = polish_dates(j) + numeric_dates(j)
            if collecting and found and not re.search(r'dodatkowe', j, re.I):
                block_dates += found
                continue
            if re.search(r'dodatkowe|terminy', j, re.I):
                plural = next((n for k, n in PLURAL_DAYS.items() if k in j.upper()), None)
                if found:
                    block_dates, day = found, weekday(found[0])
                elif plural is not None:
                    block_dates, day = [], plural
                collecting = False
            continue
        collecting = False
        if day is None:
            continue
        s = times[0]
        get = lambda k: txt[s + k] if s + k < len(txt) else ''
        start, end = as_time(raw[s]), as_time(raw[s + 1])
        group = re.sub(r'\s+', ' ', get(2))
        name = re.sub(r'\s+', ' ', get(3))
        if not group or not name:
            continue
        typ = TYPES.get(get(4).lower().strip('. '), 'L')
        marker = get(5)
        teacher = ' '.join(x for x in (get(6), get(7), get(8)) if x)
        teacher = re.sub(r'\s+', ' ', teacher)
        zoom = next((t for t in txt if t.startswith('https://')), '')
        room = '' if zoom else norm_room(get(9))
        exam = any(t.strip().upper() == 'E' for t in txt[s + 10:s + 13])

        row_day = None
        explicit = numeric_dates(marker)
        if weekend:
            base = block_dates
            if explicit:
                dates = explicit
            elif FIRST.match(marker):
                dates = [d for d in base if iso(d) < half_split]
            elif SECOND.match(marker):
                dates = [d for d in base if iso(d) >= half_split]
            else:
                dates = base
            spec = ','.join(dict.fromkeys(dates))
            if dates:
                days = {weekday(d) for d in dates}
                if len(days) == 1:
                    row_day = days.pop()
        else:
            if explicit:
                spec = ','.join(explicit)
            elif FIRST.match(marker):
                spec = 'F'
            elif SECOND.match(marker):
                spec = 'S'
            elif marker in ('###', '***') and (day, marker) in marker_dates:
                spec = ','.join(marker_dates[(day, marker)])
            else:
                spec = 'W'
        if not spec:
            continue
        rows.append([row_day if row_day is not None else day, start, end, group, name, typ, spec, teacher, room, zoom, exam])

    # Plan code from the first two columns (e.g. "DA" + "I" -> "DA I")
    pairs = Counter(f'{r[0]} {r[1]}' for r in texts if len(r) > 1 and re.fullmatch(r'[A-Z]{1,4}', r[0] or '') and re.fullmatch(r'[IVX]{1,4}', r[1] or ''))
    code = pairs.most_common(1)[0][0] if pairs else ''
    fm = re.search(r'([A-Z]{1,4}M?\s?[IVX]{1,4})(?:\s+aktualizacja)?\.xlsx$', file_name or os.path.basename(path), re.I)
    if fm:
        code = re.sub(r'^([A-Z]+?)(M?)\s?([IVX]+)$', lambda m: f'{m.group(1)}{m.group(2)} {m.group(3)}', fm.group(1).upper())
    for r in rows:
        r[3] = ', '.join(split_groups(r[3]))
    key = squash(code)
    seen = {}
    for r in rows:
        for g in split_groups(r[3]):
            k = squash(g)
            if k.startswith(key) and (k not in seen or ' ' in g and ' ' not in seen[k]):
                seen[k] = g
    groups = sorted(seen.values(), key=lambda g: (len(squash(g)), g))
    return {'code': code, 'title': title, 'weekend': weekend, 'rows': rows, 'groups': groups}


def squash(s):
    return re.sub(r'[\s.\-]+', '', s).upper()


def split_groups(text):
    """'ZB I - 01a, 02a' -> ['ZB I - 01a', 'ZB I - 02a'];  'ZB V -01a-01b' -> ['ZB V - 01a', 'ZB V - 01b']"""
    out, base = [], None
    for part in re.split(r'[,+]', text):
        p = part.strip()
        if not p:
            continue
        if base and re.fullmatch(r'\d+[a-z]?(?:\s*[.\-]\s*\d+[a-z]?)*', p, re.I):
            out += [f'{base} - {q}' for q in re.findall(r'\d+[a-z]?', p, re.I)]
            continue
        m = re.match(r'^(.*?[A-Z].*?)\s*-?\s*(\d+\s*[a-z]?)((?:\s*[.\-]\s*\d+[a-z]?)*)$', p, re.I)
        if m:
            base = m.group(1).strip(' -')
            out.append(f'{base} - {m.group(2).replace(" ", "")}')
            out += [f'{base} - {q}' for q in re.findall(r'\d+[a-z]?', m.group(3), re.I)]
        else:
            base = p
            out.append(p)
    return list(dict.fromkeys(out))


if __name__ == '__main__':
    import json
    import sys
    print(json.dumps(parse_workbook(sys.argv[1]), ensure_ascii=False)[:2000])
