import { Constants } from 'core/01_libraries/Constants'
import { globals } from '../../../../../globals'
import { GRAVITY_EVERY_N_PERIOD, Gravity } from '../../../07_TRIGGERS/Slide_and_CheckTerrain_triggers/Gravity'
import { TerrainTypeSlide } from '../../TerrainType/TerrainTypeSlide'
import { tileIndexOf, tileIndexTx, tileIndexTy, tileToWorldCenter, worldToTile } from '../../Visibility/TileCoordinates'
import type { Level } from '../Level'
import { ProgressionTerrain, isPathingBlockedAt } from './ProgressionTerrain'

/** The directions a hero is counted as leaving a jump pad in: it may have turned any way on the slide before */
const NB_JUMP_DIRECTIONS = 32

/** The step the flight of a jump is followed at, a pathing blocker cell being 64 wide */
const JUMP_TRACE_STEP = 32

/** Past this many gravity ticks a jump is counted as never landing, rather than looping for ever */
const MAX_AIR_TICKS = 2000

/**
 * A jump from a jump pad to a practicable tile, over at least one tile a hero cannot be on otherwise. The tiles flown
 * over are told with how far along the jump they are, from 0 at the pad to 1 at the landing.
 */
export type ProgressionJump = {
    from: number
    to: number
    /** In tiles, the way the rest of the progression measures */
    cost: number
    flownTiles: number[]
    flownRatios: number[]
}

/**
 * How many gravity ticks a hero stays in the air after a jump pad, on flat ground: what Slide.ts does, the pad
 * setting oldDiffZ to its value. 0 when the pad does not lift the hero.
 */
export const computeJumpAirTicks = (jumpPad: number, gravity: number) => {
    // the tick on the ground: delta = diffZ - oldDiffZ = -jumpPad, which has to be under the gravity
    if (-jumpPad >= gravity) {
        return 0
    }

    let speedZ = jumpPad + gravity
    let height = speedZ
    let ticks = 0

    while (height > 1 && ticks < MAX_AIR_TICKS) {
        const previousSpeedZ = speedZ
        speedZ += gravity
        height += previousSpeedZ

        if (height < 0) {
            height = 0
        }

        ticks++
    }

    return ticks
}

/**
 * How far a jump pad throws a hero sliding on that terrain, on flat ground: the slowest and the fastest the hero can
 * slide there, the slide speed control letting it brake and speed up within its bounds (the race mode plays it).
 */
export const computeJumpRange = (jumpPad: number, slideTerrain: TerrainTypeSlide) => {
    const airTicks = computeJumpAirTicks(jumpPad, slideTerrain.getGravity() || Gravity.GetGravity())
    const distancePerSpeed = airTicks * GRAVITY_EVERY_N_PERIOD * Constants.SLIDE_PERIOD
    const speed = RAbsBJ(slideTerrain.getSlideSpeed())

    return {
        min: distancePerSpeed * speed * (globals.slideSpeedControl ? globals.slideSpeedControlMin : 1),
        max: distancePerSpeed * speed * (globals.slideSpeedControl ? globals.slideSpeedControlMax : 1),
    }
}

/**
 * Every jump the jump pads of the level allow, from each slide tile a pad can be met on: in every direction, landing
 * anywhere between the shortest and the longest jump the speed allows - anywhere within the longest one when the
 * heroes can turn in the air. A jump stops at the first pathing blocker on its way, the slide being stopped by them
 * in the air too. Only the jumps flying over a tile the hero could not be on otherwise are kept, the closest landing
 * of each tile: the others go nowhere a slide does not.
 *
 * The ground is counted flat: the jumps a slope gives, or takes, come later.
 */
export const computeProgressionJumps = (level: Level, terrain: ProgressionTerrain): ProgressionJump[] => {
    const jumps: ProgressionJump[] = []

    const monsterIds: number[] = []
    for (const [id, monster] of pairs(level.monsters.getAll())) {
        if (!monster.isDeleted() && monster.getJumpPad() !== undefined) {
            monsterIds.push(id)
        }
    }
    monsterIds.sort((a, b) => a - b)

    for (const monsterId of monsterIds) {
        const monster = level.monsters.getAll()[monsterId]
        const jumpPad = monster.getJumpPad() as number

        const padTiles: number[] = []
        const isPadTile: { [tileIndex: number]: boolean | undefined } = {}

        monster.forEachPossiblePosition((x, y) => {
            const tileIndex = tileIndexOf(worldToTile(x), worldToTile(y))

            if (!isPadTile[tileIndex]) {
                isPadTile[tileIndex] = true
                padTiles.push(tileIndex)
            }
        })

        for (const padTile of padTiles) {
            const slideTerrain = terrain.terrainTypeAt(padTile)

            if (!(slideTerrain instanceof TerrainTypeSlide) || !terrain.isPracticable(padTile)) {
                continue
            }

            const range = computeJumpRange(jumpPad, slideTerrain)

            if (range.max < Constants.LARGEUR_CASE) {
                continue
            }

            const minDistance = globals.CAN_TURN_IN_AIR ? JUMP_TRACE_STEP : range.min
            const x0 = tileToWorldCenter(tileIndexTx(padTile))
            const y0 = tileToWorldCenter(tileIndexTy(padTile))

            const jumpByLanding: { [tileIndex: number]: ProgressionJump | undefined } = {}
            const landings: number[] = []

            for (let i = 0; i < NB_JUMP_DIRECTIONS; i++) {
                const angle = (2 * Math.PI * i) / NB_JUMP_DIRECTIONS
                const cos = Cos(angle)
                const sin = Sin(angle)

                // the tiles flown over so far in that direction, and where along it they start
                const flownTiles: number[] = []
                const flownDistances: number[] = []
                let lastTile = padTile

                for (
                    let distance = JUMP_TRACE_STEP;
                    distance <= range.max + JUMP_TRACE_STEP / 2;
                    distance += JUMP_TRACE_STEP
                ) {
                    const d = distance > range.max ? range.max : distance
                    const x = x0 + d * cos
                    const y = y0 + d * sin

                    if (isPathingBlockedAt(x, y)) {
                        break
                    }

                    const tileIndex = tileIndexOf(worldToTile(x), worldToTile(y))

                    if (tileIndex !== lastTile) {
                        lastTile = tileIndex

                        if (!terrain.isPracticable(tileIndex)) {
                            flownTiles.push(tileIndex)
                            flownDistances.push(d)
                        }
                    }

                    if (
                        d < minDistance ||
                        flownTiles.length === 0 ||
                        tileIndex === padTile ||
                        !terrain.isPracticable(tileIndex)
                    ) {
                        continue
                    }

                    const cost = d / Constants.LARGEUR_CASE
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
                        jump.flownRatios.push(flownDistances[k] / d)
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
        }
    }

    return jumps
}
