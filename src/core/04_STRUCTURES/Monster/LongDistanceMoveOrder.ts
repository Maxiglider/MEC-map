import { Constants } from 'core/01_libraries/Constants'
import { MemoryHandler } from '../../../Utils/MemoryHandler'
import { arrayPush } from '../../01_libraries/Basic_functions'
import { ArrivalWatch } from './ArrivalWatch'
import { issueMonsterPointOrder } from './Monster_functions'

export function init_LongDistanceMoveOrder_garbageCollector() {
    const triggerInterval = 10 // 10 seconds
    TimerStart(CreateTimer(), triggerInterval, true, () => {
        for (const [_, longDistanceMoveOrder] of pairs(LongDistanceMoveOrder.ordersInSequence)) {
            longDistanceMoveOrder.destroyIfObsolete()
        }
    })
}

/**
 * Issues an order to a unit to move to a point, with intermediate waypoints if the distance is too long.
 * @param whichUnit The unit to issue the move order to.
 * @param x The x-coordinate of the destination point.
 * @param y The y-coordinate of the destination point.
 * @param automaticallyDestroyLongMoveOrderAtEndOfMvt If true, the LongDistanceMoveOrder instance will be automatically destroyed at the end of the movement. If false, it will need to be destroyed manually by calling the destroy() method on the LongDistanceMoveOrder instance. Default is true.
 * @returns True if the order was successfully issued, false otherwise.
 */
export const IssueMoveOrderForLongDistance = (
    whichUnit: unit,
    x: number,
    y: number,
    automaticallyDestroyLongMoveOrderAtEndOfMvt = true
): boolean | LongDistanceMoveOrder => {
    if (!whichUnit || !IsUnitAliveBJ(whichUnit)) {
        return false
    }

    // Determinate if we can handle the move in one go (short distance or vertical/horizontal move)
    const startX = GetUnitX(whichUnit)
    const startY = GetUnitY(whichUnit)
    const deltaX = x - startX
    const deltaY = y - startY

    const distance = SquareRoot(deltaX * deltaX + deltaY * deltaY)
    let simpleMove = distance <= Constants.MAX_DISTANCE_PER_MOVE_ORDER

    if (simpleMove) {
        issueMonsterPointOrder(whichUnit, 'move', x, y)
        return true
    } else {
        // Handle long distance move with intermediate waypoints
        return MemoryHandler.getEmptyClass(
            LongDistanceMoveOrder,
            whichUnit,
            x,
            y,
            automaticallyDestroyLongMoveOrderAtEndOfMvt
        )
    }
}

export class LongDistanceMoveOrder {
    /**
     * The orders not destroyed yet, keyed by the order they were made in, which is what is walked: every machine
     * goes through it alike, unlike handle ids, which Lua recycles on each machine at its own pace.
     */
    static ordersInSequence: { [sequence: number]: LongDistanceMoveOrder } = {}
    private static lastSequence = 0

    private sequence: number

    private unit: unit
    private destinationX: number
    private destinationY: number
    private waypointsX = MemoryHandler.getEmptyArray<number>()
    private waypointsY = MemoryHandler.getEmptyArray<number>()
    private arrivalWatch: ArrivalWatch
    private currentWaypointIndex: number
    private automaticallyDestroyAtEndOfMvt: boolean

    constructor(whichUnit: unit, x: number, y: number, automaticallyDestroyAtEndOfMvt = true) {
        this.unit = whichUnit
        this.destinationX = x
        this.destinationY = y
        this.automaticallyDestroyAtEndOfMvt = automaticallyDestroyAtEndOfMvt

        if (!whichUnit || !IsUnitAliveBJ(whichUnit)) {
            throw new Error('LongDistanceMoveOrder: whichUnit is invalid or dead')
        }

        LongDistanceMoveOrder.lastSequence++
        this.sequence = LongDistanceMoveOrder.lastSequence
        LongDistanceMoveOrder.ordersInSequence[this.sequence] = this

        // not pooled, unlike the order: a check still planned for a destroyed order finds its watch stopped
        this.arrivalWatch = new ArrivalWatch(() => this.issueMoveOrderToNextWaypoint())

        this.calculateWaypoints()

        this.currentWaypointIndex = -1
        this.issueMoveOrderToNextWaypoint()
    }

    private calculateWaypoints() {
        const startX = GetUnitX(this.unit)
        const startY = GetUnitY(this.unit)
        const deltaX = this.destinationX - startX
        const deltaY = this.destinationY - startY
        const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY)

        const steps = Math.ceil(distance / Constants.MAX_DISTANCE_PER_MOVE_ORDER)

        for (let i = 1; i <= steps; i++) {
            const t = I2R(i) / I2R(steps)
            const waypointX = startX + t * deltaX
            const waypointY = startY + t * deltaY
            arrayPush(this.waypointsX, waypointX)
            arrayPush(this.waypointsY, waypointY)
        }
    }

    // The last waypoint, the destination, is watched as the others: a unit stopped on its last leg is sent on too
    private issueMoveOrderToNextWaypoint() {
        this.currentWaypointIndex++

        if (this.currentWaypointIndex < this.waypointsX.length) {
            const x = this.waypointsX[this.currentWaypointIndex]
            const y = this.waypointsY[this.currentWaypointIndex]

            if (x === undefined || y === undefined) {
                this.walkStraightToDestination()
                return
            }

            this.arrivalWatch.walkTo(this.unit, x, y)
        } else {
            this.arrivalWatch.stop()
            this.automaticallyDestroyAtEndOfMvt && this.destroy()
        }
    }

    /**
     * A waypoint found missing: the unit stood there for good, its order failing (IssuePointOrder: bad argument #4).
     * Every waypoint is on the line to the destination, so it walks there in one leg, the watch giving the order again
     * if it stops; what the arrays held is told, to find what emptied them.
     */
    private walkStraightToDestination() {
        print(
            `LongDistanceMoveOrder ${this.sequence}: waypoint ${this.currentWaypointIndex} missing ` +
                `(${this.waypointsX.length} x, ${this.waypointsY.length} y): straight to its destination`
        )

        this.currentWaypointIndex = this.waypointsX.length - 1
        this.arrivalWatch.walkTo(this.unit, this.destinationX, this.destinationY)
    }

    public destroy() {
        delete LongDistanceMoveOrder.ordersInSequence[this.sequence]

        this.arrivalWatch.stop()

        MemoryHandler.destroyArray(this.waypointsX)
        MemoryHandler.destroyArray(this.waypointsY)

        MemoryHandler.destroyClassObject(this, this.constructor.name)
    }

    /**
     * Only for an order destroyed at the end of its move: one kept is destroyed by whoever keeps it (MonsterSpawn),
     * and destroying it here once its unit died left that owner holding an order the pool then handed to another
     * unit - which the owner destroyed in its turn, leaving that other unit standing at a waypoint.
     */
    public destroyIfObsolete() {
        if (this.automaticallyDestroyAtEndOfMvt && !IsUnitAliveBJ(this.unit)) {
            this.destroy()
        }
    }
}
