import { MAX_TICKS_BETWEEN_CHECKS, PlannedCheck, planCheck, ticksToCover } from '../Monster/PlannedChecks'
import { MECRegion, segmentInsideInterval } from '../Region/MECRegion'

/**
 * What a monster of a spawn crosses on the line it walks: the edge of its spawn zone, where it is removed, its spawn's
 * hide regions, which hide it while it is inside, and the ends of the parts of its walk, each walked at its own speed.
 *
 * The spawn zone and every hide region used to watch every monster of the spawn every 0.05 s, and the spawn looked at
 * every monster as often for the part of its walk it was in. A monster walks a
 * straight line, though (no pathing, every waypoint of its order on that line), so where it crosses each of them is
 * known when it starts: the stretch of the line inside each region, every region being convex. Its watch only looks
 * where it is when it can be reaching the next of these crossings - planned from the distance left and its speed,
 * with the other checks of walking units (PlannedChecks) - and does what is to be done there.
 */

type SpawnWalkEventKind = 'enterSpeedPart' | 'enterHideRegion' | 'leaveHideRegion' | 'leaveSpawnZone'

/**
 * What the spawn does at the crossings: a watch only knows the monster's line. Hidden as it enters its first hide
 * region, shown again as it leaves its last one - counted, so that the shape of a region never has a say in it.
 */
export interface SpawnWalkOwner {
    hideWalkingMonster(monsterUnit: unit): void
    showWalkingMonster(monsterUnit: unit): void
    onMonsterLeavingSpawnZone(monsterUnit: unit): void
    /** The part of its walk it reached, from 1: it set off at the speed of the first */
    onMonsterEnteringSpeedPart(monsterUnit: unit, part: number): void
}

/** The order the crossings at the same point are done in: removed last, once hidden or shown */
const KIND_ORDER: { [kind in SpawnWalkEventKind]: number } = {
    enterSpeedPart: 0,
    leaveHideRegion: 1,
    enterHideRegion: 2,
    leaveSpawnZone: 3,
}

export class SpawnWalkWatch implements PlannedCheck {
    private version = 0
    private unit: unit | undefined = undefined

    /** Where it set off from: how far along its line it is is its position projected on it, from there */
    private startX = 0
    private startY = 0
    private endX = 0
    private endY = 0
    /** The direction it walks in, of length 1 */
    private dirX = 0
    private dirY = 0
    /**
     * The hitbox offset of its monster type: where its model is from its unit, which is what crosses the regions (the
     * line and its end are the ones of the model)
     */
    private offsetX = 0
    private offsetY = 0
    /** The parts of its walk, walked each at its own speed: as long as each other, from its start */
    private speedPartLength = 0
    private nbSpeedParts = 1

    /** Its crossings, ordered along its line: how far from its start, what happens there, and to what region or part */
    private eventDistances: number[] = []
    private eventKinds: SpawnWalkEventKind[] = []
    private eventKeys: number[] = []
    private nextEvent = 0
    /** How many hide regions it is in */
    private hideRegionsInside = 0

    constructor(private readonly owner: SpawnWalkOwner) {}

    getVersion() {
        return this.version
    }

    /**
     * Watches the unit walking from where it stands to (endX, endY), cut into nbSpeedParts parts speedPartLength long:
     * the crossings it is already past are done at once. spawnZone undefined for a monster not removed by leaving it
     * (a timed unspawn).
     */
    watch(
        u: unit,
        endX: number,
        endY: number,
        speedPartLength: number,
        nbSpeedParts: number,
        spawnZone: MECRegion | undefined,
        hideRegions: MECRegion[],
        offsetX = 0,
        offsetY = 0
    ) {
        this.unit = u
        this.offsetX = offsetX
        this.offsetY = offsetY
        this.startX = GetUnitX(u) + offsetX
        this.startY = GetUnitY(u) + offsetY
        this.endX = endX
        this.endY = endY
        this.speedPartLength = speedPartLength
        this.nbSpeedParts = nbSpeedParts

        const deltaX = endX - this.startX
        const deltaY = endY - this.startY
        const length = SquareRoot(deltaX * deltaX + deltaY * deltaY)
        this.dirX = length > 0 ? deltaX / length : 0
        this.dirY = length > 0 ? deltaY / length : 0

        this.planCrossings(spawnZone, hideRegions)
    }

