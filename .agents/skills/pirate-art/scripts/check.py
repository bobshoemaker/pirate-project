"""Check built game assets from the repository root. Requires Pillow."""
import argparse
import json
from math import ceil
from pathlib import Path

from PIL import Image


def manifest(path):
    return json.loads(path.read_text().split('export default ')[-1].strip().rstrip(';'))


def image(path, size):
    with Image.open(path) as im:
        im.load()
        if im.size != size:
            raise ValueError(f'{path} is {im.size}, expected {size}')
        if not im.convert('RGBA').getchannel('A').getbbox():
            raise ValueError(f'{path} is invisible')


def check(base, entry, name, views):
    n = entry['count']
    cols = entry.get('cols', n)
    w, h = entry['w'], entry['h']
    if min(n, cols, w, h, entry.get('res', 1)) <= 0:
        raise ValueError('nonpositive stack dimensions')
    size = (cols * w, ceil(n / cols) * h)
    if entry['file'] == entry['normals']:
        raise ValueError('expected a separate normal map')
    for key in ('file', 'normals'):
        image(base / entry[key], size)
    if 'tags' in entry:
        # Tag maps store kind in red, value in green. Alpha is opaque even on empty texels.
        path = base / entry['tags']
        image(path, size)
        with Image.open(path) as tags:
            if not tags.convert('RGB').getchannel('R').getbbox():
                raise ValueError(f'{path} has no tagged voxels')
    if views is not None:
        for key, suffix in [('flat', ''), ('turned', '-turned')]:
            width, height, foot, x, y, bw, bh = views[name][key]
            # Ground depth is measured before cropping and can exceed image height.
            if not (foot > 0 and min(x, y) >= 0 and min(bw, bh) > 0
                    and x + bw <= width and y + bh <= height):
                raise ValueError(f'invalid {key} icon bounds')
            image(Path('assets/inventory') / f'{name}{suffix}.png', (width, height))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('family', choices=['world', 'supplies', 'equipment'])
    parser.add_argument('names', nargs='+', help='Exact manifest keys')
    args = parser.parse_args()
    world = args.family == 'world'
    base = Path('.') if world else Path('assets') / args.family
    data = manifest(Path('assets/manifest.js') if world else base / 'manifest.json')
    views = None if world else manifest(Path('assets/inventory/views.js'))
    failed = False
    requested = dict.fromkeys(args.names)
    if world:
        for key, entry in data.items():
            if any(entry.get(field) in args.names for field in ('parent', 'fitOf', 'rigOf')):
                requested[key] = None
    for name in requested:
        try:
            check(base, data[name], name, views)
            print('OK', name)
        except (KeyError, ValueError, OSError, TypeError) as error:
            print('FAIL', name, repr(error))
            failed = True
    raise SystemExit(int(failed))
