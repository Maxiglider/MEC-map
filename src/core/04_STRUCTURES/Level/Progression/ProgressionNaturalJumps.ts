import { Constants } from 'core/01_libraries/Constants'
import { globals } from '../../../../../globals'
import { GRAVITY_EVERY_N_PERIOD, Gravity } from '../../../07_TRIGGERS/Slide_and_CheckTerrain_triggers/Gravity'
import { isTileInMap } from '../../TerrainType/TerrainBurn/BurnZone'
import { TerrainTypeSlide } from '../../TerrainType/TerrainTypeSlide'
import { tileIndexOf, tileIndexTx, tileIndexTy, tileToWorldCenter, worldToTile } from '../../Visibility/TileCoordinates'
import type { ProgressionJump } from './ProgressionJumps'
import { ProgressionTerrain, isPathingBlockedAt } from './ProgressionTerrain'

/** The directions a hero is counted as sliding off a tile in */
const NB_NATURAL_JUMP_DIRECTIONS = 32

/**
 * How far behind the centre of a tile a hero sliding off it in a direction comes from: from the tile before, on the
 * ground, which has to be practicable. A slope climbed from a death terrain throws no one
 */
const RUN_UP = Constants.LARGEUR_CASE

/** How far a hero slides on the ground from the centre of a tile, looking for the edge it jumps off */
const MAX_GROUND_RUN = Constants.LARGEUR_CASE

/** The step the line of a jump is read at, from its tile to its farthest landing */
const LINE_STEP = 16

/** Past this many gravity ticks a jump is counted as never landing */
const MAX_NATURAL_JUMP_TICKS = 2000

/**
 * Under this drop between the centre of a tile and the one of a tile around it, no jump is looked for from it: the
 * ground there is too flat to throw a hero over anything
 */
const MIN_DROP_AROUND = 8

/**
 * The jumps the shape of the ground gives a sliding hero, without any jump pad: what Slide.ts does, every gravity
 * tick reading the height of the ground under the hero (GetLocationZ, the surface of the walkable destructables
 * included) and leaving it when the slope steepens downwards faster than the gravity pulls.
 *
 * Through the centre of a slide tile, in every direction: the hero slides on the ground from the centre of the tile
 * before, which it has to be able to be on, up to a tile past the centre looking for the edge, flies, and lands. The
 * fastest speed the slide speed control allows lands the farthest, the slowest one leaving the ground the closest,
 * and the speeds between anywhere between on the same line: every practicable tile there is a landing, past a tile
 * the hero could not be on otherwise. The closest landing of each tile is kept.
 *
 * Computed tile by tile when asked: only the tiles the heroes can reach are read, once.
 */
