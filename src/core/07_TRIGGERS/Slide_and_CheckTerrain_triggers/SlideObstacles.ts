import { getUdgEscapers } from '../../../../globals'
import { ServiceManager } from '../../../Services'
import { Constants } from '../../01_libraries/Constants'
import type { Escaper } from '../../04_STRUCTURES/Escaper/Escaper'
import { GetMirrorEscaper } from '../../04_STRUCTURES/Escaper/Escaper_functions'
import type { HeroHitboxSize, OrientedBox } from '../../04_STRUCTURES/Escaper/HeroHitbox'
import {
    heroBoxPush,
    heroBoxTouchesOrientedBox,
    heroBoxTouchesRotatedRect,
    moveHeroBoxByPush,
    pushHeroBoxOutOfCircle,
    setHeroBoxAt,
} from '../../04_STRUCTURES/Escaper/HeroHitbox'
import type { ChunkEntry } from '../../04_STRUCTURES/Monster/ContactChunks'
import { forEachMonsterAround } from '../../04_STRUCTURES/Monster/ContactChunks'
import { hitboxPushedPoint, pushOutOfHitbox } from '../../04_STRUCTURES/Monster/HitboxGeometry'
import { hitboxCenter } from '../../04_STRUCTURES/Monster/HitboxOffset'
import {
    getMonsterWidgetFacing,
    getMonsterWidgetZ,
    isMonsterWidgetStanding,
} from '../../04_STRUCTURES/Monster/MonsterWidget'
import { isRaceHeroesAreObstaclesActive } from '../../04_STRUCTURES/RaceMode/RaceMode'
import type { MutablePoint } from '../../04_STRUCTURES/Region/RectangleRegion'

/**
 * The monsters of an obstacle type (-setMonsterObstacle) kill nobody: a sliding hero glides along them instead of
 * going through, the way it does along a wall, and keeps its facing - once past, it goes on straight.
 *
 * The step the slide was about to make is ended at the edge of every obstacle it goes into, the edge being where the
 * collision circle of the hero would touch the shape a contact has: the immolation circle of the monster, and its
 * hitbox if it has one. Its end is taken straight out of the circle, from the centre: the part of the step going
 * into the obstacle is lost and the part going along it is kept, so a hero coming at it sideways goes round it, and
 * one coming at it head on stops against it. An obstacle that moves onto the hero pushes it the same way, to its edge
 * and no further.
 *
 * Asked by the slide wherever the hero is moved: by every machine for a hero that is a unit, from the positions of
 * the monsters every machine has, and by the machine of its player alone for a hero sliding as an effect, which only
 * that machine moves. A hero above or below an obstacle - as high as a contact allows - goes over or under it.
 *
 * In the race mode with heroesAreObstacles (-setRaceMode), every other living hero is an obstacle too, its collision
 * circle or its hitbox. A hero that is a unit reads where every machine agrees the others are (getSyncedHeroX and
 * friends), so that every machine puts it back at the same place; a hero sliding as an effect, moved by its own
 * machine alone, reads where that machine sees them. Each one is put back at the edge of the others: two heroes
 * running into each other both stop against each other.
 */

const queried = {
    heroRadius: 0,
    /** Its hitbox instead of its circle (-setHeroBaseHitboxSize), its box standing at the point in heroBox */
    hitbox: undefined as HeroHitboxSize | undefined,
    heroZ: 0,
    unitSize: 0,
    point: { x: 0, y: 0 } as MutablePoint,
}

const pushedOutOfRect: MutablePoint = { x: 0, y: 0 }

const avoidObstacle = (entry: ChunkEntry) => {
    // a temporarily disabled monster is out of the way, as it kills nobody either then
    if (!entry.obstacle || entry.monster?.isDisabled()) {
        return
    }

    // its unit, or the destructable it stands as
    const unit = entry.widget

    // a removed unit reads as a position of 0, 0
    if (!isMonsterWidgetStanding(unit)) {
        return
    }

    if (RAbsBJ(queried.heroZ - getMonsterWidgetZ(unit)) >= queried.unitSize) {
        return
    }

    const point = queried.point

    if (queried.hitbox) {
        avoidObstacleWithHitbox(entry, unit, point)
        return
    }

    if (entry.reach > 0) {
        const center = hitboxCenter(unit, entry.offsetX, entry.offsetY)
        const centerX = center.x
        const centerY = center.y
        const edge = entry.reach + queried.heroRadius
        const dx = point.x - centerX
        const dy = point.y - centerY
        const squaredDistance = dx * dx + dy * dy

        // right on the centre, no way out is better than another: the hero is left where it is
        if (squaredDistance < edge * edge && squaredDistance > 0) {
            const distance = SquareRoot(squaredDistance)
            point.x = centerX + (dx / distance) * edge
            point.y = centerY + (dy / distance) * edge
        }
    }

    if (
        entry.killRegion !== undefined &&
        entry.killRegion.pushOut(point.x, point.y, queried.heroRadius, pushedOutOfRect)
    ) {
        point.x = pushedOutOfRect.x
        point.y = pushedOutOfRect.y
    }

    // the hitbox an obstacle that moves carries: centred on its hitbox, turned with its facing, as for a contact
    if (entry.hitboxLength > 0) {
        const center = hitboxCenter(unit, entry.offsetX, entry.offsetY)
        const centerX = center.x
        const centerY = center.y

        if (
            pushOutOfHitbox(
                centerX,
                centerY,
                getMonsterWidgetFacing(unit),
                entry.hitboxWidth,
                entry.hitboxLength,
                point.x,
                point.y,
                queried.heroRadius
            )
        ) {
            point.x = hitboxPushedPoint.x
            point.y = hitboxPushedPoint.y
        }
    }
}

