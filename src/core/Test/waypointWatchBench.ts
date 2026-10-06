import { Timer } from 'w3ts'
import { globals } from '../../../globals'
import { createTimer } from '../../Utils/mapUtils'
import { Text } from '../01_libraries/Text'
import { arrivalWatchTiming, countPlannedArrivalChecks } from '../04_STRUCTURES/Monster/ArrivalWatch'
import { IssueMoveOrderForLongDistance, LongDistanceMoveOrder } from '../04_STRUCTURES/Monster/LongDistanceMoveOrder'
import { MECRegion, regionWatchTiming } from '../04_STRUCTURES/Region/MECRegion'
import { Natives } from '../wc3_natives_unsecured/Natives'

/**
 * -debugWaypointWatchBench: what the waypoint watch of the long distance moves costs, on its own.
 *
 * Units nothing else in the game knows of - not monsters, in no level, with no immolation nor contact check - cross
 * the map from its left edge to its right one. Watched, each walks it through a real LongDistanceMoveOrder, as a
 * spawned monster does, its waypoints watched by the arrival watch (ArrivalWatch) - which stops once it is there.
 * Not watched, the same units stand still: what is left between the two runs is the watch, and the walk of hidden
 * units. They are hidden, so that drawing them weighs on neither run.
 *
 * The time of the region watch (MECRegion) is told too: the waypoints used to be watched by it, and the spawn zones
 * and hide regions still are.
 */

const UNIT_TYPE = FourCC('hfoo')
const MOVE_SPEED = 300
const EDGE_MARGIN = 256
const REPORT_PERIOD = 5

const units: unit[] = []
const moveOrders: LongDistanceMoveOrder[] = []
let reportTimer: Timer | null = null

export const stopWaypointWatchBench = () => {
    for (const moveOrder of moveOrders) {
        moveOrder.destroy()
    }
    moveOrders.length = 0

    for (const u of units) {
        RemoveUnit(u)
    }
    units.length = 0

    reportTimer?.destroy()
    reportTimer = null
    regionWatchTiming.enabled = false
    arrivalWatchTiming.enabled = false
}

const resetTimings = () => {
    regionWatchTiming.seconds = 0
    regionWatchTiming.ticks = 0
    arrivalWatchTiming.seconds = 0
    arrivalWatchTiming.ticks = 0
}

const toMsPerSecond = (seconds: number) => string.format('%.1f', (seconds * 1000) / REPORT_PERIOD)

export const startWaypointWatchBench = (count: number, watched: boolean) => {
    stopWaypointWatchBench()

    const startX = globals.MAP_MIN_X + EDGE_MARGIN
    const endX = globals.MAP_MAX_X - EDGE_MARGIN
    const minY = globals.MAP_MIN_Y + EDGE_MARGIN
    const spacingY = (globals.MAP_MAX_Y - EDGE_MARGIN - minY) / Math.max(1, count - 1)

    for (let i = 0; i < count; i++) {
        const y = minY + i * spacingY
        const u = CreateUnit(Natives.UPlayer(PLAYER_NEUTRAL_PASSIVE), UNIT_TYPE, startX, y, 0)
        if (!u) {
            continue
        }

        UnitAddAbility(u, FourCC('Aloc'))
        SetUnitPathing(u, false)
        SetUnitMoveSpeed(u, MOVE_SPEED)
        ShowUnit(u, false)
        units.push(u)

        if (watched) {
            const moveOrder = IssueMoveOrderForLongDistance(u, endX, y, false)
            if (moveOrder instanceof LongDistanceMoveOrder) {
                moveOrders.push(moveOrder)
            }
        }
    }

    resetTimings()
    regionWatchTiming.enabled = true
    arrivalWatchTiming.enabled = true

    reportTimer = createTimer(REPORT_PERIOD, true, () => {
        let nbRegions = 0
        for (const [_] of pairs(MECRegion.allMecRegions)) {
            nbRegions++
        }

        Text.mkA(
            `waypoint watch bench: ${units.length} units, ${watched ? 'watched' : 'not watched'} - ` +
                `arrival watch ${toMsPerSecond(arrivalWatchTiming.seconds)} ms per second (${countPlannedArrivalChecks()} checks planned), ` +
                `region watch ${toMsPerSecond(regionWatchTiming.seconds)} ms per second (${nbRegions} regions)`
        )

        resetTimings()
    })
}
