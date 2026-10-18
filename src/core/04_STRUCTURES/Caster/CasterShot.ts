import { createTimer } from 'Utils/mapUtils'
import { Timer } from 'w3ts'
import { globals, registerSpawnedMonster, unregisterSpawnedMonster } from '../../../../globals'
import type { ChunkEntry } from '../Monster/ContactChunks'
import { forEachMonsterAround, forgetSpawnedUnitInChunks, registerSpawnedUnitInChunks } from '../Monster/ContactChunks'
import { hitboxPushedPoint, pushOutOfHitbox } from '../Monster/HitboxGeometry'
import { hitboxCenter } from '../Monster/HitboxOffset'
import { NewImmobileMonster } from '../Monster/Monster_functions'
import { MonsterType } from '../Monster/MonsterType'
import { getMonsterWidgetFacing, isMonsterWidgetStanding } from '../Monster/MonsterWidget'
import type { MutablePoint } from '../Region/RectangleRegion'

const PERIOD = 0.01

/** The size a shot bounces with when its type has no immolation to tell it */
const MIN_BOUNCE_RADIUS = 16

/** The shot bouncing at this step, held here so that one function can be given to the chunks for all of them */
const bouncing = {
    shot: undefined as CasterShot | undefined,
    hasBounced: false,
}

const pushedOutOfRect: MutablePoint = { x: 0, y: 0 }

export class CasterShot {
    x: number
    y: number
    diffX: number
    diffY: number
    nbTeleportationsRestantes: number
    unite: unit
    private trig: Timer
    /** Told once, whether the shot reached the end of its range or was destroyed before */
    onDestroy?: () => void
    /** Told after each step, once the unit stands at its new place */
    onStep?: () => void
    /**
     * Whether it bounces off the obstacles (-setMonsterObstacle) rather than going through them, as a race shell does:
     * its way turned as a ball's off a wall, its speed kept
     */
    bouncesOnObstacles = false
    private reach: number
    private bounceRadius: number

    constructor(monsterType: MonsterType, Xdep: number, Ydep: number, angle: number, speed: number, portee: number) {
        this.x = Xdep
        this.y = Ydep
        this.diffX = speed * CosBJ(angle) * PERIOD
        this.diffY = speed * SinBJ(angle) * PERIOD
        this.nbTeleportationsRestantes = R2I(portee / speed / PERIOD)
        this.unite = NewImmobileMonster(monsterType, Xdep, Ydep, angle)
        registerSpawnedMonster(this.unite, monsterType)
        this.reach = monsterType.getImmolationRadius()
        this.bounceRadius = this.reach > 0 ? this.reach : MIN_BOUNCE_RADIUS

        // the whole of its flight, told once: it is destroyed at the end of its range
        registerSpawnedUnitInChunks(
            this.unite,
            this.reach,
            Xdep,
            Ydep,
            Xdep + portee * CosBJ(angle),
            Ydep + portee * SinBJ(angle),
            'casterShot'
        )

        const shot = this

        this.trig = createTimer(PERIOD, true, () => {
            const fromX = shot.x
            const fromY = shot.y
            shot.x = shot.x + shot.diffX
            shot.y = shot.y + shot.diffY
            shot.bouncesOnObstacles && shot.bounce(fromX, fromY)
            if (shot.x >= globals.MAP_MIN_X && shot.x <= globals.MAP_MAX_X) {
                SetUnitX(shot.unite, shot.x)
            }
            if (shot.y >= globals.MAP_MIN_Y && shot.y <= globals.MAP_MAX_Y) {
                SetUnitY(shot.unite, shot.y)
            }
            shot.onStep?.()
            // the step may have ended it (a race shell turning into an improved one)
            if (shot.isDestroyed() || !shot.trig) {
                return
            }
            shot.nbTeleportationsRestantes = shot.nbTeleportationsRestantes - 1
            if (shot.nbTeleportationsRestantes == 0) {
                shot.destroy()
            }
        })
    }

    /**
     * Out of every obstacle the step went into, its way turned off the side it met. Run on every machine alike, from
     * the obstacles' synced positions: the shot is a monster whose place the game reads.
     */
    private bounce = (fromX: number, fromY: number) => {
        bouncing.shot = this
        bouncing.hasBounced = false
        forEachMonsterAround(fromX, fromY, this.x, this.y, this.bounceRadius, bounceOffObstacle)
        bouncing.shot = undefined

        bouncing.hasBounced && this.onBounced()
    }

