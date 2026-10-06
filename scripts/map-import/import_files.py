#!/usr/bin/env python3
"""
Imports files into a Warcraft III map (.w3m/.w3x archive or map folder) and lists them in its war3map.imp, so that the
World Editor keeps them when it saves the map.

    python import_files.py <map> <local file>=<path in the map> [<local file>=<path in the map> ...]

e.g.  python import_files.py MyMap.w3m "war3mapMap.blp=minimaps\\chinaCircuit165.blp"

A file already at that path in the map is replaced. The map is backed up next to itself first (<map>.bak-<timestamp>)
and put back from it if anything fails. See .claude/skills/map-import/SKILL.md.
"""
import datetime
import os
import shutil
import struct
import subprocess
import sys
import tempfile

MPQCLI = os.path.join(os.path.dirname(__file__), '..', '..', 'bin', 'linux', 'mpqcli')
IMP = 'war3map.imp'
IMPORTED_FOLDER = 'war3mapImported\\'

# war3map.imp flags, as the World Editor writes them (and mec-smic-loader's ImportedFiles.cs)
FLAG_IN_IMPORTED_FOLDER = 0x18  # path given without its "war3mapImported\" prefix
FLAG_CUSTOM_PATH = 0x1D

# the map's own files, never listed in war3map.imp (mec-smic-loader's ImportedFiles.cs)
BASE_MAP_FILES = {name.lower() for name in (
    'war3map.doo', 'war3map.imp', 'war3map.lua', 'war3map.j', 'war3map.mmp', 'war3map.shd', 'war3map.w3a',
    'war3map.w3b', 'war3map.w3c', 'war3map.w3e', 'war3map.w3h', 'war3map.w3i', 'war3map.w3r', 'war3map.w3s',
    'war3map.w3t', 'war3map.w3u', 'war3map.wct', 'war3map.wpm', 'war3map.wtg', 'war3map.wts', 'war3mapMap.blp',
    'war3mapMisc.txt', 'war3mapSkin.txt', 'war3mapSkin.w3a', 'war3mapSkin.w3b', 'war3mapSkin.w3h',
    'war3mapSkin.w3t', 'war3mapSkin.w3u', 'war3mapUnits.doo', 'conversation.json',
)}


def mpq(*args):
    result = subprocess.run([MPQCLI, *args], capture_output=True, text=True)
    if result.returncode != 0 or result.stderr.strip():
        raise RuntimeError(f'mpqcli {" ".join(args)} failed: {result.stderr or result.stdout}')
    return result.stdout


class MapFiles:
    """A map as a .w3m/.w3x archive or as a folder. Paths in the map use backslashes."""

    def __init__(self, path):
        self.path = path
        self.is_folder = os.path.isdir(path)
        self.tmp = tempfile.mkdtemp(prefix='map-import-')

    def _folder_path(self, name):
        return os.path.join(self.path, *name.split('\\'))

    def list(self):
        if self.is_folder:
            return [os.path.relpath(os.path.join(root, f), self.path).replace(os.sep, '\\')
                    for root, _, files in os.walk(self.path) for f in files]
        return [line.strip() for line in mpq('list', self.path).splitlines() if line.strip()]

    def find(self, name):
        """The path as the map spells it (MPQ paths ignore case), or None."""
        return next((n for n in self.list() if n.lower() == name.lower()), None)

    def read(self, name):
        if self.is_folder:
            with open(self._folder_path(name), 'rb') as f:
                return f.read()
        out = tempfile.mkdtemp(dir=self.tmp)
        # extract -f writes the file under its base name, without its folders
        mpq('extract', '-f', name, self.path, '-o', out)
        with open(os.path.join(out, name.rpartition('\\')[2]), 'rb') as f:
            return f.read()

    def write(self, name, content):
        if self.is_folder:
            target = self._folder_path(name)
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with open(target, 'wb') as f:
                f.write(content)
            return
        # mpqcli add names the file after the local file, and -p is the folder of the archive it goes in
        folder, _, base = name.rpartition('\\')
        local = os.path.join(tempfile.mkdtemp(dir=self.tmp), base)
        with open(local, 'wb') as f:
            f.write(content)
        existing = self.find(name)
        if existing is not None:
            mpq('remove', existing, self.path)
        mpq('add', local, self.path, *(['-p', folder] if folder else []))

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

    def restore(self, backup):
        if self.is_folder:
            shutil.copytree(backup, self.path, dirs_exist_ok=True)
        else:
            shutil.copy2(backup, self.path)


def read_imp(content):
    """[(flag, path)] of a war3map.imp."""
    version, count = struct.unpack_from('<ii', content, 0)
    if version != 1:
        raise RuntimeError(f'war3map.imp: unknown version {version}')
    entries, p = [], 8
    for _ in range(count):
        flag = content[p]
        end = content.index(b'\0', p + 1)
        entries.append((flag, content[p + 1:end].decode('utf-8')))
        p = end + 1
    return entries


def write_imp(entries):
    out = bytearray(struct.pack('<ii', 1, len(entries)))
    for flag, path in entries:
        out.append(flag)
        out += path.encode('utf-8') + b'\0'
    return bytes(out)


def imp_entry(name):
    if name.lower().startswith(IMPORTED_FOLDER.lower()):
        return FLAG_IN_IMPORTED_FOLDER, name[len(IMPORTED_FOLDER):]
    return FLAG_CUSTOM_PATH, name


def imp_full_path(entry):
    flag, path = entry
    return (IMPORTED_FOLDER + path if flag == FLAG_IN_IMPORTED_FOLDER else path).lower()


def main():
    if len(sys.argv) < 3 or any('=' not in arg for arg in sys.argv[2:]):
        raise SystemExit(__doc__)
    map_files = MapFiles(sys.argv[1])

    imports = []
    for arg in sys.argv[2:]:
        local, _, name = arg.rpartition('=')
        name = name.replace('/', '\\').strip('\\')
        if not os.path.isfile(local):
            raise SystemExit(f'{local}: no such file')
        if name.lower() in BASE_MAP_FILES:
            raise SystemExit(f'{name} is a file of the map itself, not an import')
        with open(local, 'rb') as f:
            imports.append((name, f.read()))

    imp_name = map_files.find(IMP)
    entries = read_imp(map_files.read(imp_name)) if imp_name else []
    for name, _ in imports:
        if all(imp_full_path(e) != name.lower() for e in entries):
            entries.append(imp_entry(name))

    backup = map_files.backup()
    try:
        for name, content in imports:
            map_files.write(name, content)
        map_files.write(imp_name or IMP, write_imp(entries))

        # read back what was written
        for name, content in imports:
            if map_files.read(name) != content:
                raise RuntimeError(f'{name} read back differs from the file imported')
        listed = {imp_full_path(e) for e in read_imp(map_files.read(imp_name or IMP))}
        missing = [name for name, _ in imports if name.lower() not in listed]
        if missing:
            raise RuntimeError(f'not listed in war3map.imp: {missing}')
    except BaseException:
        map_files.restore(backup)
        print(f'Failed: map restored from its backup {backup}', file=sys.stderr)
        raise

    for name, content in imports:
        print(f'Imported {name} ({len(content)} bytes)')
    print(f'war3map.imp: {len(entries)} files; backup: {backup}')
    shutil.rmtree(map_files.tmp, ignore_errors=True)


if __name__ == '__main__':
    main()