    /**
     * Watched again from where it stands, towards the same end and from the same start: its spawn's regions changed.
     * Whether it is hidden is the owner's to set right before, the hide regions it stands in hiding it again.
     */
    watchAgain(spawnZone: MECRegion | undefined, hideRegions: MECRegion[]) {
        this.unit && this.planCrossings(spawnZone, hideRegions)
    }

    /** Its crossings worked out from where it stands, those it is at done at once, the speed parts it is past too */
    private planCrossings(spawnZone: MECRegion | undefined, hideRegions: MECRegion[]) {
        const u = this.unit!
        this.version++
        this.hideRegionsInside = 0
        this.eventDistances.length = 0
        this.eventKinds.length = 0
        this.eventKeys.length = 0
        this.nextEvent = 0

        // the regions are crossed from where it stands, their crossings told from its start
        const x = GetUnitX(u) + this.offsetX
        const y = GetUnitY(u) + this.offsetY
        const progress = this.progressOf(x, y)
        const deltaX = this.endX - x
        const deltaY = this.endY - y
        const length = SquareRoot(deltaX * deltaX + deltaY * deltaY)

        for (let part = 1; part < this.nbSpeedParts; part++) {
            this.addEvent(part * this.speedPartLength, 'enterSpeedPart', part)
        }

        for (const hideRegion of hideRegions) {
            if (hideRegion.getSegmentInsideInterval(x, y, this.endX, this.endY)) {
                const tOut = segmentInsideInterval.tOut
                this.addEvent(progress + segmentInsideInterval.tIn * length, 'enterHideRegion', hideRegion.getId())
                if (tOut < 1) {
                    this.addEvent(progress + tOut * length, 'leaveHideRegion', hideRegion.getId())
                }
            }
        }

        if (spawnZone) {
            // left where the line goes out of it - at once if it does not stand inside, as it was ever seen
            const standsInside =
                spawnZone.getSegmentInsideInterval(x, y, this.endX, this.endY) && segmentInsideInterval.tIn === 0
            if (!standsInside) {
                this.addEvent(progress, 'leaveSpawnZone', spawnZone.getId())
            } else if (segmentInsideInterval.tOut < 1) {
                this.addEvent(progress + segmentInsideInterval.tOut * length, 'leaveSpawnZone', spawnZone.getId())
            }
        }

        this.checkFrom(progress)
    }

    private progressOf(x: number, y: number) {
        return (x - this.startX) * this.dirX + (y - this.startY) * this.dirY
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

        this.checkFrom(this.progressOf(GetUnitX(u) + this.offsetX, GetUnitY(u) + this.offsetY))
    }

    private checkFrom(progress: number) {
        const version = this.version
        const u = this.unit!

        while (this.nextEvent < this.eventDistances.length && this.eventDistances[this.nextEvent] <= progress) {
            const kind = this.eventKinds[this.nextEvent]
            const key = this.eventKeys[this.nextEvent]
            this.nextEvent++
            this.doEvent(u, kind, key)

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

    private doEvent(u: unit, kind: SpawnWalkEventKind, key: number) {
        if (kind === 'enterSpeedPart') {
            this.owner.onMonsterEnteringSpeedPart(u, key)
        } else if (kind === 'enterHideRegion') {
            this.hideRegionsInside++
            this.hideRegionsInside === 1 && this.owner.hideWalkingMonster(u)
        } else if (kind === 'leaveHideRegion') {
            this.hideRegionsInside--
            this.hideRegionsInside === 0 && this.owner.showWalkingMonster(u)
        } else {
            this.owner.onMonsterLeavingSpawnZone(u)
        }
    }

    /** Kept ordered along the line, then by kind, then by region or part: the same order on every machine */
    private addEvent(distance: number, kind: SpawnWalkEventKind, key: number) {
        let i = this.eventDistances.length
        while (i > 0 && this.isAfter(i - 1, distance, kind, key)) {
            this.eventDistances[i] = this.eventDistances[i - 1]
            this.eventKinds[i] = this.eventKinds[i - 1]
            this.eventKeys[i] = this.eventKeys[i - 1]
            i--
        }
        this.eventDistances[i] = distance
        this.eventKinds[i] = kind
        this.eventKeys[i] = key
    }

    private isAfter(index: number, distance: number, kind: SpawnWalkEventKind, key: number) {
        const otherDistance = this.eventDistances[index]
        if (otherDistance !== distance) {
            return otherDistance > distance
        }
        const otherKind = KIND_ORDER[this.eventKinds[index]]
        if (otherKind !== KIND_ORDER[kind]) {
            return otherKind > KIND_ORDER[kind]
        }
        return this.eventKeys[index] > key
    }
}
