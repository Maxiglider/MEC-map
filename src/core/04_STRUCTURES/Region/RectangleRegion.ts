import type { OrientedBox } from '../Escaper/HeroHitbox'
import { ParallelogramRegion } from './ParallelogramRegion'

function dot(x1: number, y1: number, x2: number, y2: number): number {
    return x1 * x2 + y1 * y2
}

export class RectangleRegion extends ParallelogramRegion {
    constructor(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) {
        // Get Parallelogramm Point3 so that the Parallelogram will be a Rectangle
        const deltaX2X1 = x2 - x1
        const deltaY2Y1 = y2 - y1
        const deltaX3X1 = x3 - x1
        const deltaY3Y1 = y3 - y1

        let parallelogramX3: number
        let parallelogramY3: number
        const points1_2_denominator = deltaX2X1 * deltaX2X1 + deltaY2Y1 * deltaY2Y1
        if (points1_2_denominator === 0) {
            // Points 1 and 2 at the same spot
            parallelogramX3 = x3
            parallelogramY3 = y3
        } else {
            const t = (deltaX3X1 * deltaX2X1 + deltaY3Y1 * deltaY2Y1) / points1_2_denominator
            const Xproj3to1_2 = x1 + t * deltaX2X1
            const Yproj3to1_2 = y1 + t * deltaY2Y1
            parallelogramX3 = x1 + x3 - Xproj3to1_2
            parallelogramY3 = y1 + y3 - Yproj3to1_2
        }

        super(x1, y1, x2, y2, parallelogramX3, parallelogramY3)
    }

    /**
     * Pre-calculations for areCoordsInRegion best performance
     */
    protected areCoordsInRegionPreCalculation() {
        super.areCoordsInRegionPreCalculation()

        // Important note: dotP1P2 and dotP1P4 ahve to be declared in root class or they will be set to 0 after areCoordsInRegionPreCalculation call
        this.dotP1P2 = dot(this.deltaX2X1, this.deltaY2Y1, this.deltaX2X1, this.deltaY2Y1)
        this.dotP1P4 = dot(this.middleVectorX, this.middleVectorY, this.middleVectorX, this.middleVectorY)
    }

    areCoordsInRegion(x: number, y: number) {
        // Let's say (x, y) is point P
        const deltaPxX1 = x - this.x1
        const deltaPyY1 = y - this.y1

        const u = dot(deltaPxX1, deltaPyY1, this.deltaX2X1, this.deltaY2Y1) / this.dotP1P2
        const v = dot(deltaPxX1, deltaPyY1, this.middleVectorX, this.middleVectorY) / this.dotP1P4

        return u >= 0 && u <= 1 && v >= 0 && v <= 1
    }

    /** The corners the rectangle sits between along x and y, whatever its angle */
    getMinX() {
        return Math.min(this.x1, this.x2) + Math.min(0, this.middleVectorX)
    }

    getMaxX() {
        return Math.max(this.x1, this.x2) + Math.max(0, this.middleVectorX)
    }

    getMinY() {
        return Math.min(this.y1, this.y2) + Math.min(0, this.middleVectorY)
    }

    getMaxY() {
        return Math.max(this.y1, this.y2) + Math.max(0, this.middleVectorY)
    }

    /**
     * Squared distance from the rectangle to the segment from A to B, 0 when they meet: what a hero sliding from A to
     * B passes at. Worked out in the frame of the rectangle, where it stands from 0 to its length along P1P2 and
     * from 0 to its width along its other side.
     */
    squaredDistanceToSegment(ax: number, ay: number, bx: number, by: number): number {
        const length = Math.sqrt(this.dotP1P2)
        const width = Math.sqrt(this.dotP1P4)

        // the segment in the frame of the rectangle
        const as = dot(ax - this.x1, ay - this.y1, this.deltaX2X1, this.deltaY2Y1) / length
        const at = dot(ax - this.x1, ay - this.y1, this.middleVectorX, this.middleVectorY) / width
        const bs = dot(bx - this.x1, by - this.y1, this.deltaX2X1, this.deltaY2Y1) / length
        const bt = dot(bx - this.x1, by - this.y1, this.middleVectorX, this.middleVectorY) / width

        if (segmentCrossesBox(as, at, bs, bt, length, width)) {
            return 0
        }

        // apart, the closest points are an end of the segment or a corner of the rectangle
        return Math.min(
            squaredDistanceToBox(as, at, length, width),
            squaredDistanceToBox(bs, bt, length, width),
            squaredDistanceToSegment(0, 0, as, at, bs, bt),
            squaredDistanceToSegment(length, 0, as, at, bs, bt),
            squaredDistanceToSegment(0, width, as, at, bs, bt),
            squaredDistanceToSegment(length, width, as, at, bs, bt)
        )
    }

