import { Constants } from 'core/01_libraries/Constants'
import { getUdgTerrainTypes, globals } from '../../../../globals'
import { I2CustomBase64String } from '../../01_libraries/Functions_on_numbers'
import { decodeTerrainTiles, encodeTerrainTiles } from '../../01_libraries/TerrainTilesString'
import { ChangeTerrainType } from '../../07_TRIGGERS/Modify_terrain_Functions/Modify_terrain_functions'
import { getRealTerrainTypeId } from '../TerrainType/TerrainBurn/BurningTiles'
import { refreshTerrainBurnsOfActiveLevels } from '../TerrainType/TerrainBurn/LevelTerrainBurns'
import type { TerrainType } from '../TerrainType/TerrainType'

/**
 * The terrain of the whole map as it was just before it was changed as a whole: by a terrain save over the whole map
 * applied or unapplied, by -reinitTerrainsPosition, by -setGameTheme. Loaded again by -loadTerrain --backup <n>, listed
 * by -displayTerrainSave --backups. For the game only, not written by -smic.
 */

/** The most backups kept, the oldest dropped first */
export const MAX_GLOBAL_TERRAIN_BACKUPS = 100

/** A tile of no terrain type: none of the custom base64 characters, nor of the markers of encodeTerrainTiles */
const NO_TERRAIN_TYPE_CHAR = '.'

/**
 * The tiles as -smic writes the ones of a terrain save, shortened (see TerrainSave.encodeCapturedTerrain): a hundred
 * whole maps tile by tile would take far too much memory. Each tile tells the terrain type, not the tile it has, as
 * -reinitTerrainsPosition keeps them: a terrain type given another tile since is loaded with its new one.
 */
type GlobalTerrainBackup = {
    tiles: string
    terrainTypes: TerrainType[]
    width: number
    /** The game time it was made at, in seconds, on the clock below */
    createdAt: number
}

/** The most recent first */
let backups: GlobalTerrainBackup[] = []

/** Started at the first backup, on every machine alike as the backups are: only ever read to be shown */
let clock: timer | undefined = undefined

const getClockTime = () => {
    if (clock === undefined) {
        clock = CreateTimer()
        TimerStart(clock, 1000000000, false, () => {})
    }
    return TimerGetElapsed(clock)
}

const forEachMapTile = (cb: (x: number, y: number, index: number) => void) => {
    let index = 0
    for (let y = globals.MAP_MIN_Y; y <= globals.MAP_MAX_Y; y += Constants.LARGEUR_CASE) {
        for (let x = globals.MAP_MIN_X; x <= globals.MAP_MAX_X; x += Constants.LARGEUR_CASE) {
            cb(x, y, index)
            index++
        }
    }
}

const getMapWidth = () => Math.floor((globals.MAP_MAX_X - globals.MAP_MIN_X) / Constants.LARGEUR_CASE) + 1

const isSameTerrainAs = (backup: GlobalTerrainBackup, tiles: string, terrainTypes: TerrainType[]) => {
    if (backup.tiles !== tiles || backup.terrainTypes.length !== terrainTypes.length) {
        return false
    }
    for (let i = 0; i < terrainTypes.length; i++) {
        if (backup.terrainTypes[i] !== terrainTypes[i]) {
            return false
        }
    }
    return true
}

/**
 * The terrain of the whole map kept as the most recent backup, to call just before changing it as a whole. A burning
 * tile or one of a race start's countdown is kept as the terrain it really is. Not kept if the most recent backup is
 * already this very terrain.
 */
export const backupWholeMapTerrain = () => {
    const terrainTypes: TerrainType[] = []
    const charByTerrainType = new LuaMap<TerrainType, string>()
    const chars: string[] = []

    forEachMapTile((x, y, index) => {
        const terrainType = getUdgTerrainTypes().getByTerrainTypeId(getRealTerrainTypeId(x, y))
        if (terrainType === null) {
            chars[index] = NO_TERRAIN_TYPE_CHAR
            return
        }

        let char = charByTerrainType.get(terrainType)
        if (char === undefined) {
            char = I2CustomBase64String(terrainTypes.length)
            charByTerrainType.set(terrainType, char)
            terrainTypes.push(terrainType)
        }
        chars[index] = char
    })

    const width = getMapWidth()
    const tiles = encodeTerrainTiles(chars, width)

    if (backups.length > 0 && isSameTerrainAs(backups[0], tiles, terrainTypes)) {
        return
    }

    const newBackups: GlobalTerrainBackup[] = [{ tiles, terrainTypes, width, createdAt: getClockTime() }]
    for (let i = 0; i < backups.length && newBackups.length < MAX_GLOBAL_TERRAIN_BACKUPS; i++) {
        newBackups.push(backups[i])
    }
    backups = newBackups
}

export const getNbGlobalTerrainBackups = () => backups.length

/**
 * The backup number backupNumber, from 1 for the most recent, painted on the whole map, without making a backup
 * itself. false if there is none.
 */
export const loadGlobalTerrainBackup = (backupNumber: number): boolean => {
    const backup = backups[backupNumber - 1]
    if (backup === undefined) {
        return false
    }

    const chars = decodeTerrainTiles(backup.tiles, backup.width)
    const terrainTypeByChar: { [char: string]: TerrainType } = {}
    for (let i = 0; i < backup.terrainTypes.length; i++) {
        terrainTypeByChar[I2CustomBase64String(i)] = backup.terrainTypes[i]
    }

    forEachMapTile((x, y, index) => {
        const terrainType = terrainTypeByChar[chars[index]]
        terrainType !== undefined && ChangeTerrainType(x, y, terrainType.getTerrainTypeId())
    })

    refreshTerrainBurnsOfActiveLevels()
    return true
}

const formatDuration = (totalSeconds: number) => {
    const seconds = Math.floor(totalSeconds)
    const hours = Math.floor(seconds / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)
    const secs = seconds % 60

    if (hours > 0) {
        return `${hours} h ${minutes} min ${secs} s`
    }
    if (minutes > 0) {
        return `${minutes} min ${secs} s`
    }
    return `${secs} s`
}

/** One line per backup, the most recent first, with the game time gone since it was made */
export const getGlobalTerrainBackupLines = (): string[] => {
    const now = getClockTime()
    return backups.map((backup, i) => `|cff00ccff${i + 1}|r: ${formatDuration(now - backup.createdAt)} ago`)
}
