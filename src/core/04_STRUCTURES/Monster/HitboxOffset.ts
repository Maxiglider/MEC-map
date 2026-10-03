/**
 * Where a monster really is, for its model may not be drawn around the point of its unit: the hitbox offset of its
 * monster type (-setMonsterHitboxOffset), along the X and Y of the map. It does not turn with the unit: a model seen
 * off its unit is off by as much, the same way, whatever its facing.
 *
 * Read by everything that touches a monster: the contact check, the obstacles a hero glides along, the kill rect of an
 * immobile monster, and the circles of -debugCollisions.
 */

/** The answer of hitboxCenter, held here until its next call: asked fifty times a second per hero, it makes no table */
export const hitboxCenterPoint = { x: 0, y: 0 }

/** The centre of the hitbox of a unit, in hitboxCenterPoint. Without an offset, it is the point of the unit. */
export const hitboxCenter = (u: unit, offsetX: number, offsetY: number) =>
    hitboxCenterAt(GetUnitX(u), GetUnitY(u), offsetX, offsetY)

/** The centre of a hitbox whose unit stands at x, y, in hitboxCenterPoint */
export const hitboxCenterAt = (x: number, y: number, offsetX: number, offsetY: number) => {
    hitboxCenterPoint.x = x + offsetX
    hitboxCenterPoint.y = y + offsetY
    return hitboxCenterPoint
}

/** How far the centre of a hitbox is from its unit: what the contact chunks pad with */
export const hitboxOffsetLength = (offsetX: number, offsetY: number) =>
    offsetX === 0 && offsetY === 0 ? 0 : SquareRoot(offsetX * offsetX + offsetY * offsetY)
