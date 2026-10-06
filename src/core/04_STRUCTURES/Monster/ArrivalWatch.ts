import { getUdgEscapers, globals } from '../../../../globals'
import { Constants } from '../../01_libraries/Constants'
import { DefineDrawLineType, DrawLine } from '../../01_libraries/Draw_lines'
import { udg_colorCode } from '../../01_libraries/Init_colorCodes'
import { Text } from '../../01_libraries/Text'

/**
 * A unit sent walking to a point, and told when it gets there - the waypoints of the long distance moves
 * (LongDistanceMoveOrder) and of the multiple patrols.
 *
 * Each used to have a MEC region watching its unit every 0.05 s, which cost the same whether the unit was a second
 * from its point or ten: some 2.6 µs a unit a check, 210 ms of every second for 4000 units (-debugWaypointWatchBench).
 * A watch is checked instead when its unit can be about to arrive, worked out from the distance left and its speed,
 * and planned again from there if it is not: a few checks a leg, which the speed changing on the way does not fool.
 *
 * A check also gives the order again to a unit that is not walking any more although it is not there, whatever
 * stopped it: a monster left standing for good at a waypoint was what the region watch could not help. Nothing is
 * meant to stop it, so it is told in orange whenever an admin is in the game, once a walk.
 *
 * Every check is planned on one timer, in a table of ticks walked by index, its checks in the order they were
 * planned: every machine goes through them alike.
 */

/** The period of the one timer every watch is checked on */
const CHECK_PERIOD = 0.05
/** How close to its point a unit counts as there: half the side of the square that used to watch it */
const ARRIVAL_DISTANCE = 32
/** The share of the time its unit needs to arrive at the speed it has that a check waits: arriving faster is rare */
const ESTIMATE_SHARE = 0.9
/** The longest wait between two checks, in ticks: a unit sped up meanwhile never waits longer at its point */
const MAX_TICKS_BETWEEN_CHECKS = 20
/** OrderId('move'), not asked to the engine at load */
const ORDER_MOVE = 851986

/**
 * The time the checks take, summed while enabled (-debugWaypointWatchBench). Read from os.clock, each machine its
 * own: displayed only, never deciding anything.
 */
export const arrivalWatchTiming = { enabled: false, seconds: 0, ticks: 0 }

let currentTick = 0
/** By tick: the watches to check then, and the version each was planned at - a later one means planned again since */
const watchesByTick: { [tick: number]: ArrivalWatch[] } = {}
const versionsByTick: { [tick: number]: number[] } = {}
/** The arrays of the ticks gone by, kept to be used again rather than left to the garbage collector */
const spareWatchArrays: ArrivalWatch[][] = []
const spareVersionArrays: number[][] = []

const schedule = (watch: ArrivalWatch, ticks: number) => {
    const tick = currentTick + Math.max(1, Math.min(MAX_TICKS_BETWEEN_CHECKS, ticks))

    let watches = watchesByTick[tick]
    let versions = versionsByTick[tick]
    if (!watches) {
        watches = spareWatchArrays.pop() ?? []
        versions = spareVersionArrays.pop() ?? []
        watchesByTick[tick] = watches
        versionsByTick[tick] = versions
    }

    watches.push(watch)
    versions.push(watch.getVersion())
}

const onTick = () => {
    const start = arrivalWatchTiming.enabled ? os.clock() : 0

    currentTick++

    const watches = watchesByTick[currentTick]
    if (watches) {
        const versions = versionsByTick[currentTick]
        delete watchesByTick[currentTick]
        delete versionsByTick[currentTick]

        // checked one by one, so that one failing does not leave the others unchecked, their units standing for good
        for (let i = 0; i < watches.length; i++) {
            const watch = watches[i]
            if (watch.getVersion() === versions[i]) {
                const [ok, error] = pcall(() => watch.check())
                if (!ok) {
                    print('Error caught: ArrivalWatch: ' + tostring(error))
                }
            }
        }

        watches.length = 0
        versions.length = 0
        spareWatchArrays.push(watches)
        spareVersionArrays.push(versions)
    }

    if (arrivalWatchTiming.enabled) {
        arrivalWatchTiming.seconds += os.clock() - start
        arrivalWatchTiming.ticks++
    }
}

export const init_ArrivalWatch = () => {
    TimerStart(CreateTimer(), CHECK_PERIOD, true, onTick)
}

