/**
 * The hitbox a hero can be given instead of its collision circle (-setHeroBaseHitboxSize): a rectangle turned with
 * its facing, its height along where it looks and its width across. Everything the circle was asked is asked of it:
 * the contacts with the monsters (their circles, their kill rects), the power circles, the obstacles it glides along,
 * the mortars.
 *
 * A contact is checked along the step a hero made since the previous check: the step is covered by stretching the
 * rectangle along its own sides as far as the step goes along each, a box a little larger than what the rectangle
 * swept, which a step of a check - a few units - makes no difference to. Every shape is then tested against that box
 * as it stands, by its separating axes.
 *
 * Asked fifty times a second per hero: nothing here makes a table. The answers are held in heroBox and heroBoxPush
 * until the next call.
 */

/** A rectangle turned anyhow: its centre, the unit vector of its first side (u), and its half sides along u and v */
export type OrientedBox = { cx: number; cy: number; ux: number; uy: number; halfU: number; halfV: number }

/** The width (across where it looks) and the height (along it) of a hero's hitbox */
export type HeroHitboxSize = { width: number; height: number }

/** The box of the hero the last setHeroBox... call worked out */
export const heroBox: OrientedBox = { cx: 0, cy: 0, ux: 1, uy: 0, halfU: 0, halfV: 0 }

/** Where the push... calls tell the hero to be moved by, to clear a shape */
export const heroBoxPush = { x: 0, y: 0 }

/** A box other than the hero's, held here while it is tested */
const otherBox: OrientedBox = { cx: 0, cy: 0, ux: 1, uy: 0, halfU: 0, halfV: 0 }

/** How far a hitbox reaches from the hero whatever its facing: what the contact chunks and the safe distances pad with */
export const heroHitboxReach = (size: HeroHitboxSize) =>
    SquareRoot(size.width * size.width + size.height * size.height) / 2

/** The hitbox of a hero standing at x, y and looking at facing (degrees) */
export const setHeroBoxAt = (x: number, y: number, facing: number, size: HeroHitboxSize) =>
    setHeroBoxForStep(x, y, x, y, facing, size)

/** The box covering the hitbox of a hero that went from fromX, fromY to toX, toY looking at facing (degrees) */
export const setHeroBoxForStep = (
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    facing: number,
    size: HeroHitboxSize
) => {
    const ux = Cos(facing * bj_DEGTORAD)
    const uy = Sin(facing * bj_DEGTORAD)
    const stepX = toX - fromX
    const stepY = toY - fromY
    // the step along the hero's sides: u where it looks, v across
    const stepU = stepX * ux + stepY * uy
    const stepV = stepY * ux - stepX * uy

    heroBox.cx = (fromX + toX) / 2
    heroBox.cy = (fromY + toY) / 2
    heroBox.ux = ux
    heroBox.uy = uy
    heroBox.halfU = size.height / 2 + (stepU < 0 ? -stepU : stepU) / 2
    heroBox.halfV = size.width / 2 + (stepV < 0 ? -stepV : stepV) / 2
}

/** How far the hero box reaches from its centre: what a shape further than that plus its own reach cannot touch */
export const heroBoxBoundingRadius = () => SquareRoot(heroBox.halfU * heroBox.halfU + heroBox.halfV * heroBox.halfV)

/** The point px, py in the frame of the hero box: u, v, held here */
const inBox = { u: 0, v: 0 }

const toHeroBoxFrame = (px: number, py: number) => {
    const dx = px - heroBox.cx
    const dy = py - heroBox.cy
    inBox.u = dx * heroBox.ux + dy * heroBox.uy
    inBox.v = dy * heroBox.ux - dx * heroBox.uy
}

/** The squared distance from px, py to the hero box: 0 inside */
export const squaredDistanceHeroBoxToPoint = (px: number, py: number) => {
    toHeroBoxFrame(px, py)
    const absU = inBox.u < 0 ? -inBox.u : inBox.u
    const absV = inBox.v < 0 ? -inBox.v : inBox.v
    const du = absU > heroBox.halfU ? absU - heroBox.halfU : 0
    const dv = absV > heroBox.halfV ? absV - heroBox.halfV : 0
    return du * du + dv * dv
}

export const heroBoxTouchesCircle = (px: number, py: number, radius: number) =>
    squaredDistanceHeroBoxToPoint(px, py) <= radius * radius

/** The overlap of the two boxes along the axis ax, ay (a unit vector), and its sign from the hero towards the other */
const axisOverlap = { depth: 0, sign: 1 }

