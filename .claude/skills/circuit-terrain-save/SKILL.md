---
name: circuit-terrain-save
description: Turn a circuit drawing (an F1-style track map image) into whole-map global TerrainSaves written into a MEC map's game data (setGameData in war3map.lua and war3map.wct). Use when the user asks to add a circuit/track from an image to a map (e.g. mariokart) as terrain saves, or to check whether a circuit fits a map.
---

# Circuit image → global TerrainSaves

The script `scripts/circuit-terrain-save/circuit_terrain_save.py` does the whole job: it reads the circuit from the image, paints it on the map's tilepoint grid and adds one global, whole-map TerrainSave per size to the map's game data. The map's `war3map.w3e` is left alone: the circuit only exists in the game when a save is loaded (`-loadTerrain <label>`, or a TerrainSave event).

## Run it

```bash
S=<scratchpad>
python3 -m venv $S/venv && $S/venv/bin/pip install -q -r scripts/circuit-terrain-save/requirements.txt
$S/venv/bin/python scripts/circuit-terrain-save/circuit_terrain_save.py <image.png> "<map.w3m, .w3x or map folder>" \
    --save chinaCircuit165:165 --save chinaCircuit190:190 --out $S/preview --dry-run
```

- `--save <label>:<width>`: one global TerrainSave; `<width>` is the width in tiles of the painted circuit (its height follows the image). It is centred on the camera bounds of `war3map.w3i`. A save with the same label is replaced, other saves are kept.
- `--base` (default `Adrg`) is put on the whole map, `--path` (default `Ldrt`) on the track, `--path-width` (default 5) tilepoints across a straight. Both must be MEC terrain types of the map (`terrainTypesMec`). Read the map's own terrain types first: on mariokart, `Adrg` is the death grass and `Ldrt` the slide.
- Always `--dry-run` first and look at `$S/preview/<label>.png` (the grid, north up) and `centre-line.png` (the centre line found in the image, in red on the track): the circuit must be one closed loop, and the tight spots (hairpins, spirals, parallel sections) must keep at least a tilepoint of `--base` between two parts of the track. Then run again without `--dry-run`.
- It prints, per save, the size, the world bounds, the centre-line length in tiles, and warns when the circuit leaves the camera bounds.

Without `--dry-run`, it backs up the map next to itself (`<map>.bak-<timestamp>`, never removed by the script), replaces the string given to `MEC_core.setGameData(...)` in `war3map.lua` and in the `setGameData` custom text trigger of `war3map.wct` (with that trigger's length), reads both back, and puts the backup back if anything fails. A `.w3m`/`.w3x` is patched in place with `bin/linux/mpqcli` (`remove` then `add`): the archive grows by the old files' size until the World Editor saves it again.

## What the image must look like

The script expects an F1-style track map: a dark track (RGB all < 60) with a saturated centre line on it (any colour: sectors, DRS points, speed trap). Labels and dots on the line are bridged (closing of 7 px); spurs shorter than 60 px are pruned (the turn number badges). The scale comes from `<width>`, not from the drawn track width.

`--style dark-track` reads another style: a thick dark track without a centre line (dark edges, grey inside, like the Charade drawing). The pixels darker than 140 make the track; an opening of 3 px drops the thinner lines (pit lane) and the labels; the skeleton's gaps (a flag pole drawn across the track) are bridged between two ends at most 40 px apart that are not close along the skeleton (two spurs of the flag).

If yet another drawing style is given (a light track…), adapt `centre_line_pixels()` or `dark_track_pixels()` rather than drawing by hand, and check `centre-line.png`.

`--separate`: where two parts of the track are drawn touching (a hairpin whose sides merge on the grid, a shortcut), it walks the centre line in order (`loop_order()`: at a crossing, into the piece next to the one it came from, never the opposite one) and moves apart, on the grid, the points closer than `--path-width + 1` tiles while far from each other along the line (`separate_parts()`), so that a tilepoint of `--base` lies between them. Check the tight spot on `<label>.png`.

## The data written

Each save is the format `TerrainSave.toJson()` writes and `TerrainSaveArray.newFromJson()` reads (`src/core/04_STRUCTURES/TerrainSave/`): `level: null`, `zone: null` (whole map), `originX/originY/width/height` of the tilepoint grid of `war3map.w3e` (241×241 from -15360 on mariokart, like its `barcelona` save), `terrainsUsed: [base, path]` and `capturedTerrain`, one `I2CustomBase64String` character per tilepoint (`0` base, `1` path), rows from the south: the plain format, which `decodeTerrainTiles` (`src/core/01_libraries/TerrainTilesString.ts`) still reads, MEC itself writing it shortened (`+<count><tile>`, `^<count>`, `:<tiles>`).

## History

- 2026-10-06, mariokart (`MEC-marioKart/mariokart.w3m`), Shanghai circuit image: `chinaCircuit165` (164×107 tiles, centre line ~684 tiles) and `chinaCircuit190` (189×123, ~791), next to `barcelona` (~460 tiles). Tightest spot: inside the 01-03 spiral at 165, one death tilepoint between the two parts of the track.
- 2026-10-06 22:53: the same two saves on the new version of the map from Artus.
- 2026-10-19, mariokart, Charade drawing (Lotus On Track, no centre line): `charade165` (165×93 tiles, centre line ~559 tiles) and `charade190` (189×107, ~647), with `--style dark-track --separate`. The pit lane is left out; the Marlboro hairpin, drawn with its sides touching, gets one death tilepoint between them.
