import { MemoryHandler } from 'Utils/MemoryHandler'
import { Constants } from 'core/01_libraries/Constants'
import { getUdgTerrainTypes, globals } from '../../../../globals'
import { jsonDecode, jsonEncode } from '../../01_libraries/Basic_functions'
import { I2CustomBase64String } from '../../01_libraries/Functions_on_numbers'
import { decodeTerrainTiles } from '../../01_libraries/TerrainTilesString'
import { ChangeTerrainType } from '../../07_TRIGGERS/Modify_terrain_Functions/Modify_terrain_functions'
import { CanUseTerrain, IsTerrainAlreadyUsed } from '../../07_TRIGGERS/Modify_terrain_Functions/Terrain_functions'
import { TerrainTypeMax } from '../../07_TRIGGERS/Modify_terrain_Functions/Terrain_type_max'
import { TerrainTypeNamesAndData } from '../../07_TRIGGERS/Modify_terrain_Functions/Terrain_type_names_and_data'
import { SaveLoad } from '../Escaper/Escaper_StartCommands'
import { refreshTerrainBurnsOfActiveLevels } from '../TerrainType/TerrainBurn/LevelTerrainBurns'
import type { TerrainType, TerrainTypeKind } from '../TerrainType/TerrainType'
import {
    BURN_DEFAULT_BURNING_EFFECT_TIME,
    BURN_DEFAULT_BURNING_TIME,
    BURN_DEFAULT_PROPAGATION_TIME,
    BURN_DEFAULT_TIME_TO_BURN_AGAIN,
} from '../TerrainType/TerrainTypeBurn'
import { backupWholeMapTerrain } from './GlobalTerrainBackups'
import type { TerrainSave } from './TerrainSave'

/**
 * -exportTerrainSave writes a terrain save over the whole map to a file of the player who typed it, in
 * MEC/terrainSaves, which -importTerrainSave paints back on the map of any game, for everybody: the file is read on
 * the machine of the player who typed it and its content travels to every machine (SaveLoad), which all paint it
 * alike.
 *
 * The file keeps, besides the tiles, the kind, label and tile of each terrain type the save uses: the map importing
 * it has terrain types of its own, each exported one taking one of them (see mapExportedTerrainTypes).
 */

const EXPORT_FOLDER = 'MEC/terrainSaves/'
const EXPORT_VERSION = 1

type ExportedTerrainType = { code: string; kind: TerrainTypeKind; label: string }

type TerrainSaveExport = {
    version: number
    label: string
    width: number
    height: number
    /** As TerrainSave.toJson writes it: one custom base64 character per tile indexing terrainTypes, shortened */
    capturedTerrain: string
    terrainTypes: ExportedTerrainType[]
}

export const terrainSaveExportFileName = (exportLabel: string) => EXPORT_FOLDER + exportLabel + '.txt'

/** Written on the machine of the player alone. False if the terrain save uses a tile no terrain type has any more */
export const exportTerrainSave = (terrainSave: TerrainSave, p: player, exportLabel: string): boolean => {
    const json = terrainSave.toJson()
    const terrainTypes: ExportedTerrainType[] = []
    let isComplete = true

    for (const code of json.terrainsUsed as string[]) {
        const terrainType = getUdgTerrainTypes().getByCode(code)
        if (!terrainType) {
            isComplete = false
            break
        }
        terrainTypes.push({ code, kind: terrainType.kind, label: terrainType.label })
    }

    const data: TerrainSaveExport = {
        version: EXPORT_VERSION,
        label: terrainSave.getLabel(),
        width: json.width,
        height: json.height,
        capturedTerrain: json.capturedTerrain,
        terrainTypes,
    }
    MemoryHandler.destroyObject(json)

    if (!isComplete) {
        return false
    }

    SaveLoad.saveFile(terrainSaveExportFileName(exportLabel), p, jsonEncode(data), false)
    return true
}

/** The terrain types of the map sorted by label, so that "the first one" is the same on every machine */
const getTerrainTypesByLabel = (): TerrainType[] => {
    const terrainTypes: TerrainType[] = []
    for (const [_, terrainType] of pairs(getUdgTerrainTypes().getAll())) {
        terrainTypes.push(terrainType)
    }
    return terrainTypes.sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0))
}

/**
 * The tile a new terrain type takes: the one it had in the map exported if no terrain type of this map has it, else
 * the first one of the game no terrain type has, those the map already uses first (no new tile counted against
 * NB_MAX_OF_TERRAINS). 0 when there is none left.
 */
const getTileForNewTerrainType = (exportedCode: string): number => {
    const terrainTypes = getUdgTerrainTypes()
    const exportedTile = TerrainTypeMax.TerrainTypeAsciiString2TerrainTypeId(exportedCode)

    if (exportedTile !== 0 && !terrainTypes.isTerrainTypeIdAlreadyUsed(exportedTile) && CanUseTerrain(exportedTile)) {
        return exportedTile
    }

    for (const alreadyUsedOnly of [true, false]) {
        for (let maxId = 1; maxId <= TerrainTypeNamesAndData.NB_TERRAINS_TOTAL; maxId++) {
            const tile = TerrainTypeMax.TerrainTypeMaxId2TerrainTypeId(maxId)
            if (
                tile !== 0 &&
                !terrainTypes.isTerrainTypeIdAlreadyUsed(tile) &&
                (alreadyUsedOnly ? IsTerrainAlreadyUsed(tile) : CanUseTerrain(tile))
            ) {
                return tile
            }
        }
    }

    return 0
}

