#!/usr/bin/env python3
"""
Turns a circuit drawing (an F1-style track map: a dark track with a coloured centre line) into whole-map global
TerrainSaves of a MEC map, written into its game data (the setGameData trigger of war3map.lua and war3map.wct).

    python circuit_terrain_save.py <image> <map .w3m/.w3x file or folder> --save <label>:<width in tiles> [--save ...]

Each --save paints the circuit so that its bounding box is <width in tiles> wide, centred on the playable area:
the whole map in --base (death grass by default), the track in --path (slide by default), --path-width tiles wide.
A save with the same label is replaced. The map is backed up next to itself first (<map>.bak-<timestamp>).
--dry-run writes only the previews (<out>/<label>.png) and the statistics, the map is left untouched.

See .claude/skills/circuit-terrain-save/SKILL.md.
"""
import argparse
import datetime
import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile

import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
from skimage.morphology import closing, dilation, disk, remove_small_holes, skeletonize

TILE = 128
MPQCLI = os.path.join(os.path.dirname(__file__), '..', '..', 'bin', 'linux', 'mpqcli')

# I2CustomBase64String (src/core/01_libraries/Functions_on_numbers.ts)
CUSTOM_BASE64 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_'

GAME_DATA_CALL = b'MEC_core.setGameData('
GAME_DATA_TRIGGER_START = b'function setGameData()'


# ---------------------------------------------------------------- image -> centre line


def centre_line_pixels(image_path, preview_path=None):
    """(x, y) pixels of the circuit's centre line, y downwards. The track is the dark pixels; its centre line the
    saturated ones (whatever their colour: sectors, DRS dots, speed trap) lying on it. The gaps in the line (labels,
    dots) are closed, and the skeleton of the biggest piece, cut of its spurs, is the centre line."""
    im = np.array(Image.open(image_path).convert('RGBA')).astype(int)
    rgb, alpha = im[..., :3], im[..., 3]
    dark = (alpha > 128) & (rgb.max(axis=2) < 60)
    saturated = (alpha > 128) & ((rgb.max(axis=2) - rgb.min(axis=2)) > 80)

    line = saturated & dilation(dark, disk(2))
    line = closing(line, disk(7))
    line = remove_small_holes(line, max_size=400)
    labels, n = ndi.label(line, structure=np.ones((3, 3)))
    if n == 0:
        raise SystemExit('No centre line found in the image (saturated pixels on a dark track)')
    sizes = ndi.sum(line, labels, range(1, n + 1))
    line = labels == (np.argmax(sizes) + 1)

    skeleton = prune(skeletonize(line), 60)
    if preview_path:
        out = np.where(skeleton[..., None], [255, 0, 0], np.where(dark[..., None], [60, 60, 60], [0, 0, 0]))
        Image.fromarray(out.astype(np.uint8)).save(preview_path)

    ys, xs = np.nonzero(skeleton)
    return np.column_stack([xs, ys]).astype(float), skeleton


def prune(skeleton, iterations):
    """Removes the end pixels `iterations` times: spurs go, a closed loop stays."""
    skeleton = skeleton.copy()
    kernel = np.ones((3, 3))
    for _ in range(iterations):
        neighbours = ndi.convolve(skeleton.astype(int), kernel, mode='constant') - skeleton
        ends = skeleton & (neighbours <= 1)
        if not ends.any():
            break
        skeleton[ends] = False
    return skeleton


def skeleton_length(skeleton):
    """Length in pixels of an 8-connected skeleton (a diagonal step counts √2 unless an L of two steps covers it)."""
    s = skeleton.astype(bool)
    h = (s[:, :-1] & s[:, 1:]).sum() + (s[:-1, :] & s[1:, :]).sum()
    d1 = s[:-1, :-1] & s[1:, 1:] & ~s[:-1, 1:] & ~s[1:, :-1]
    d2 = s[:-1, 1:] & s[1:, :-1] & ~s[:-1, :-1] & ~s[1:, 1:]
    return float(h + (d1.sum() + d2.sum()) * 2 ** 0.5)


