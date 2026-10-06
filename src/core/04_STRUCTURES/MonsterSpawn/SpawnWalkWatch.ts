import { MAX_TICKS_BETWEEN_CHECKS, PlannedCheck, planCheck, ticksToCover } from '../Monster/PlannedChecks'
import { MECRegion, segmentInsideInterval } from '../Region/MECRegion'

/**
 * What a monster of a spawn crosses on the line it walks: the edge of its spawn zone, where it is removed, and its
 * spawn's hide regions, which hide it while it is inside.
 *
 * The spawn zone and every hide region used to watch every monster of the spawn every 0.05 s. A monster walks a
 * straight line, though (no pathing, every waypoint of its order on that line), so where it crosses each of them is
 * known when it starts: the stretch of the line inside each region, every region being convex. Its watch only looks
 * where it is when it can be reaching the next of these crossings - planned from the distance left and its speed,
 * with the other checks of walking units (PlannedChecks) - and does what is to be done there.
 */

type SpawnWalkEventKind = 'enterHideRegion' | 'leaveHideRegion' | 'leaveSpawnZone'

/**
 * What the spawn does at the crossings: a watch only knows the monster's line. Hidden as it enters its first hide
 * region, shown again as it leaves its last one - counted, so that the shape of a region never has a say in it.
 */
export interface SpawnWalkOwner {
    hideWalkingMonster(monsterUnit: unit): void
    showWalkingMonster(monsterUnit: unit): void
    onMonsterLeavingSpawnZone(monsterUnit: unit): void
}

/** The order the crossings at the same point are done in: removed last, once hidden or shown */
const KIND_ORDER: { [kind in SpawnWalkEventKind]: number } = {
    leaveHideRegion: 0,
    enterHideRegion: 1,
    leaveSpawnZone: 2,
}

export class SpawnWalkWatch implements PlannedCheck {
    private version = 0
    private unit: unit | undefined = undefined

    private startX = 0
    private startY = 0
    private endX = 0
    private endY = 0
    /** The direction it walks in, of length 1: how far along its line it is is its position projected on it */
    private dirX = 0
    private dirY = 0

    /** Its crossings, ordered along its line: how far from its start, and what happens there */
    private eventDistances: number[] = []
    private eventKinds: SpawnWalkEventKind[] = []
    private eventRegionIds: number[] = []
    private nextEvent = 0
    /** How many hide regions it is in */
    private hideRegionsInside = 0

    constructor(private readonly owner: SpawnWalkOwner) {}

    getVersion() {
        return this.version
    }

    /**
     * Watches the unit walking from where it stands to (endX, endY): the crossings it is already past are done at
     * once. spawnZone undefined for a monster not removed by leaving it (a timed unspawn).
     */
    watch(u: unit, endX: number, endY: number, spawnZone: MECRegion | undefined, hideRegions: MECRegion[]) {
        this.version++
        this.unit = u
        this.startX = GetUnitX(u)
        this.startY = GetUnitY(u)
        this.endX = endX
        this.endY = endY
        this.hideRegionsInside = 0
        this.eventDistances.length = 0
        this.eventKinds.length = 0
        this.eventRegionIds.length = 0
        this.nextEvent = 0

        const deltaX = endX - this.startX
        const deltaY = endY - this.startY
        const length = SquareRoot(deltaX * deltaX + deltaY * deltaY)
        this.dirX = length > 0 ? deltaX / length : 0
        this.dirY = length > 0 ? deltaY / length : 0

        for (const hideRegion of hideRegions) {
            if (hideRegion.getSegmentInsideInterval(this.startX, this.startY, endX, endY)) {
                const tOut = segmentInsideInterval.tOut
                this.addEvent(segmentInsideInterval.tIn * length, 'enterHideRegion', hideRegion.getId())
                if (tOut < 1) {
                    this.addEvent(tOut * length, 'leaveHideRegion', hideRegion.getId())
                }
            }
        }

        if (spawnZone) {
            // left where the line goes out of it - at once if it does not start inside, as it was ever seen
            const startsInside =
                spawnZone.getSegmentInsideInterval(this.startX, this.startY, endX, endY) &&
                segmentInsideInterval.tIn === 0
            if (!startsInside) {
                this.addEvent(0, 'leaveSpawnZone', spawnZone.getId())
            } else if (segmentInsideInterval.tOut < 1) {
                this.addEvent(segmentInsideInterval.tOut * length, 'leaveSpawnZone', spawnZone.getId())
            }
        }

        this.checkFrom(0)
    }