export const createNaturalJumps = (terrain: ProgressionTerrain) => {
    const location = Location(0, 0)
    // local: the time it takes, told by the debug only
    let seconds = 0
    let nbSimulations = 0
    const centreZCache: { [tileIndex: number]: number | undefined } = {}

    const zAt = (x: number, y: number) => {
        MoveLocation(location, x, y)
        return GetLocationZ(location)
    }

    const centreZ = (tileIndex: number) => {
        let z = centreZCache[tileIndex]

        if (z === undefined) {
            z = zAt(tileToWorldCenter(tileIndexTx(tileIndex)), tileToWorldCenter(tileIndexTy(tileIndex)))
            centreZCache[tileIndex] = z
        }

        return z
    }

    /** A tile with lower ground around it: the only ones a hero can jump off */
    const hasDropAround = (tileIndex: number) => {
        const tx = tileIndexTx(tileIndex)
        const ty = tileIndexTy(tileIndex)
        const z = centreZ(tileIndex)

        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                const around = tileIndexOf(tx + dx, ty + dy)

                if ((dx !== 0 || dy !== 0) && isTileInMap(around) && z - centreZ(around) >= MIN_DROP_AROUND) {
                    return true
                }
            }
        }

        return false
    }

    /**
     * How far from (x0, y0), in that direction at that speed, a hero coming from behind lands after leaving the
     * ground: where the ground meets it again, or where a pathing blocker stops it in the air and it falls.
     * Undefined when it stays on the ground, dies on it, is stopped there, or never lands.
     */
    const simulateLanding = (
        x0: number,
        y0: number,
        cos: number,
        sin: number,
        step: number,
        gravity: number
    ): number | undefined => {
        nbSimulations++
        const dx = step * cos
        const dy = step * sin

        // the hero comes from the tile before, on the slope it is on there
        const startX = x0 - RUN_UP * cos
        const startY = y0 - RUN_UP * sin
        let lastZ = zAt(startX - dx, startY - dy)
        let oldDiffZ = lastZ - zAt(startX - 2 * dx, startY - 2 * dy)
        let x = startX - dx
        let y = startY - dy

        let height = 0
        let speedZ = 0
        let tookOff = false

        for (let tick = 0; tick < MAX_NATURAL_JUMP_TICKS; tick++) {
            x += dx
            y += dy
            // from the centre of the tile
            const distance = (tick + 1) * step - RUN_UP

            if (!globals.canSlideOverPathingBlockers && isPathingBlockedAt(x, y)) {
                return tookOff ? Math.max(0, distance - step) : undefined
            }

            const tileIndex = tileIndexOf(worldToTile(x), worldToTile(y))

            if (!isTileInMap(tileIndex)) {
                return undefined
            }

            const z = zAt(x, y)
            const diffZ = z - lastZ

            if (height > 1) {
                const previousSpeedZ = speedZ
                speedZ += gravity
                height += previousSpeedZ - diffZ

                if (height < 0) {
                    height = 0
                }
            } else if (tookOff) {
                // back on the ground
                return distance
            } else {
                if (distance > MAX_GROUND_RUN || !terrain.isPracticable(tileIndex)) {
                    return undefined
                }

                if (diffZ - oldDiffZ < gravity) {
                    speedZ = oldDiffZ + gravity
                    height = -diffZ + speedZ
                    tookOff = height > 1
                }
            }

            lastZ = z
            oldDiffZ = diffZ
        }

        return undefined
    }

    /** The natural jumps from that tile, none from a tile that is not a practicable slide */
    const jumpsFrom = (padTile: number): ProgressionJump[] => {
        const startTime = os.clock()
        const jumps = computeJumpsFrom(padTile)
        seconds += os.clock() - startTime

        return jumps
    }

    const computeJumpsFrom = (padTile: number): ProgressionJump[] => {
        const jumps: ProgressionJump[] = []
        const slideTerrain = terrain.terrainTypeAt(padTile)

        if (!(slideTerrain instanceof TerrainTypeSlide) || !terrain.isPracticable(padTile) || !hasDropAround(padTile)) {
            return jumps
        }

        const gravity = slideTerrain.getGravity() || Gravity.GetGravity()
        const baseStep = RAbsBJ(slideTerrain.getSlideSpeed()) * GRAVITY_EVERY_N_PERIOD * Constants.SLIDE_PERIOD
        // from the slowest to the fastest: the first one leaving the ground lands the closest, the fastest the farthest
        const steps = globals.slideSpeedControl
            ? [baseStep * globals.slideSpeedControlMin, baseStep, baseStep * globals.slideSpeedControlMax]
            : [baseStep]

        const x0 = tileToWorldCenter(tileIndexTx(padTile))
        const y0 = tileToWorldCenter(tileIndexTy(padTile))
        const jumpByLanding: { [tileIndex: number]: ProgressionJump | undefined } = {}
        const landings: number[] = []

        for (let i = 0; i < NB_NATURAL_JUMP_DIRECTIONS; i++) {
            const angle = (2 * Math.PI * i) / NB_NATURAL_JUMP_DIRECTIONS
            const cos = Cos(angle)
            const sin = Sin(angle)

            // a slope climbed from a death terrain throws no one
            if (!terrain.isPracticable(tileIndexOf(worldToTile(x0 - RUN_UP * cos), worldToTile(y0 - RUN_UP * sin)))) {
                continue
            }

            const fastestStep = steps[steps.length - 1]

            if (fastestStep < 1) {
                continue
            }

            const farthest = simulateLanding(x0, y0, cos, sin, fastestStep, gravity)

            if (farthest === undefined) {
                continue
            }

            // the slowest speed leaving the ground, the speeds between landing between
            let closest = farthest

            for (let k = 0; k < steps.length - 1; k++) {
                const landing = steps[k] >= 1 ? simulateLanding(x0, y0, cos, sin, steps[k], gravity) : undefined

                if (landing !== undefined) {
                    closest = Math.min(landing, farthest)
                    break
                }
            }

            // along the line, every practicable tile between the closest and the farthest landing, past a tile the
            // hero could not be on otherwise
            const flownTiles: number[] = []
            const flownDistances: number[] = []
            let lastTile = -1

            for (let distance = 0; distance <= farthest + LINE_STEP / 2; distance += LINE_STEP) {
                const along = Math.min(distance, farthest)
                const tileIndex = tileIndexOf(worldToTile(x0 + along * cos), worldToTile(y0 + along * sin))
                const isPracticable = terrain.isPracticable(tileIndex)

                if (tileIndex !== lastTile) {
                    lastTile = tileIndex

                    if (!isPracticable) {
                        flownTiles.push(tileIndex)
                        flownDistances.push(along)
                    }
                }

                if (!isPracticable || flownTiles.length === 0 || along < closest || tileIndex === padTile) {
                    continue
                }

                const cost = Math.max(along, fastestStep) / Constants.LARGEUR_CASE
                const previous = jumpByLanding[tileIndex]

                if (previous && previous.cost <= cost) {
                    continue
                }

                const jump: ProgressionJump = {
                    from: padTile,
                    to: tileIndex,
                    cost,
                    flownTiles: [],
                    flownRatios: [],
                }

                for (let k = 0; k < flownTiles.length; k++) {
                    jump.flownTiles.push(flownTiles[k])
                    jump.flownRatios.push(along > 0 ? Math.max(0, Math.min(1, flownDistances[k] / along)) : 0)
                }

                if (!previous) {
                    landings.push(tileIndex)
                }

                jumpByLanding[tileIndex] = jump
            }
        }

        for (const landing of landings) {
            jumps.push(jumpByLanding[landing] as ProgressionJump)
        }

        return jumps
    }

    return {
        jumpsFrom,
        /** Local: how long the jumps took to find, and how many flights were followed */
        getStats: () => ({ seconds, nbSimulations }),
        destroy: () => RemoveLocation(location),
    }
}
