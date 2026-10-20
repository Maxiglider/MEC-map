import { MemoryHandler } from 'Utils/MemoryHandler'
import { Ascii2String } from 'core/01_libraries/Ascii'
import { Constants } from 'core/01_libraries/Constants'
import { getRealTerrainTypeId } from 'core/04_STRUCTURES/TerrainType/TerrainBurn/BurningTiles'
import type { TerrainType } from 'core/04_STRUCTURES/TerrainType/TerrainType'
import { getUdgTerrainTypes, globals } from '../../../../globals'
import { arrayPush } from '../../01_libraries/Basic_functions'
import { I2CustomBase64String } from '../../01_libraries/Functions_on_numbers'
import { encodeTerrainTiles } from '../../01_libraries/TerrainTilesString'
import { terrainHeightModifications } from '../../04_STRUCTURES/TerrainHeight/TerrainHeightModifications'
import { getMapTerrainCache, setMapTerrainCache, type MapTerrainCache } from './MapTerrainCache'
import { logSmicStep } from './smicLog'

let terrainTypeIds: number[] = []
let nbTerrainTypesUsed: number

const SaveTerrainsUsed = (json: { [x: string]: any }) => {
    json.terrainsUsed = MemoryHandler.getEmptyArray()

    for (let i = 0; i < nbTerrainTypesUsed; i++) {
        arrayPush(json.terrainsUsed, Ascii2String(terrainTypeIds[i]))
    }

    logSmicStep('terrains used saved')
}

const SaveMapDimensionsAndCenterOffset = (json: { [x: string]: any }) => {
    let largeurMap = R2I((globals.MAP_MAX_X - globals.MAP_MIN_X) / Constants.LARGEUR_CASE)
    let hauteurMap = R2I((globals.MAP_MAX_Y - globals.MAP_MIN_Y) / Constants.LARGEUR_CASE)
    let offsetX = R2I(globals.MAP_MIN_X)
    let offsetY = R2I(globals.MAP_MIN_Y)

    json.terrain = MemoryHandler.getEmptyObject()
    json.terrain.largeur = largeurMap
    json.terrain.hauteur = hauteurMap
    json.terrain.centerOffsetX = offsetX
    json.terrain.centerOffsetY = offsetY

    //Text.A('map dimensions and center offset saved')
}

//crée si besoin une nouvelle instance dans le tableau et retourne l'id de cet élément de tableau
const GetTerrainId = (terrainTypeId: number): string => {
    for (let i = 0; i < nbTerrainTypesUsed; i++) {
        if (terrainTypeId === terrainTypeIds[i]) {
            return I2CustomBase64String(i)
        }
    }

    if (nbTerrainTypesUsed < Constants.NB_MAX_OF_TERRAINS) {
        terrainTypeIds[nbTerrainTypesUsed] = terrainTypeId
        nbTerrainTypesUsed = nbTerrainTypesUsed + 1
    }
    return I2CustomBase64String(nbTerrainTypesUsed - 1)
}

/**
 * The terrain types given an order (-setTerrainsOrder), sorted by it: the order the exported terrain lists its tiles in.
 *
 * Gathered into an array of its own: the terrain types array is keyed by creation, with a hole wherever one was
 * removed, and holds the unordered ones too, so it can be neither walked by index nor sorted in place. Ties are broken
 * by label, so that the result does not depend on the order pairs walks that array in.
 */
const GererOrdreTerrains = () => {
    const orderedTerrainTypes: TerrainType[] = []

    for (const [_, terrainType] of pairs(getUdgTerrainTypes().getAll())) {
        if (terrainType.getOrderId() !== 0) {
            orderedTerrainTypes.push(terrainType)
        }
    }

    orderedTerrainTypes.sort((a, b) =>
        a.getOrderId() !== b.getOrderId()
            ? a.getOrderId() - b.getOrderId()
            : a.label < b.label
              ? -1
              : a.label > b.label
                ? 1
                : 0
    )

    //sauvegarde des terrains dans les variables finales
    nbTerrainTypesUsed = orderedTerrainTypes.length
    for (let i = 0; i < nbTerrainTypesUsed; i++) {
        terrainTypeIds[i] = orderedTerrainTypes[i].getTerrainTypeId()
    }
}

/** The terrain type id of each tile, rows from the south, and how many tiles a row has */
const readMapTerrainTypeIds = () => {
    const tileTerrainTypeIds: number[] = []
    // the tiles of a row, counted on the first one: what a copy of the row below goes back by
    let width = 0

    let y = globals.MAP_MIN_Y
    while (y <= globals.MAP_MAX_Y) {
        let x = globals.MAP_MIN_X
        while (x <= globals.MAP_MAX_X) {
            // a burning tile is saved as the slide it really is: the fire is not part of the map
            tileTerrainTypeIds.push(getRealTerrainTypeId(x, y))
            x = x + Constants.LARGEUR_CASE
        }
        if (width === 0) {
            width = tileTerrainTypeIds.length
        }
        y = y + Constants.LARGEUR_CASE
    }

    return { tileTerrainTypeIds, width }
}

