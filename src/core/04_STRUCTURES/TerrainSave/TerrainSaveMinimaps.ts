import type { TerrainSave } from './TerrainSave'

/** The minimap of the map as the World Editor saved it */
const WARCRAFT_MINIMAP = 'war3mapMap.blp'
/** The copy of the minimap mec-smic-loader made from the terrain, which the World Editor does not overwrite */
const MEC_MINIMAP = 'mec-generated-minimap.blp'

export type FavouriteMinimap = 'warcraft' | 'mec'

/** The minimap shown without any terrain save showing one (-favouriteMinimap), saved by -smic */
let favouriteMinimap: FavouriteMinimap = 'warcraft'

export const getFavouriteMinimap = () => favouriteMinimap

const getInitialMinimap = () => (favouriteMinimap === 'mec' ? MEC_MINIMAP : WARCRAFT_MINIMAP)

/** Where mec-smic-loader writes the minimap of each terrain save over the whole map, in the map file */
const TERRAIN_SAVES_MINIMAPS_FOLDER = 'terrainSavesMinimaps'

/**
 * The minimap mec-smic-loader made for a terrain save over the whole map, from its label as the game data names it:
 * prefixed with "N-" for one of level N, as -loadTerrainSave names it
 */
export const terrainSaveMinimapPath = (label: string, levelId: number | null) =>
    TERRAIN_SAVES_MINIMAPS_FOLDER + '\\' + (levelId !== null ? I2S(levelId) + '-' : '') + label + '.blp'

/**
 * The terrain saves with a minimap applied, the last applied last: the minimap shown is the one of the last of them,
 * or the one of the map without any. On every machine alike, as terrain saves are applied: the minimap is only seen.
 */
const appliedWithMinimap: TerrainSave[] = []

/** The one of the last terrain save applied with one, or the favourite minimap */
export const showMinimap = () => {
    const last = appliedWithMinimap[appliedWithMinimap.length - 1]
    BlzChangeMinimapTerrainTex(last?.getMinimapPath() ?? getInitialMinimap())
}

/** Shown at once if no terrain save shows its own */
export const setFavouriteMinimap = (minimap: FavouriteMinimap) => {
    favouriteMinimap = minimap
    appliedWithMinimap.length === 0 && showMinimap()
}

const forget = (terrainSave: TerrainSave) => {
    const index = appliedWithMinimap.indexOf(terrainSave)
    index !== -1 && appliedWithMinimap.splice(index, 1)
    return index !== -1
}

/** Its minimap shown, if it has one and still covers the whole map */
export const onTerrainSaveApplied = (terrainSave: TerrainSave) => {
    if (!terrainSave.getMinimapPath() || !terrainSave.isWholeMap()) {
        return
    }

    forget(terrainSave)
    appliedWithMinimap.push(terrainSave)
    showMinimap()
}

/** The minimap shown before it back */
export const onTerrainSaveUnapplied = (terrainSave: TerrainSave) => {
    forget(terrainSave) && showMinimap()
}

/** Removed: forgotten, the minimap left as it is with its terrain, which stays on the map */
export const onTerrainSaveRemoved = (terrainSave: TerrainSave) => {
    forget(terrainSave)
}

/** The terrain of the map as it was at the start of the game (-reinitTerrainsPosition): its minimap too */
export const resetMinimap = () => {
    appliedWithMinimap.length = 0
    showMinimap()
}
