/**
 * Checks of walking units planned for when they can be needed, rather than made every 0.05 s whatever the unit does:
 * the arrival of a unit at its waypoint (ArrivalWatch), and what a spawned monster crosses on its line - its spawn
 * zone's edge, its hide regions (SpawnWalkWatch). A check works out from the distance left and the speed of its unit
 * when the next one is worth making.
 *
 * Every check is planned on one timer, in a table of ticks walked by index, its checks in the order they were planned:
 * every machine goes through them alike.
 */

/** The period of the one timer every check is made on */
export const CHECK_PERIOD = 0.05
/** The share of the time its unit needs to get there at the speed it has that a check waits: going faster is rare */
const ESTIMATE_SHARE = 0.9
/** The longest wait between two checks, in ticks: a unit sped up meanwhile is never seen later than this */
export const MAX_TICKS_BETWEEN_CHECKS = 20

/** Something checked at a planned tick: its version tells whether it was planned again, or stopped, since */
export interface PlannedCheck {
    getVersion(): number
    check(): void
}

/**
 * The time the checks take, summed while enabled (-debugWaypointWatchBench). Read from os.clock, each machine its
 * own: displayed only, never deciding anything.
 */
export const plannedChecksTiming = { enabled: false, seconds: 0, ticks: 0 }

let currentTick = 0
/** By tick: what to check then, and the version each was planned at */
const checksByTick: { [tick: number]: PlannedCheck[] } = {}
const versionsByTick: { [tick: number]: number[] } = {}
/** The arrays of the ticks gone by, kept to be used again rather than left to the garbage collector */
const spareCheckArrays: PlannedCheck[][] = []
const spareVersionArrays: number[][] = []

/** Plans a check of item in that many ticks, kept between 1 and MAX_TICKS_BETWEEN_CHECKS */
export const planCheck = (item: PlannedCheck, ticks: number) => {
    const tick = currentTick + Math.max(1, Math.min(MAX_TICKS_BETWEEN_CHECKS, ticks))

    let checks = checksByTick[tick]
    let versions = versionsByTick[tick]
    if (!checks) {
        checks = spareCheckArrays.pop() ?? []
        versions = spareVersionArrays.pop() ?? []
        checksByTick[tick] = checks
        versionsByTick[tick] = versions
    }

    checks.push(item)
    versions.push(item.getVersion())
}

/** The ticks a unit at that speed can take to cover that distance, short of what it needs: when to look again */
export const ticksToCover = (distance: number, speed: number) =>
    speed > 0 ? Math.floor(((distance / speed) * ESTIMATE_SHARE) / CHECK_PERIOD) : MAX_TICKS_BETWEEN_CHECKS

const onTick = () => {
    const start = plannedChecksTiming.enabled ? os.clock() : 0

    currentTick++

    const checks = checksByTick[currentTick]
    if (checks !== undefined) {
        const versions = versionsByTick[currentTick]
        delete checksByTick[currentTick]
        delete versionsByTick[currentTick]

        // made one by one, so that one failing does not leave the others unmade, their units standing for good
        for (let i = 0; i < checks.length; i++) {
            const item = checks[i]
            if (item.getVersion() === versions[i]) {
                const [ok, error] = pcall(() => item.check())
                if (!ok) {
                    print('Error caught: PlannedChecks: ' + tostring(error))
                }
            }
        }

        checks.length = 0
        versions.length = 0
        spareCheckArrays.push(checks)
        spareVersionArrays.push(versions)
    }

    if (plannedChecksTiming.enabled) {
        plannedChecksTiming.seconds += os.clock() - start
        plannedChecksTiming.ticks++
    }
}

export const init_PlannedChecks = () => {
    TimerStart(CreateTimer(), CHECK_PERIOD, true, onTick)
}

/** How many checks are planned, for -debugWaypointWatchBench: some are of items planned again since */
export const countPlannedChecks = () => {
    let count = 0
    for (const [_, checks] of pairs(checksByTick)) {
        count += checks.length
    }
    return count
}