/**
 * Caches the terrain of the map as the -smic writes it (MapTerrainCache), from the terrain type id of each tile, rows
 * from the south, width tiles a row. Also given them by ReinitTerrainsPositions at the start, which reads them anyway.
 */
export const cacheMapTerrain = (tileTerrainTypeIds: number[], width: number) => {
    GererOrdreTerrains()
    const orderedTerrainTypeIds = terrainTypeIds.slice(0, nbTerrainTypesUsed)

    const chars: string[] = []
    for (let i = 0; i < tileTerrainTypeIds.length; i++) {
        chars[i] = GetTerrainId(tileTerrainTypeIds[i])
    }

    setMapTerrainCache({
        orderedTerrainTypeIds,
        terrainTypeIds: terrainTypeIds.slice(0, nbTerrainTypesUsed),
        terrainTypes: encodeTerrainTiles(chars, width),
    })
}

/** Whether the terrain types ordered now are the ones the cache was made with */
const isCacheOfThisOrder = (cache: MapTerrainCache) => {
    GererOrdreTerrains()

    if (cache.orderedTerrainTypeIds.length !== nbTerrainTypesUsed) {
        return false
    }

    for (let i = 0; i < nbTerrainTypesUsed; i++) {
        if (cache.orderedTerrainTypeIds[i] !== terrainTypeIds[i]) {
            return false
        }
    }

    return true
}

const SaveTerrain = (json: { [x: string]: any }) => {
    let cache = getMapTerrainCache()

    if (cache === undefined || !isCacheOfThisOrder(cache)) {
        const { tileTerrainTypeIds, width } = readMapTerrainTypeIds()
        cacheMapTerrain(tileTerrainTypeIds, width)
        cache = getMapTerrainCache()!
        logSmicStep('terrain read')
    } else {
        logSmicStep('terrain taken from its cache')
    }

    // the terrain types its characters index, which SaveTerrainsUsed lists
    terrainTypeIds = cache.terrainTypeIds.slice()
    nbTerrainTypesUsed = terrainTypeIds.length

    json.terrainTypes = cache.terrainTypes

    logSmicStep('terrain saved')
}

const SaveBoundsInfo = (json: { [x: string]: any }) => {
    if (!globals.WORLD_BOUNDS_RECT || !bj_mapInitialPlayableArea) {
        return
    }

    const worldBoundsMinX = GetRectMinX(globals.WORLD_BOUNDS_RECT)
    const worldBoundsMinY = GetRectMinY(globals.WORLD_BOUNDS_RECT)

    json.boundsInfo = {
        playableAreaMinTileX: R2I((GetRectMinX(bj_mapInitialPlayableArea!) - worldBoundsMinX) / 128),
        playableAreaMinTileY: R2I((GetRectMinY(bj_mapInitialPlayableArea!) - worldBoundsMinY) / 128),
        playableAreaMaxTileX: R2I((GetRectMaxX(bj_mapInitialPlayableArea!) - worldBoundsMinX) / 128),
        playableAreaMaxTileY: R2I((GetRectMaxY(bj_mapInitialPlayableArea!) - worldBoundsMinY) / 128),

        cameraBoundsMinTileX: R2I((GetRectMinX(bj_mapInitialCameraBounds!) - worldBoundsMinX) / 128),
        cameraBoundsMinTileY: R2I((GetRectMinY(bj_mapInitialCameraBounds!) - worldBoundsMinY) / 128),
        cameraBoundsMaxTileX: R2I((GetRectMaxX(bj_mapInitialCameraBounds!) - worldBoundsMinX) / 128),
        cameraBoundsMaxTileY: R2I((GetRectMaxY(bj_mapInitialCameraBounds!) - worldBoundsMinY) / 128),
    }
}

/**
 * The version of the terrain the loader is given, which it refuses if it does not know it. 2: no more heights,
 * cliffs nor ramps, which the loader keeps from the base map, but the height modifications made in the game.
 */
const TERRAIN_FORMAT_VERSION = 2

/**
 * The terrain of the map into that JSON: what the game can change of it, the loader keeping the rest from the
 * base map.
 */
export const PushTerrainDataIntoJson = (json: { [x: string]: any }) => {
    json.formatVersion = TERRAIN_FORMAT_VERSION
    json.mainTileset = getUdgTerrainTypes().getMainTileset()
    SaveTerrain(json)
    SaveTerrainsUsed(json)
    SaveMapDimensionsAndCenterOffset(json)
    json.terrainHeightModifications = terrainHeightModifications.toJson()
    SaveBoundsInfo(json)
}
