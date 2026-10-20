/**
 * The terrain of the map as the -smic writes it (Save_terrain.ts), kept until the real terrain of a tile changes
 * (ChangeTerrainType): the next -smic takes it as it is instead of reading every tile again. Made at the start, where
 * ReinitTerrainsPositions reads them all anyway, and made again by the first -smic after a change.
 *
 * Holds the terrain types order it was made with: with another one (-setTerrainsOrder, a terrain type given another
 * tile), the same tiles index another list, and it is made again.
 *
 * A module of its own, importing nothing: ChangeTerrainType, under everything that paints the terrain, reads it.
 */
export type MapTerrainCache = {
    /** The terrain types -setTerrainsOrder ordered, when it was made */
    orderedTerrainTypeIds: number[]
    /** The terrain types its characters index: the ordered ones, then the others in the order they first appear */
    terrainTypeIds: number[]
    /** One custom base64 character per tile, rows from the south, shortened by encodeTerrainTiles */
    terrainTypes: string
}

let mapTerrainCache: MapTerrainCache | undefined = undefined

export const getMapTerrainCache = () => mapTerrainCache

export const setMapTerrainCache = (cache: MapTerrainCache) => {
    mapTerrainCache = cache
}

export const isMapTerrainCached = () => mapTerrainCache !== undefined

export const invalidateMapTerrainCache = () => {
    mapTerrainCache = undefined
}