/** The exported label if this map has no terrain type of that label, else that label followed by a number */
const getLabelForNewTerrainType = (exportedLabel: string) => {
    const terrainTypes = getUdgTerrainTypes()
    let label = exportedLabel
    for (let n = 2; terrainTypes.isLabelAlreadyUsed(label); n++) {
        label = exportedLabel + n
    }
    return label
}

/** A terrain type of that kind made with the default values of its command (-newSlide...) */
const newTerrainTypeOfKind = (kind: TerrainTypeKind, label: string, tile: number): TerrainType => {
    const terrainTypes = getUdgTerrainTypes()

    switch (kind) {
        case 'walk':
            return terrainTypes.newWalk(label, tile, Constants.HERO_WALK_SPEED)
        case 'slide':
            return terrainTypes.newSlide(label, tile, Constants.HERO_SLIDE_SPEED, true)
        case 'death':
            return terrainTypes.newDeath(label, tile, '', Constants.TERRAIN_DEATH_TIME_TO_KILL, 0)
        case 'burn':
            return terrainTypes.newBurn(
                label,
                tile,
                BURN_DEFAULT_PROPAGATION_TIME,
                BURN_DEFAULT_BURNING_TIME,
                '',
                BURN_DEFAULT_BURNING_EFFECT_TIME,
                BURN_DEFAULT_TIME_TO_BURN_AGAIN,
                '',
                Constants.TERRAIN_DEATH_TIME_TO_KILL,
                0
            )
        case 'teleport':
            return terrainTypes.newTeleport(label, tile, '', 0, 0)
    }
}

/**
 * The terrain type of this map each exported one takes, never one taken by another exported one: the one of the same
 * label and kind, else the first one of the same kind by label, else a new one of that kind, made with the default
 * values and the tile it had (see getTileForNewTerrainType). The labels of the terrain types made are told back.
 */
const mapExportedTerrainTypes = (exported: ExportedTerrainType[], madeLabels: string[]): TerrainType[] => {
    const mapped: TerrainType[] = []
    const isTaken = new LuaMap<TerrainType, boolean>()
    const byLabel = getTerrainTypesByLabel()

    const take = (i: number, terrainType: TerrainType) => {
        mapped[i] = terrainType
        isTaken.set(terrainType, true)
    }

    exported.forEach((e, i) => {
        const sameLabel = byLabel.find(tt => tt.label === e.label && tt.kind === e.kind)
        sameLabel && !isTaken.has(sameLabel) && take(i, sameLabel)
    })

    exported.forEach((e, i) => {
        if (mapped[i]) {
            return
        }
        const sameKind = byLabel.find(tt => tt.kind === e.kind && !isTaken.has(tt))
        sameKind && take(i, sameKind)
    })

    exported.forEach((e, i) => {
        if (mapped[i]) {
            return
        }
        const tile = getTileForNewTerrainType(e.code)
        if (tile === 0) {
            throw 'no terrain tile left to make a new ' + e.kind + ' terrain'
        }
        const terrainType = newTerrainTypeOfKind(e.kind, getLabelForNewTerrainType(e.label), tile)
        madeLabels.push(terrainType.label)
        take(i, terrainType)
    })

    return mapped
}

/**
 * The terrain of an export painted on the map, centred on it, cut where the map is smaller, the terrain around left
 * as it is where it is bigger. On every machine alike, from the data every machine was given. The terrain of the
 * whole map is kept as a backup first (-lt --backup). Returns the labels of the terrain types made for it.
 */
export const importTerrainSave = (data: string): { madeLabels: string[] } => {
    const exported = data === '' ? undefined : jsonDecode<TerrainSaveExport>(data)
    if (!exported || exported.capturedTerrain === undefined || exported.terrainTypes === undefined) {
        throw 'no terrain save exported under that name'
    }
    if (exported.version !== EXPORT_VERSION) {
        throw 'this export was made by another version of MEC'
    }

    const madeLabels: string[] = []
    const terrainTypes = mapExportedTerrainTypes(exported.terrainTypes, madeLabels)
    const tileByChar: { [char: string]: number } = {}
    terrainTypes.forEach((terrainType, i) => {
        tileByChar[I2CustomBase64String(i)] = terrainType.getTerrainTypeId()
    })

    const chars = decodeTerrainTiles(exported.capturedTerrain, exported.width)
    const mapWidth = Math.floor((globals.MAP_MAX_X - globals.MAP_MIN_X) / Constants.LARGEUR_CASE) + 1
    const mapHeight = Math.floor((globals.MAP_MAX_Y - globals.MAP_MIN_Y) / Constants.LARGEUR_CASE) + 1
    const shiftCol = Math.floor((mapWidth - exported.width) / 2)
    const shiftRow = Math.floor((mapHeight - exported.height) / 2)

    backupWholeMapTerrain()

    for (let row = 0; row < exported.height; row++) {
        const mapRow = row + shiftRow
        if (mapRow < 0 || mapRow >= mapHeight) {
            continue
        }
        for (let col = 0; col < exported.width; col++) {
            const mapCol = col + shiftCol
            const tile = tileByChar[chars[row * exported.width + col]]
            if (mapCol >= 0 && mapCol < mapWidth && tile !== undefined) {
                ChangeTerrainType(
                    globals.MAP_MIN_X + mapCol * Constants.LARGEUR_CASE,
                    globals.MAP_MIN_Y + mapRow * Constants.LARGEUR_CASE,
                    tile
                )
            }
        }
    }

    refreshTerrainBurnsOfActiveLevels()
    return { madeLabels }
}