# ---------------------------------------------------------------- map files


def read_w3e_grid(w3e):
    """(width, height, originX, originY) of the tilepoint grid, the one a whole-map TerrainSave captures."""
    p = 4 + 4 + 1 + 4
    n, = struct.unpack_from('<i', w3e, p)
    p += 4 + 4 * n
    n, = struct.unpack_from('<i', w3e, p)
    p += 4 + 4 * n
    width, height = struct.unpack_from('<ii', w3e, p)
    origin_x, origin_y = struct.unpack_from('<ff', w3e, p + 8)
    return width, height, int(origin_x), int(origin_y)


def read_camera_bounds(w3i):
    """(minX, maxX, minY, maxY) of the camera bounds in war3map.w3i, or None if its format is unknown."""
    version, = struct.unpack_from('<i', w3i, 0)
    p = 12 + (16 if version >= 28 else 0)
    try:
        for _ in range(4):  # name, author, description, suggested players
            p = w3i.index(b'\0', p) + 1
        cam = struct.unpack_from('<8f', w3i, p)
    except (ValueError, struct.error):
        return None
    xs, ys = cam[0::2], cam[1::2]
    return min(xs), max(xs), min(ys), max(ys)


def find_game_data_literal(content):
    """(start, end) of the JSON string literal given to MEC_core.setGameData(...) in a war3map.lua/.wct."""
    start = content.index(GAME_DATA_CALL) + len(GAME_DATA_CALL)
    if content[start:start + 1] != b'"':
        raise SystemExit('setGameData is not given a string literal')
    i = start + 1
    while True:
        c = content[i:i + 1]
        if c == b'\\':
            i += 2
        elif c == b'"':
            return start, i + 1
        elif c == b'':
            raise SystemExit('Unterminated setGameData string')
        else:
            i += 1


def decode_game_data(content):
    start, end = find_game_data_literal(content)
    # the literal is a JSON-encoded string (mec-smic-loader serialises the game data JSON twice)
    return json.loads(json.loads(content[start:end].decode('utf-8'))), (start, end)


def encode_game_data(game_data):
    inner = json.dumps(game_data, ensure_ascii=False, separators=(',', ':'))
    return json.dumps(inner, ensure_ascii=False).encode('utf-8')


def patch_lua(lua, literal):
    start, end = find_game_data_literal(lua)
    return lua[:start] + literal + lua[end:]


def patch_wct(wct, literal):
    """Replaces the literal in the setGameData custom text trigger, and its length (text + NUL) before it."""
    text_start = wct.index(GAME_DATA_TRIGGER_START)
    length, = struct.unpack_from('<I', wct, text_start - 4)
    text_end = text_start + length - 1
    if wct[text_end:text_end + 1] != b'\0':
        raise SystemExit('war3map.wct: the setGameData trigger length does not match its text')
    text = wct[text_start:text_end]
    start, end = find_game_data_literal(text)
    new_text = text[:start] + literal + text[end:]
    return wct[:text_start - 4] + struct.pack('<I', len(new_text) + 1) + new_text + wct[text_end:]


def mpq(*args):
    result = subprocess.run([MPQCLI, *args], capture_output=True, text=True)
    if result.returncode != 0 or result.stderr.strip():
        raise SystemExit(f'mpqcli {" ".join(args)} failed: {result.stderr or result.stdout}')
    return result.stdout


