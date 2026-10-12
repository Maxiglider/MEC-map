import { pathingBlockerUtils } from 'Utils/PathingBlockerUtils'
import { getUdgTerrainSaves, getUdgTerrainTypes, globals, udg_monsters } from '../../../../../globals'
import type { TerrainSaveEvent } from '../../TerrainSave/TerrainSaveEvent'
import { getTileTerrainTypeId, isTileInMap } from '../../TerrainType/TerrainBurn/BurnZone'
import type { TerrainType, TerrainTypeKind } from '../../TerrainType/TerrainType'
import { tileIndexOf, tileIndexTx, tileIndexTy, tileToWorldCenter, worldToTile } from '../../Visibility/TileCoordinates'
import type { Level } from '../Level'

/** Walk and slide: the ground a hero can be on */
export const isPracticableKind = (kind: TerrainTypeKind | undefined) => kind === 'walk' || kind === 'slide'

/**
 * Whether a pathing blocker stands at that place, on the 64 wide cells the slide checks them on (see Slide.ts).
 * Only the blockers counted by pathingBlockerUtils, the ones a map uses to stop the slide.
 */
export const isPathingBlockedAt = (x: number, y: number) =>
    !!pathingBlockerUtils.isBlocked(Math.floor(x / 64) * 64 + 32, Math.floor(y / 64) * 64 + 32)

/** The four 64 wide cells of a tile all blocked: no hero goes through it */
const isTileFullyBlocked = (tileIndex: number) => {
    const x = tileToWorldCenter(tileIndexTx(tileIndex))
    const y = tileToWorldCenter(tileIndexTy(tileIndex))

    return (
        isPathingBlockedAt(x - 32, y - 32) &&
        isPathingBlockedAt(x + 32, y - 32) &&
        isPathingBlockedAt(x - 32, y + 32) &&
        isPathingBlockedAt(x + 32, y + 32)
    )
}

/**
 * Whether a terrain save event can change the terrain while the level is played: the level starting (or the one
 * before ending, which is the same moment), or a monster of the level touched or killed.
 */
const isEventOfLevel = (event: TerrainSaveEvent, level: Level) => {
    if (!event.isEnabled()) {
        return false
    }

    const condition = event.condition

    if (condition.kind === 'levelStart' || condition.kind === 'levelEnd') {
        return condition.levelNum === (condition.kind === 'levelStart' ? level.getId() : level.getId() - 1)
    }

    return 'monsterId' in condition && udg_monsters[condition.monsterId]?.level === level
}

export type ProgressionTerrain = ReturnType<typeof createProgressionTerrain>

/**
 * The most open terrain the level can have: the terrain of the map as it is when the level starts (the slide under a
 * fire or a race countdown counted as the slide it is), with every tile a terrain save of the level's events can
 * turn walk or slide counted as such. A tile walled by pathing blockers is never practicable: a walk tile always (the
 * engine stops the unit), a slide tile unless the heroes can slide over them.
 */
export const createProgressionTerrain = (level: Level) => {
    const terrainTypes = getUdgTerrainTypes()

    // the practicable terrain the saves can paint, a slide one preferred: the jump pads need a slide speed. A union,
    // whatever the order the saves come in
    const openedBySaves: { [tileIndex: number]: TerrainType | undefined } = {}

    const open = (x: number, y: number, terrainType: TerrainType) => {
        if (!isPracticableKind(terrainType.getKind())) {
            return
        }

        const tileIndex = tileIndexOf(worldToTile(x), worldToTile(y))

        if (openedBySaves[tileIndex]?.getKind() !== 'slide') {
            openedBySaves[tileIndex] = terrainType
        }
    }

    // by id: two saves painting two slides on a tile, the first one wins, the same on every machine
    const terrainSaves = getUdgTerrainSaves().getAll()
    const terrainSaveIds: number[] = []

    for (const [id] of pairs(terrainSaves)) {
        terrainSaveIds.push(id)
    }

    terrainSaveIds.sort((a, b) => a - b)

    for (const terrainSaveId of terrainSaveIds) {
        const terrainSave = terrainSaves[terrainSaveId]
        let canApply = false
        let canUnapply = false

        terrainSave.getEvents().forAll(event => {
            if (!isEventOfLevel(event, level)) {
                return
            }

            // a period or a duration plays the opposite action too
            const playsBoth = event.periodicInterval !== undefined || event.duration !== undefined

            canApply = canApply || event.action === 'apply' || playsBoth
            canUnapply = canUnapply || event.action === 'unapply' || playsBoth
        })

        canApply && terrainSave.forEachCapturedTerrain(open)
        canUnapply && terrainSave.forEachPreviousTerrain(open)
    }

    const forced: { [tileIndex: number]: boolean | undefined } = {}
    const terrainTypeCache: { [tileIndex: number]: TerrainType | false | undefined } = {}
    const practicableCache: { [tileIndex: number]: boolean | undefined } = {}

    /** The terrain type a tile has in the most open terrain of the level */
    const terrainTypeAt = (tileIndex: number): TerrainType | undefined => {
        let cached = terrainTypeCache[tileIndex]

        if (cached === undefined) {
            const terrainType = terrainTypes.getByTerrainTypeId(getTileTerrainTypeId(tileIndex)) ?? undefined
            cached =
                (terrainType && isPracticableKind(terrainType.getKind()) ? terrainType : openedBySaves[tileIndex]) ??
                terrainType ??
                false
            terrainTypeCache[tileIndex] = cached
        }

        return cached === false ? undefined : cached
    }

    const kindAt = (tileIndex: number) => terrainTypeAt(tileIndex)?.getKind()

    /** A tile a hero can be on: walk or slide in the most open terrain, not walled by pathing blockers */
    const isPracticable = (tileIndex: number): boolean => {
        if (forced[tileIndex]) {
            return true
        }

        let cached = practicableCache[tileIndex]

        if (cached === undefined) {
            const kind = kindAt(tileIndex)

            cached =
                isTileInMap(tileIndex) &&
                isPracticableKind(kind) &&
                !((kind === 'walk' || !globals.canSlideOverPathingBlockers) && isTileFullyBlocked(tileIndex))
            practicableCache[tileIndex] = cached
        }

        return cached
    }

    /**
     * Whether pathing blockers wall the tile for a hero on that kind of terrain: a walking unit is always stopped by
     * them, a sliding hero unless it can slide over them
     */
    const isWalledFor = (tileIndex: number, kind: TerrainTypeKind | undefined): boolean =>
        (kind === 'walk' || !globals.canSlideOverPathingBlockers) && isTileFullyBlocked(tileIndex)

    return {
        terrainTypeAt,
        isWalledFor,
        kindAt,
        isPracticable,
        /** A tile counted as practicable whatever its terrain: a start, an end, an area of a static slide */
        force: (tileIndex: number) => {
            forced[tileIndex] = true
        },
    }
}