/** How many checks are planned, for -debugWaypointWatchBench: some are of watches planned again since */
export const countPlannedArrivalChecks = () => {
    let count = 0
    for (const [_, watches] of pairs(watchesByTick)) {
        count += watches.length
    }
    return count
}

const isAnAdminInGame = () => {
    for (const [_, escaper] of pairs(getUdgEscapers().getAll())) {
        if (escaper.isMaximaxou()) {
            return true
        }
    }
    return false
}

export class ArrivalWatch {
    private version = 0
    private unit: unit | undefined = undefined
    private targetX = 0
    private targetY = 0
    private debugLines: lightning[] = []
    private lostOrderWarned = false

    /** @param onArrival called once its unit is at its point: it may send it on to another, or let it be */
    constructor(private readonly onArrival: () => void) {}

    getVersion = () => this.version

    /** Orders the unit to walk to (x, y), and calls onArrival once it is there - any walk it was watched on forgotten */
    walkTo(u: unit, x: number, y: number) {
        this.version++
        this.unit = u
        this.targetX = x
        this.targetY = y
        this.lostOrderWarned = false

        IssuePointOrder(u, 'move', x, y)
        this.drawDebug()
        this.planFrom(this.distanceLeft(u))
    }

    /** No more watching: what it walks to is not told any more */
    stop() {
        this.version++
        this.unit = undefined
        this.clearDebug()
    }

    check() {
        const u = this.unit
        if (!u) {
            return
        }

        // removed or dead: nothing to watch any more - a monster killed comes back as a new unit, sent walking again
        if (GetUnitTypeId(u) === 0 || !IsUnitAliveBJ(u)) {
            this.stop()
            return
        }

        const distance = this.distanceLeft(u)
        if (distance <= ARRIVAL_DISTANCE) {
            const version = this.version
            this.onArrival()
            if (this.version === version) {
                this.stop()
            }
            return
        }

        // a paused unit until let go: looked at again a while later, not ordered
        if (IsUnitPaused(u)) {
            schedule(this, MAX_TICKS_BETWEEN_CHECKS)
            return
        }

        const order = GetUnitCurrentOrder(u)
        if (order !== ORDER_MOVE) {
            IssuePointOrder(u, 'move', this.targetX, this.targetY)
            this.warnLostOrder(u, order)
        }

        this.planFrom(distance)
    }

    private warnLostOrder(u: unit, order: number) {
        if (this.lostOrderWarned || !isAnAdminInGame()) {
            return
        }
        this.lostOrderWarned = true

        Text.A(
            udg_colorCode[Constants.ORANGE] +
                `Warning: ${GetUnitName(u)} stopped walking at (${R2I(GetUnitX(u))}, ${R2I(GetUnitY(u))}) before ` +
                `(${R2I(this.targetX)}, ${R2I(this.targetY)}), its order being ${order}: its move order is given again`
        )
    }

    private distanceLeft(u: unit) {
        const deltaX = this.targetX - GetUnitX(u)
        const deltaY = this.targetY - GetUnitY(u)
        return SquareRoot(deltaX * deltaX + deltaY * deltaY)
    }

    private planFrom(distance: number) {
        const speed = this.unit ? GetUnitMoveSpeed(this.unit) : 0
        const ticks =
            speed > 0
                ? Math.floor((((distance - ARRIVAL_DISTANCE) / speed) * ESTIMATE_SHARE) / CHECK_PERIOD)
                : MAX_TICKS_BETWEEN_CHECKS
        schedule(this, ticks)
    }

    /** The square the unit counts as there in, while -debugLongDistanceMoves is on */
    private drawDebug() {
        this.clearDebug()

        if (!globals.debugLongDistanceMoves) {
            return
        }

        const minX = this.targetX - ARRIVAL_DISTANCE
        const maxX = this.targetX + ARRIVAL_DISTANCE
        const minY = this.targetY - ARRIVAL_DISTANCE
        const maxY = this.targetY + ARRIVAL_DISTANCE

        DefineDrawLineType('yellow', 2)
        for (const line of [
            DrawLine(minX, minY, maxX, minY),
            DrawLine(maxX, minY, maxX, maxY),
            DrawLine(maxX, maxY, minX, maxY),
            DrawLine(minX, maxY, minX, minY),
        ]) {
            line && this.debugLines.push(line)
        }
    }

    private clearDebug() {
        for (const line of this.debugLines) {
            DestroyLightning(line)
        }
        this.debugLines.length = 0
    }
}