class MapFiles:
    """A map as a .w3m/.w3x archive or as a folder."""

    def __init__(self, path):
        self.path = path
        self.is_folder = os.path.isdir(path)
        self.tmp = tempfile.mkdtemp(prefix='circuit-terrain-save-')

    def read(self, name):
        if self.is_folder:
            with open(os.path.join(self.path, name), 'rb') as f:
                return f.read()
        out = tempfile.mkdtemp(dir=self.tmp)
        mpq('extract', '-f', name, self.path, '-o', out)
        with open(os.path.join(out, name), 'rb') as f:
            return f.read()

    def write(self, name, content):
        if self.is_folder:
            with open(os.path.join(self.path, name), 'wb') as f:
                f.write(content)
            return
        # mpqcli add names the file in the archive after the local file (its -p is a folder of the archive)
        local = os.path.join(self.tmp, 'new', name)
        os.makedirs(os.path.dirname(local), exist_ok=True)
        with open(local, 'wb') as f:
            f.write(content)
        mpq('remove', name, self.path)
        mpq('add', local, self.path)

    def backup(self):
        stamp = datetime.datetime.now().strftime('%Y%m%d-%H%M%S')
        backup = f'{self.path}.bak-{stamp}'
        # two runs in the same second must not write over the first backup
        n = 1
        while os.path.exists(backup):
            n += 1
            backup = f'{self.path}.bak-{stamp}-{n}'
        (shutil.copytree if self.is_folder else shutil.copy2)(self.path, backup)
        return backup


# ---------------------------------------------------------------- circuit -> terrain grid


def paint(points_px, target_width_tiles, path_width_tiles, grid, centre, base_index, path_index):
    """Indices of the terrains of the grid (row 0 = south): the circuit scaled so that its painted bounding box is
    target_width_tiles wide, centred on `centre` (world coordinates). A tilepoint is on the track when it is at most
    (path_width - 1) / 2 tiles from the centre line - path_width tilepoints across a straight one."""
    width, height, origin_x, origin_y = grid
    radius = (path_width_tiles - 1) / 2
    min_px, max_px = points_px.min(axis=0), points_px.max(axis=0)
    px_per_tile = (max_px[0] - min_px[0]) / (target_width_tiles - 2 * radius - 1)

    centre_px = (min_px + max_px) / 2
    # world tile coordinates of the centre line, y upwards
    centre_col = (centre[0] - origin_x) / TILE
    centre_row = (centre[1] - origin_y) / TILE
    cols = centre_col + (points_px[:, 0] - centre_px[0]) / px_per_tile
    rows = centre_row - (points_px[:, 1] - centre_px[1]) / px_per_tile

    grid_cols, grid_rows = np.meshgrid(np.arange(width), np.arange(height))
    distances, _ = cKDTree(np.column_stack([cols, rows])).query(
        np.column_stack([grid_cols.ravel(), grid_rows.ravel()]), distance_upper_bound=radius + 0.01
    )
    on_track = np.isfinite(distances)
    terrain = np.where(on_track, path_index, base_index).astype(int)

    track_rows, track_cols = np.divmod(np.nonzero(on_track)[0], width)
    return terrain, px_per_tile, (track_cols.min(), track_cols.max(), track_rows.min(), track_rows.max())


def terrain_save_json(label, grid, terrain, terrains_used):
    width, height, origin_x, origin_y = grid
    return {
        'label': label,
        'level': None,
        'zone': None,
        'originX': origin_x,
        'originY': origin_y,
        'width': width,
        'height': height,
        'terrainsUsed': terrains_used,
        'capturedTerrain': ''.join(CUSTOM_BASE64[i] for i in terrain),
        'events': [],
    }


def preview(path, terrain, width, height):
    colours = np.array([[60, 140, 40], [140, 100, 60]], dtype=np.uint8)
    image = colours[terrain.reshape(height, width)[::-1]]
    Image.fromarray(image).resize((width * 3, height * 3), Image.NEAREST).save(path)