/** How far a box reaches along the axis ax, ay from its centre */
const projectedHalf = (box: OrientedBox, ax: number, ay: number) => {
    const alongU = box.ux * ax + box.uy * ay
    const alongV = box.ux * ay - box.uy * ax
    return box.halfU * (alongU < 0 ? -alongU : alongU) + box.halfV * (alongV < 0 ? -alongV : alongV)
}

const overlapAlong = (ax: number, ay: number, other: OrientedBox) => {
    const between = (other.cx - heroBox.cx) * ax + (other.cy - heroBox.cy) * ay

    axisOverlap.depth =
        projectedHalf(heroBox, ax, ay) + projectedHalf(other, ax, ay) - (between < 0 ? -between : between)
    axisOverlap.sign = between < 0 ? -1 : 1
}

/**
 * Whether the hero box and another one meet, by their four separating axes. When they do, heroBoxPush tells how to
 * move the hero the least to clear it.
 */
const heroBoxTouchesBox = (other: OrientedBox) => {
    let bestDepth = -1
    let bestX = 0
    let bestY = 0

    for (let i = 0; i < 4; i++) {
        const box = i < 2 ? heroBox : other
        // u, then v (u turned a quarter left)
        const ax = i % 2 === 0 ? box.ux : -box.uy
        const ay = i % 2 === 0 ? box.uy : box.ux

        overlapAlong(ax, ay, other)

        if (axisOverlap.depth < 0) {
            return false
        }

        if (bestDepth < 0 || axisOverlap.depth < bestDepth) {
            bestDepth = axisOverlap.depth
            // the hero goes away from the other box
            bestX = -axisOverlap.sign * ax * axisOverlap.depth
            bestY = -axisOverlap.sign * ay * axisOverlap.depth
        }
    }

    heroBoxPush.x = bestX
    heroBoxPush.y = bestY
    return true
}

/** Whether the hero box meets the rect centred on cx, cy and turned by angle, its length along it and width across */
export const heroBoxTouchesRotatedRect = (cx: number, cy: number, angle: number, width: number, length: number) => {
    otherBox.cx = cx
    otherBox.cy = cy
    otherBox.ux = Cos(angle * bj_DEGTORAD)
    otherBox.uy = Sin(angle * bj_DEGTORAD)
    otherBox.halfU = length / 2
    otherBox.halfV = width / 2
    return heroBoxTouchesBox(otherBox)
}

/** Whether the hero box meets a box written by a region (see RectangleRegion.writeBox) */
export const heroBoxTouchesOrientedBox = (box: OrientedBox) => heroBoxTouchesBox(box)

/**
 * How to move the hero the least for its box to clear the circle centred on px, py, in heroBoxPush. False when it
 * already does. A centre inside the box leaves through the nearest side.
 */
export const pushHeroBoxOutOfCircle = (px: number, py: number, radius: number) => {
    toHeroBoxFrame(px, py)
    const u = inBox.u
    const v = inBox.v
    const clampedU = u < -heroBox.halfU ? -heroBox.halfU : u > heroBox.halfU ? heroBox.halfU : u
    const clampedV = v < -heroBox.halfV ? -heroBox.halfV : v > heroBox.halfV ? heroBox.halfV : v

    let moveU: number
    let moveV: number

    if (clampedU !== u || clampedV !== v) {
        const outU = u - clampedU
        const outV = v - clampedV
        const distance = SquareRoot(outU * outU + outV * outV)

        if (distance >= radius) {
            return false
        }

        // away from the circle, by what it goes in
        moveU = -(outU / distance) * (radius - distance)
        moveV = -(outV / distance) * (radius - distance)
    } else {
        // the centre inside: out through the side it is nearest to
        const toSideU = heroBox.halfU - (u < 0 ? -u : u) + radius
        const toSideV = heroBox.halfV - (v < 0 ? -v : v) + radius
        moveU = toSideU <= toSideV ? (u < 0 ? toSideU : -toSideU) : 0
        moveV = toSideU <= toSideV ? 0 : v < 0 ? toSideV : -toSideV
    }

    heroBoxPush.x = moveU * heroBox.ux - moveV * heroBox.uy
    heroBoxPush.y = moveU * heroBox.uy + moveV * heroBox.ux
    return true
}

/** Moves the hero box by heroBoxPush: the next shape is tested where the hero now stands */
export const moveHeroBoxByPush = () => {
    heroBox.cx += heroBoxPush.x
    heroBox.cy += heroBoxPush.y
}
