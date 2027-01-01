"""Pack camera points from the pinned SpeedCAM hybrid v1 release for M Sport.
Format references: github.com/skalitov-bit/bmwcaminfo (hybrid-catalog.js,
notification-types.js). Only normalized points are used, not path or audio data.
"""
import json
from pathlib import Path
import struct
import zlib

TAG = 'db-1798715412-1a5902086af3'
URL = 'https://github.com/skalitov-bit/speedcam-db/releases/download/' + TAG + '/'
ASSETS = [
    dict(file='hybrid-' + kind + '-v1.bin', url=URL + 'hybrid-' + kind + '-v1.bin', sha256=digest)
    for kind, digest in [
        ('index', '4836e5a5d98b983ca0c9900748df73246ee3eba274787e5356c28a8c10ba91db'),
        ('records', '2ef51b4ba992f0b463a37d24a4aa079d274a1dd5649c4a1d983e9a24579432cc')
    ]
]
# Stable numeric values, shared with speedcam.js. Keep stop-line distinct
# from a STOP sign. Do not equate paid parking, dummies or tolls with cameras.
SPEED, STOP, RED, SECTION, LANE, CONTROL, MOBILE = range(1, 8)
TYPES = {
    'e15': SPEED, 'e192': SPEED, 'e68': STOP, 'e194': RED, 'e227': SECTION,
    'e16': LANE, 'e156': CONTROL, 'e199': MOBILE,
    'm1': SPEED, 'm2': SPEED, 'm3': RED, 'm4': SECTION, 'm5': MOBILE,
    'm6': MOBILE, 'm7': CONTROL, 'm8': CONTROL, 'm9': CONTROL,
    'm11': LANE, 'm13': CONTROL
}


def compile_points(index, data):
    magic, version, stride, blocks, total, extra = struct.unpack_from('<8sHHIII', index)
    if (magic, version, stride) != (b'BHYIDX1\0', 1, 52) or 24 + blocks*28 + extra != len(index):
        raise ValueError('Unsupported SpeedCAM index')
    meta = json.loads(index[24 + blocks*28:])
    if meta['controlLayout'] != 'tail-u32-le-v1':
        raise ValueError('Unknown SpeedCAM controls')
    cells = {}
    seen = end = 0
    for block in range(blocks):
        start, length, size, count = struct.unpack_from('<IIIH', index, 28 + block*28)
        if start != end or not (1 <= count <= 256 and count*56 <= size <= 262144):
            raise ValueError('Invalid SpeedCAM block')
        end = start + length
        raw = zlib.decompress(data[start:end])
        if len(raw) != size:
            raise ValueError('Invalid SpeedCAM record size')
        seen += count
        for i in range(count):
            lat, lon, code, flags, limit, direction, heading = struct.unpack_from('<ii4xHxBHBxH', raw, i*stride)
            key = ('e' if flags & 1 else 'm') + str(code)
            kind = TYPES.get(key)
            if not kind or meta['types'][key][2] not in ('fixed', 'mobile'):
                continue
            if direction not in (0, 1, 2) or (direction and heading >= 36000):
                continue
            if abs(lat) > 900000000 or abs(lon) > 1800000000 or not (lat or lon):
                continue
            controls, = struct.unpack_from('<I', raw, size - (count-i)*4)
            if kind == CONTROL:
                if controls & 512:
                    kind = RED
                elif controls & 256:
                    kind = STOP
                elif controls & 16:
                    kind = LANE
            if limit < 5 or limit > 250:
                limit = 0
            cell = (lat // 500000 + 1800)*7201 + lon // 500000 + 3600
            row = struct.pack('<iiHBB', lat, lon, heading if direction else 0, kind | (direction << 4), limit)
            cells.setdefault(cell, set()).add(row)
    if seen != total or end != len(data) or not cells:
        raise ValueError('Incomplete SpeedCAM input')
    directory, points = bytearray(), bytearray()
    for cell in sorted(cells):
        directory.extend(struct.pack('<II', cell, len(points)//12))
        for row in sorted(cells[cell]):
            points.extend(row)
    header = struct.pack('<8sIII', b'TSCAM01\0', 20261231, len(cells), len(points)//12)
    return header + directory + points


def build(dist, target, fetch_assets):
    cache = Path(dist) / 'speedcam-cache' / TAG
    cache.mkdir(parents=True, exist_ok=True)
    fetch_assets(str(cache), ASSETS)
    data = compile_points(*[(cache / entry['file']).read_bytes() for entry in ASSETS])
    count, = struct.unpack_from('<I', data, 16)
    print('  SpeedCAM ' + TAG + ': ' + str(count) + ' offline camera points')
    Path(target).write_bytes(data)