# ---------------------------------------------------------------- main


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('image')
    parser.add_argument('map')
    parser.add_argument('--save', action='append', required=True, metavar='LABEL:WIDTH',
                        help='a global TerrainSave: its label and the width of the circuit in tiles')
    parser.add_argument('--base', default='Adrg', help='terrain of the whole map (default Adrg)')
    parser.add_argument('--path', default='Ldrt', help='terrain of the track (default Ldrt)')
    parser.add_argument('--path-width', type=int, default=5, help='width of the track in tiles (default 5)')
    parser.add_argument('--out', default='.', help='folder of the previews')
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()

    saves = []
    for save in args.save:
        label, _, size = save.rpartition(':')
        if not label or not size.isdigit():
            parser.error(f'--save {save}: expected LABEL:WIDTH')
        saves.append((label, int(size)))

    os.makedirs(args.out, exist_ok=True)
    points, skeleton = centre_line_pixels(args.image, os.path.join(args.out, 'centre-line.png'))
    line_length_px = skeleton_length(skeleton)

    map_files = MapFiles(args.map)
    grid = read_w3e_grid(map_files.read('war3map.w3e'))
    width, height, origin_x, origin_y = grid
    bounds = read_camera_bounds(map_files.read('war3map.w3i'))
    if bounds is None:
        bounds = (origin_x, origin_x + (width - 1) * TILE, origin_y, origin_y + (height - 1) * TILE)
    centre = ((bounds[0] + bounds[1]) / 2, (bounds[2] + bounds[3]) / 2)

    lua = map_files.read('war3map.lua')
    wct = map_files.read('war3map.wct')
    game_data, _ = decode_game_data(lua)
    wct_game_data, _ = decode_game_data(wct)
    if wct_game_data != game_data:
        print('WARNING: war3map.wct and war3map.lua hold different game data; war3map.lua\'s is kept', file=sys.stderr)

    terrain_types = {t['terrainTypeId'] for t in game_data.get('terrainTypesMec', [])}
    for terrain_type in (args.base, args.path):
        if terrain_type not in terrain_types:
            raise SystemExit(f'Terrain {terrain_type} is not a MEC terrain type of this map ({sorted(terrain_types)})')

    terrain_saves = game_data.setdefault('terrainSaves', [])
    for label, size in saves:
        terrain, px_per_tile, (c0, c1, r0, r1) = paint(points, size, args.path_width, grid, centre, 0, 1)
        terrain_save = terrain_save_json(label, grid, terrain, [args.base, args.path])
        preview(os.path.join(args.out, f'{label}.png'), terrain, width, height)

        x0, x1 = origin_x + c0 * TILE, origin_x + c1 * TILE
        y0, y1 = origin_y + r0 * TILE, origin_y + r1 * TILE
        inside = bounds[0] <= x0 and x1 <= bounds[1] and bounds[2] <= y0 and y1 <= bounds[3]
        print(f'{label}: {c1 - c0 + 1}x{r1 - r0 + 1} tiles, x {x0}..{x1}, y {y0}..{y1}, '
              f'centre line ~{line_length_px / px_per_tile:.0f} tiles, {int(terrain.sum())} track tilepoints'
              + ('' if inside else '  WARNING: outside the camera bounds'))

        terrain_saves[:] = [t for t in terrain_saves if t.get('label') != label]
        terrain_saves.append(terrain_save)

    if args.dry_run:
        print('Dry run: map left untouched')
        return

    literal = encode_game_data(game_data)
    backup = map_files.backup()
    try:
        map_files.write('war3map.lua', patch_lua(lua, literal))
        map_files.write('war3map.wct', patch_wct(wct, literal))

        # read back what was written
        if decode_game_data(map_files.read('war3map.lua'))[0] != game_data or \
                decode_game_data(map_files.read('war3map.wct'))[0] != game_data:
            raise SystemExit('The game data read back differs from the one written')
    except BaseException:
        # the map is put back as it was; the backup is kept
        if map_files.is_folder:
            shutil.copytree(backup, map_files.path, dirs_exist_ok=True)
        else:
            shutil.copy2(backup, map_files.path)
        print(f'Failed: map restored from its backup {backup}', file=sys.stderr)
        raise
    print(f'Map patched (war3map.lua, war3map.wct); backup: {backup}')
    shutil.rmtree(map_files.tmp, ignore_errors=True)


if __name__ == '__main__':
    main()
