/**
 * The kill rect of a monster type (-setMonsterKillRectDimensions) laid somewhere: centred on cx, cy and turned by an
 * angle in degrees, its length (the type's height) along the angle and its width across it. An immobile monster lays
 * it once, as a region; a monster that moves carries it, turned with its facing, and it is worked out here at each
 * contact check instead - asked fifty times a second per hero, nothing here makes a table.
 */

/**
 * The corners of a kill rect, held here until the next call: corner i is at killRectCorners.x[i], y[i], in order
 * around it - P1, then P2 along the angle, then the two across.
 */
export const killRectCorners = { x: [0, 0, 0, 0], y: [0, 0, 0, 0] }

export const computeKillRectCorners = (cx: number, cy: number, angle: number, width: number, length: number) => {
    const cos = Cos(angle * bj_DEGTORAD)
    const sin = Sin(angle * bj_DEGTORAD)
    const corners = killRectCorners

    corners.x[0] = cx - (cos * length) / 2 + (sin * width) / 2
    corners.y[0] = cy - (sin * length) / 2 - (cos * width) / 2
    corners.x[1] = corners.x[0] + cos * length
    corners.y[1] = corners.y[0] + sin * length
    corners.x[2] = corners.x[1] - sin * width
    corners.y[2] = corners.y[1] + cos * width
    corners.x[3] = corners.x[0] - sin * width
    corners.y[3] = corners.y[0] + cos * width

    return corners
}

/** How far a kill rect reaches from its centre, whatever its angle: what the contact chunks pad with */
export const killRectHalfDiagonal = (width: number, length: number) => SquareRoot(width * width + length * length) / 2

/** The squared distance from a point, in the frame of the rect (u along it, v across), to the rect */
const squaredDistanceToBox = (u: number, v: number, halfLength: number, halfWidth: number) => {
    const du = u < -halfLength ? -halfLength - u : u > halfLength ? u - halfLength : 0
    const dv = v < -halfWidth ? -halfWidth - v : v > halfWidth ? v - halfWidth : 0
    return du * du + dv * dv
}

/** The squared distance from a point to a segment, all in the frame of the rect */
const squaredDistanceToSegment = (u: number, v: number, au: number, av: number, bu: number, bv: number) => {
    const su = bu - au
    const sv = bv - av
    const squaredLength = su * su + sv * sv
    let ratio = 0

    if (squaredLength > 0) {
        ratio = ((u - au) * su + (v - av) * sv) / squaredLength
        ratio = ratio < 0 ? 0 : ratio > 1 ? 1 : ratio
    }

    const du = au + ratio * su - u
    const dv = av + ratio * sv - v
    return du * du + dv * dv
}

/** The part of a segment still inside the sides clipped so far, from enter to leave (0 to 1): no table made for it */
const clip = { enter: 0, leave: 1 }

/** Clips the segment by one side, its speed towards that side and the room left before it: false once nothing is left */
const clipBySide = (speed: number, room: number) => {
    if (speed === 0) {
        return room >= 0
    }

    const t = room / speed
    if (speed < 0) {
        clip.enter = t > clip.enter ? t : clip.enter
    } else {
        clip.leave = t < clip.leave ? t : clip.leave
    }

    return clip.enter <= clip.leave
}

/** Whether a segment, in the frame of the rect, goes through it: clipped by each of its sides in turn */
const segmentCrossesBox = (au: number, av: number, bu: number, bv: number, halfLength: number, halfWidth: number) => {
    const su = bu - au
    const sv = bv - av
    clip.enter = 0
    clip.leave = 1

    return (
        clipBySide(-su, au + halfLength) &&
        clipBySide(su, halfLength - au) &&
        clipBySide(-sv, av + halfWidth) &&
        clipBySide(sv, halfWidth - av)
    )
}

/**
 * The squared distance from the segment ax, ay - bx, by (the step of a hero) to the kill rect centred on cx, cy and
 * turned by angle: 0 if the step goes through it.
 */
export const squaredDistanceStepToKillRect = (
    cx: number,
    cy: number,
    angle: number,
    width: number,
    length: number,
    ax: number,
    ay: number,
    bx: number,
    by: number
) => {
    const cos = Cos(angle * bj_DEGTORAD)
    const sin = Sin(angle * bj_DEGTORAD)
    const halfLength = length / 2
    const halfWidth = width / 2

    // both ends in the frame of the rect: u along its angle, v across
    const au = (ax - cx) * cos + (ay - cy) * sin
    const av = (ay - cy) * cos - (ax - cx) * sin
    const bu = (bx - cx) * cos + (by - cy) * sin
    const bv = (by - cy) * cos - (bx - cx) * sin

    if (segmentCrossesBox(au, av, bu, bv, halfLength, halfWidth)) {
        return 0
    }

    // apart, the nearest points are an end of the step against the rect, or a corner of the rect against the step
    let best = squaredDistanceToBox(au, av, halfLength, halfWidth)
    const fromB = squaredDistanceToBox(bu, bv, halfLength, halfWidth)
    best = fromB < best ? fromB : best

    for (let i = 0; i < 4; i++) {
        const cu = i === 0 || i === 3 ? -halfLength : halfLength
        const cv = i < 2 ? -halfWidth : halfWidth
        const d = squaredDistanceToSegment(cu, cv, au, av, bu, bv)
        best = d < best ? d : best
    }

    return best
}

/** Where pushOutOfKillRect puts the point it gives back, held here until the next call */
export const killRectPushedPoint = { x: 0, y: 0 }

/**
 * The point nearest to px, py that stands at least margin away from the kill rect centred on cx, cy and turned by
 * angle, in killRectPushedPoint: px, py itself when it already does. A point inside leaves through the nearest side,
 * as RectangleRegion.pushOut does for the kill rect of an immobile monster.
 * @return whether the point had to be moved
 */
export const pushOutOfKillRect = (
    cx: number,
    cy: number,
    angle: number,
    width: number,
    length: number,
    px: number,
    py: number,
    margin: number
) => {
    const cos = Cos(angle * bj_DEGTORAD)
    const sin = Sin(angle * bj_DEGTORAD)
    const halfLength = length / 2
    const halfWidth = width / 2

    // the point in the frame of the rect: u along its angle, v across
    const u = (px - cx) * cos + (py - cy) * sin
    const v = (py - cy) * cos - (px - cx) * sin

    const clampedU = u < -halfLength ? -halfLength : u > halfLength ? halfLength : u
    const clampedV = v < -halfWidth ? -halfWidth : v > halfWidth ? halfWidth : v

    let newU: number
    let newV: number

    if (clampedU !== u || clampedV !== v) {
        const outU = u - clampedU
        const outV = v - clampedV
        const distance = SquareRoot(outU * outU + outV * outV)

        if (distance >= margin) {
            killRectPushedPoint.x = px
            killRectPushedPoint.y = py
            return false
        }

        newU = clampedU + (outU / distance) * margin
        newV = clampedV + (outV / distance) * margin
    } else {
        // inside: out through the nearest side
        newU = u
        newV = v
        const toSideU = halfLength - (u < 0 ? -u : u)
        const toSideV = halfWidth - (v < 0 ? -v : v)

        if (toSideU <= toSideV) {
            newU = u < 0 ? -halfLength - margin : halfLength + margin
        } else {
            newV = v < 0 ? -halfWidth - margin : halfWidth + margin
        }
    }

    killRectPushedPoint.x = cx + newU * cos - newV * sin
    killRectPushedPoint.y = cy + newU * sin + newV * cos
    return true
}