/** The obstacle box when the hitbox of the hero is tested against a hitbox, so that nothing is made each time */
const obstacleBox: OrientedBox = { cx: 0, cy: 0, ux: 1, uy: 0, halfU: 0, halfV: 0 }

/** Moves the point, and the box of the hero standing there, by what heroBoxPush says */
const applyPush = (point: MutablePoint) => {
    point.x += heroBoxPush.x
    point.y += heroBoxPush.y
    moveHeroBoxByPush()
}

/**
 * The same with the hitbox of the hero, a rectangle turned with it: moved the least for it to clear each shape, its
 * circle and its hitbox, the way the circle of the hero is put back at the edge.
 */
const avoidObstacleWithHitbox = (entry: ChunkEntry, unit: widget, point: MutablePoint) => {
    if (entry.reach > 0) {
        const center = hitboxCenter(unit, entry.offsetX, entry.offsetY)
        pushHeroBoxOutOfCircle(center.x, center.y, entry.reach) && applyPush(point)
    }

    if (entry.killRegion !== undefined) {
        entry.killRegion.writeBox(obstacleBox)
        heroBoxTouchesOrientedBox(obstacleBox) && applyPush(point)
    }

    if (entry.hitboxLength > 0) {
        const center = hitboxCenter(unit, entry.offsetX, entry.offsetY)
        heroBoxTouchesRotatedRect(
            center.x,
            center.y,
            getMonsterWidgetFacing(unit),
            entry.hitboxWidth,
            entry.hitboxLength
        ) && applyPush(point)
    }
}

/** The other heroes in the way, in the race mode with heroesAreObstacles: in the order of their ids, the same everywhere */
const avoidOtherHeroes = (escaper: Escaper) => {
    const point = queried.point
    // moved by its own machine alone: where that machine sees the others; else where every machine agrees they are
    const isLocal = escaper.isHeroAsEffect()
    const mirror = GetMirrorEscaper(escaper)
    const escapers = getUdgEscapers()

    for (let i = 0; i < Constants.NB_ESCAPERS; i++) {
        const other = escapers.get(i)

        if (!other || other === escaper || other === mirror || !other.getHero() || !other.isAlive()) {
            continue
        }

        const otherZ = isLocal ? other.getHeroZ() : other.getSyncedHeroZ()

        if (RAbsBJ(queried.heroZ - otherZ) >= queried.unitSize) {
            continue
        }

        const otherX = isLocal ? other.getHeroX() : other.getSyncedHeroX()
        const otherY = isLocal ? other.getHeroY() : other.getSyncedHeroY()

        if (queried.hitbox) {
            const otherHitbox = other.getHeroHitbox() ?? queried.hitbox
            heroBoxTouchesRotatedRect(
                otherX,
                otherY,
                isLocal ? other.getHeroFacing() : other.getSyncedHeroFacing(),
                otherHitbox.width,
                otherHitbox.height
            ) && applyPush(point)
            continue
        }

        const edge = queried.heroRadius + other.getHeroReach()
        const dx = point.x - otherX
        const dy = point.y - otherY
        const squaredDistance = dx * dx + dy * dy

        // right on its centre, no way out is better than another: the hero is left where it is
        if (squaredDistance < edge * edge && squaredDistance > 0) {
            const distance = SquareRoot(squaredDistance)
            point.x = otherX + (dx / distance) * edge
            point.y = otherY + (dy / distance) * edge
        }
    }
}

/**
 * Where the step of a sliding hero from fromX, fromY to toX, toY ends among the obstacles. The answer is held by
 * the returned point until the next call.
 */
export const avoidSlideObstacles = (escaper: Escaper, fromX: number, fromY: number, toX: number, toY: number) => {
    queried.hitbox = escaper.getHeroHitbox()
    queried.heroRadius = escaper.getHeroReach()
    queried.heroZ = escaper.getHeroZ()
    queried.unitSize =
        ServiceManager.getService('InvisUnit_is_getting_damage').Trig_InvisUnit_is_getting_damage.getTailleUnite()
    queried.point.x = toX
    queried.point.y = toY
    queried.hitbox && setHeroBoxAt(toX, toY, escaper.getHeroFacing(), queried.hitbox)

    forEachMonsterAround(fromX, fromY, toX, toY, queried.heroRadius, avoidObstacle)

    isRaceHeroesAreObstaclesActive() && avoidOtherHeroes(escaper)

    return queried.point
}
