---
name: map-import
description: Import files (minimaps, textures, models, sounds…) into a Warcraft III map (.w3m/.w3x archive or map folder) at a given path, and list them in its war3map.imp so the World Editor keeps them on saving. Use when the user asks to add/import/replace a file in a WC3 map.
---

# Import files into a WC3 map

```bash
python3 scripts/map-import/import_files.py "<map .w3m/.w3x or map folder>" \
    "<local file>=<path in the map>" ["<local file>=<path in the map>" ...]
```

e.g. `"…/folder/test-china-circuit.w3m/war3mapMap.blp=minimaps\chinaCircuit165.blp"`. Paths in the map use backslashes (`/` is turned into `\`). Only the Python standard library and `bin/linux/mpqcli` are needed.

What it does:
- backs the map up next to itself (`<map>.bak-<timestamp>`; never removed by the script) and puts it back from it if anything fails;
- writes each file, replacing one already at that path (MPQ paths ignore case);
- adds each path to `war3map.imp` unless it is already listed, as the World Editor and mec-smic-loader (`ImportedFiles.cs`) write it: version 1, a count, then per file a flag byte and a NUL-terminated path - `0x18` and the path without its `war3mapImported\` prefix for files in that folder, `0x1D` and the full path for any other path. A file missing from `war3map.imp` is dropped by the World Editor when it saves the map;
- refuses the map's own files (`war3map.*`, `war3mapMap.blp`, `war3mapSkin.*`…, the list of `ImportedFiles.cs`): they are not imports;
- reads every file and `war3map.imp` back.

Unlike mec-smic-loader, which rebuilds the whole `war3map.imp` from every file of the archive that is not a map file, it only appends: entries the user made in the World Editor are kept as they are.

mpqcli gotchas (0.9.6): `add` names the file after the local file and its `-p` is the folder of the archive, not the name; `extract -f` writes the file under its base name, without its folders; `remove` does not reclaim space, so the archive grows until the World Editor saves it again.

## History

- 2026-10-06: `MEC-marioKart/folder/test-china-circuit.w3m/war3mapMap.blp` → `minimaps\chinaCircuit165.blp` in `1_Test/MEC2.2_base_map_TEST.w3m`.
- 2026-10-06: the same file, same path, in `MEC-marioKart/mariokart.w3m`.
- 2026-10-06 22:53: the same file, same path, in the new version of `MEC-marioKart/mariokart.w3m` from Artus.