    /** Turned towards its new way, and its flight told again from where it is */
    private onBounced = () => {
        BlzSetUnitFacingEx(this.unite, Atan2(this.diffY, this.diffX) * bj_RADTODEG)

        // its flight from here: the line it was told at the start is no longer the one it is on
        const steps = this.nbTeleportationsRestantes
        registerSpawnedUnitInChunks(
            this.unite,
            this.reach,
            this.x,
            this.y,
            this.x + this.diffX * steps,
            this.y + this.diffY * steps,
            'casterShot'
        )
    }

    /** Put at x, y, out of a shape whose side it met there: its way turned off that side, as fast as before */
    reboundTo = (x: number, y: number) => {
        const normalX = x - this.x
        const normalY = y - this.y
        const normalLength = SquareRoot(normalX * normalX + normalY * normalY)

        this.x = x
        this.y = y

        if (normalLength <= 0) {
            return
        }

        const nx = normalX / normalLength
        const ny = normalY / normalLength
        const towards = this.diffX * nx + this.diffY * ny

        // only a shot going into the side bounces: one already leaving it goes on
        if (towards < 0) {
            this.diffX = this.diffX - 2 * towards * nx
            this.diffY = this.diffY - 2 * towards * ny
            bouncing.hasBounced = true
        }
    }

    getBounceRadius = () => this.bounceRadius

    /**
     * Off a circle it went into, going towards its centre, as off the side of an obstacle: put back on its edge, its way
     * turned. Whether it bounced. Run on every machine alike, from a synced circle.
     */
    reflectOffCircle = (centerX: number, centerY: number, radius: number): boolean => {
        const dx = this.x - centerX
        const dy = this.y - centerY
        const squaredDistance = dx * dx + dy * dy

        if (squaredDistance >= radius * radius || squaredDistance <= 0 || this.diffX * dx + this.diffY * dy >= 0) {
            return false
        }

        const distance = SquareRoot(squaredDistance)

        bouncing.hasBounced = false
        this.reboundTo(centerX + (dx / distance) * radius, centerY + (dy / distance) * radius)
        SetUnitX(this.unite, RMinBJ(RMaxBJ(this.x, globals.MAP_MIN_X), globals.MAP_MAX_X))
        SetUnitY(this.unite, RMinBJ(RMaxBJ(this.y, globals.MAP_MIN_Y), globals.MAP_MAX_Y))
        this.onBounced()

        return true
    }

    isDestroyed = () => !this.unite

    /** Stops where it is and dies there, its body staying until destroy */
    die = () => {
        this.trig?.destroy()
        ;(this.trig as any) = null
        this.unite && KillUnit(this.unite)
    }

    destroy = () => {
        if (!this.unite) {
            return
        }

        this.onDestroy?.()
        unregisterSpawnedMonster(this.unite)
        forgetSpawnedUnitInChunks(this.unite)
        RemoveUnit(this.unite)
        ;(this.unite as any) = null
        this.trig?.destroy()
        ;(this.trig as any) = null
    }
}

/** The shape an obstacle has for a contact - its circle, its hitbox - the bouncing shot is taken out of */
const bounceOffObstacle = (entry: ChunkEntry) => {
    const shot = bouncing.shot
    // a temporarily disabled obstacle is out of the way, as it is for a hero
    if (!shot || !entry.obstacle || entry.widget === shot.unite || entry.monster?.isDisabled()) {
        return
    }

    const unit = entry.widget
    if (!isMonsterWidgetStanding(unit)) {
        return
    }

    const radius = shot.getBounceRadius()

    if (entry.reach > 0) {
        const center = hitboxCenter(unit, entry.offsetX, entry.offsetY)
        const centerX = center.x
        const centerY = center.y
        const edge = entry.reach + radius
        const dx = shot.x - centerX
        const dy = shot.y - centerY
        const squaredDistance = dx * dx + dy * dy

        // right on the centre, no side is met more than another
        if (squaredDistance < edge * edge && squaredDistance > 0) {
            const distance = SquareRoot(squaredDistance)
            shot.reboundTo(centerX + (dx / distance) * edge, centerY + (dy / distance) * edge)
        }
    }

    if (entry.killRegion !== undefined && entry.killRegion.pushOut(shot.x, shot.y, radius, pushedOutOfRect)) {
        shot.reboundTo(pushedOutOfRect.x, pushedOutOfRect.y)
    }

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
                shot.x,
                shot.y,
                radius
            )
        ) {
            shot.reboundTo(hitboxPushedPoint.x, hitboxPushedPoint.y)
        }
    }
}