    /** Writes the rectangle as a box turned anyhow: its centre, its side P1P2 as u, and its half sides */
    writeBox(out: OrientedBox) {
        const length = Math.sqrt(this.dotP1P2)
        const width = Math.sqrt(this.dotP1P4)

        out.cx = this.x1 + (this.deltaX2X1 + this.middleVectorX) / 2
        out.cy = this.y1 + (this.deltaY2Y1 + this.middleVectorY) / 2
        out.ux = length > 0 ? this.deltaX2X1 / length : 1
        out.uy = length > 0 ? this.deltaY2Y1 / length : 0
        out.halfU = length / 2
        out.halfV = width / 2
    }

    /**
     * The point nearest to x, y that stands at least margin away from the rectangle, written into out: x, y itself
     * when it already does. A point inside leaves through the nearest side.
     * @return whether the point had to be moved
     */
    pushOut(x: number, y: number, margin: number, out: MutablePoint): boolean {
        const length = Math.sqrt(this.dotP1P2)
        const width = Math.sqrt(this.dotP1P4)

        // the point in the frame of the rectangle
        const s = dot(x - this.x1, y - this.y1, this.deltaX2X1, this.deltaY2Y1) / length
        const t = dot(x - this.x1, y - this.y1, this.middleVectorX, this.middleVectorY) / width

        let newS: number
        let newT: number

        const clampedS = Math.min(length, Math.max(0, s))
        const clampedT = Math.min(width, Math.max(0, t))

        if (clampedS !== s || clampedT !== t) {
            const outS = s - clampedS
            const outT = t - clampedT
            const distance = Math.sqrt(outS * outS + outT * outT)

            if (distance >= margin) {
                out.x = x
                out.y = y
                return false
            }

            newS = clampedS + (outS / distance) * margin
            newT = clampedT + (outT / distance) * margin
        } else {
            // inside: out through the nearest side
            newS = s
            newT = t
            const toSides = Math.min(s, length - s, t, width - t)

            if (toSides === s) {
                newS = -margin
            } else if (toSides === length - s) {
                newS = length + margin
            } else if (toSides === t) {
                newT = -margin
            } else {
                newT = width + margin
            }
        }

        out.x = this.x1 + (newS * this.deltaX2X1) / length + (newT * this.middleVectorX) / width
        out.y = this.y1 + (newS * this.deltaY2Y1) / length + (newT * this.middleVectorY) / width
        return true
    }
}

/** Where pushOut writes the point it gives back, so that nothing is made at each call */
export type MutablePoint = { x: number; y: number }

/** Whether the segment from A to B goes through the box from 0, 0 to sizeS, sizeT (Liang-Barsky clipping) */
function segmentCrossesBox(as: number, at: number, bs: number, bt: number, sizeS: number, sizeT: number) {
    const ds = bs - as
    const dt = bt - at
    let enter = 0
    let leave = 1

    // each side of the box as p * ratio <= q
    const p = [-ds, ds, -dt, dt]
    const q = [as, sizeS - as, at, sizeT - at]

    for (let i = 0; i < 4; i++) {
        if (p[i] === 0) {
            if (q[i] < 0) {
                return false
            }
        } else {
            const ratio = q[i] / p[i]

            if (p[i] < 0) {
                enter = Math.max(enter, ratio)
            } else {
                leave = Math.min(leave, ratio)
            }

            if (enter > leave) {
                return false
            }
        }
    }

    return true
}

function squaredDistanceToBox(s: number, t: number, sizeS: number, sizeT: number) {
    const outS = s < 0 ? -s : s > sizeS ? s - sizeS : 0
    const outT = t < 0 ? -t : t > sizeT ? t - sizeT : 0

    return outS * outS + outT * outT
}

function squaredDistanceToSegment(s: number, t: number, as: number, at: number, bs: number, bt: number) {
    const ds = bs - as
    const dt = bt - at
    const squaredLength = ds * ds + dt * dt
    let ratio = 0

    if (squaredLength > 0) {
        ratio = Math.min(1, Math.max(0, ((s - as) * ds + (t - at) * dt) / squaredLength))
    }

    const closestS = as + ratio * ds - s
    const closestT = at + ratio * dt - t

    return closestS * closestS + closestT * closestT
}