    /**
     * Watched again from where it stands, towards the same end: its spawn's regions changed. Whether it is hidden is
     * the owner's to set right before, the hide regions it starts in hiding it again.
     */
    watchAgain(spawnZone: MECRegion | undefined, hideRegions: MECRegion[]) {
        this.unit && this.watch(this.unit, this.endX, this.endY, spawnZone, hideRegions)
    }

    /** No more watching, its unit gone: its crossings are not done any more */
    stop() {
        this.version++
        this.unit = undefined
    }

    check() {
        const u = this.unit
        if (!u) {
            return
        }

        // removed: its corpse gone, as a dead monster's is - it left its zone, as the region watch saw it
        if (GetUnitTypeId(u) === 0) {
            const version = this.version
            this.owner.onMonsterLeavingSpawnZone(u)
            this.version === version && this.stop()
            return
        }

        // a corpse does not walk: looked at again a while later, until it is gone
        if (!IsUnitAliveBJ(u)) {
            planCheck(this, MAX_TICKS_BETWEEN_CHECKS)
            return
        }

        const progress = (GetUnitX(u) - this.startX) * this.dirX + (GetUnitY(u) - this.startY) * this.dirY
        this.checkFrom(progress)
    }

    private checkFrom(progress: number) {
        const version = this.version
        const u = this.unit!

        while (this.nextEvent < this.eventDistances.length && this.eventDistances[this.nextEvent] <= progress) {
            const kind = this.eventKinds[this.nextEvent]
            this.nextEvent++
            this.doEvent(u, kind)

            // removed by its spawn, or watched again from where it stands
            if (this.version !== version) {
                return
            }
        }

        // nothing more to cross: not planned any more, but still its unit's, to be watched again if its regions change
        if (this.nextEvent >= this.eventDistances.length) {
            return
        }

        planCheck(this, ticksToCover(this.eventDistances[this.nextEvent] - progress, GetUnitMoveSpeed(u)))
    }

    private doEvent(u: unit, kind: SpawnWalkEventKind) {
        if (kind === 'enterHideRegion') {
            this.hideRegionsInside++
            this.hideRegionsInside === 1 && this.owner.hideWalkingMonster(u)
        } else if (kind === 'leaveHideRegion') {
            this.hideRegionsInside--
            this.hideRegionsInside === 0 && this.owner.showWalkingMonster(u)
        } else {
            this.owner.onMonsterLeavingSpawnZone(u)
        }
    }

    /** Kept ordered along the line, then by kind, then by region: the same order on every machine */
    private addEvent(distance: number, kind: SpawnWalkEventKind, regionId: number) {
        let i = this.eventDistances.length
        while (i > 0 && this.isAfter(i - 1, distance, kind, regionId)) {
            this.eventDistances[i] = this.eventDistances[i - 1]
            this.eventKinds[i] = this.eventKinds[i - 1]
            this.eventRegionIds[i] = this.eventRegionIds[i - 1]
            i--
        }
        this.eventDistances[i] = distance
        this.eventKinds[i] = kind
        this.eventRegionIds[i] = regionId
    }

    private isAfter(index: number, distance: number, kind: SpawnWalkEventKind, regionId: number) {
        const otherDistance = this.eventDistances[index]
        if (otherDistance !== distance) {
            return otherDistance > distance
        }
        const otherKind = KIND_ORDER[this.eventKinds[index]]
        if (otherKind !== KIND_ORDER[kind]) {
            return otherKind > KIND_ORDER[kind]
        }
        return this.eventRegionIds[index] > regionId
    }
}
