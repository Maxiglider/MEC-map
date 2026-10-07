/** Where turnPointAround puts the point it turned, read right after: no table made for each point */
export const turned = { x: 0, y: 0 }

/**
 * x, y turned by angle degrees around cx, cy, counterclockwise as the angles of the game: in `turned`. Mirrored first if
 * asked, across the line going north through cx, cy: west and east swapped.
 */
export const turnPointAround = (x: number, y: number, cx: number, cy: number, angle: number, mirror = false) => {
    if (mirror) {
        x = 2 * cx - x
    }
    const radians = (angle * Math.PI) / 180
    const cos = Math.cos(radians)
    const sin = Math.sin(radians)
    turned.x = cx + (x - cx) * cos - (y - cy) * sin
    turned.y = cy + (x - cx) * sin + (y - cy) * cos
}

/**
 * The way a monster faces turned by angle degrees, between 0 and 360, mirrored first as turnPointAround mirrors; -1, a
 * way drawn at random, stays so
 */
export const turnFacing = (facing: number, angle: number, mirror = false) => {
    if (facing === -1) {
        return -1
    }

    let result = (mirror ? 180 - facing : facing) + angle
    while (result < 0) result += 360
    while (result >= 360) result -= 360
    return result
}
