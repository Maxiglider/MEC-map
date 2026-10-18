import { createTimer } from 'Utils/mapUtils'
import { Timer } from 'w3ts'
import { globals, registerSpawnedMonster, unregisterSpawnedMonster } from '../../../../globals'
import type { Escaper } from '../Escaper/Escaper'
import { forgetSpawnedUnitInChunks, registerSpawnedUnitInChunks } from '../Monster/ContactChunks'
import { NewImmobileMonster } from '../Monster/Monster_functions'
import type { MonsterType } from '../Monster/MonsterType'

const PERIOD = 0.01
/** How high over the ground the effect over the head of the target is shown */
const TARGET_EFFECT_HEIGHT = 220

/**
 * A monster flying at a hero, turned towards it at every step: the improved shell of the race mode. Run on every
 * machine alike: it is steered by where every machine agrees the hero is (getSyncedHeroX), never by where the machine
 * of a hero sliding as an effect sees it. A target gone - dead, on another level - it flies on straight.
 *
 * Its contacts are told to the chunks at every step, along the step it just made: its way is not known in advance.
 */
export class HomingShot {
    x: number
    y: number
    unite: unit
    private trig: Timer | undefined
    private remainingSteps: number
    private stepLength: number
    private diffX: number
    private diffY: number
    private reach: number
    private target: Escaper | undefined
    private isTargetValid: (this: void, target: Escaper) => boolean
    /** On every machine, as its handle is game state; moved by each machine to where it sees the hero */
    private targetEffect: effect | undefined
    /** Told once, whether it reached the end of its life or was destroyed before */
    onDestroy?: () => void

    constructor(
        monsterType: MonsterType,
        x: number,
        y: number,
        angle: number,
        speed: number,
        lifeTime: number,
        target: Escaper | undefined,
        isTargetValid: (this: void, target: Escaper) => boolean,
        targetEffectStr: string
    ) {
        this.x = x
        this.y = y
        this.stepLength = speed * PERIOD
        this.diffX = this.stepLength * CosBJ(angle)
        this.diffY = this.stepLength * SinBJ(angle)
        this.remainingSteps = RMaxBJ(R2I(lifeTime / PERIOD), 1)
        this.reach = monsterType.getImmolationRadius()
        this.target = target
        this.isTargetValid = isTargetValid

        this.unite = NewImmobileMonster(monsterType, x, y, angle)
        registerSpawnedMonster(this.unite, monsterType)
        registerSpawnedUnitInChunks(this.unite, this.reach, x, y, x, y, 'raceImprovedShell')

        if (target && targetEffectStr !== '') {
            this.targetEffect = AddSpecialEffect(targetEffectStr, target.getHeroX(), target.getHeroY())
            this.moveTargetEffect()
        }

        this.trig = createTimer(PERIOD, true, () => this.step())
    }

    private step = () => {
        const fromX = this.x
        const fromY = this.y
        const target = this.target

        if (target && !this.isTargetValid(target)) {
            this.forgetTarget()
        } else if (target) {
            // ahead by the time the last packet about it travelled: the place every machine carries it on is that late
            const dx = target.getSyncedHeroAheadX() - fromX
            const dy = target.getSyncedHeroAheadY() - fromY
            const distance = SquareRoot(dx * dx + dy * dy)

            // right on it, it keeps the way it had
            if (distance > 0) {
                this.diffX = (dx / distance) * this.stepLength
                this.diffY = (dy / distance) * this.stepLength
            }
        }

        this.x = RMinBJ(RMaxBJ(fromX + this.diffX, globals.MAP_MIN_X), globals.MAP_MAX_X)
        this.y = RMinBJ(RMaxBJ(fromY + this.diffY, globals.MAP_MIN_Y), globals.MAP_MAX_Y)
        SetUnitX(this.unite, this.x)
        SetUnitY(this.unite, this.y)
        BlzSetUnitFacingEx(this.unite, Atan2(this.diffY, this.diffX) * bj_RADTODEG)
        registerSpawnedUnitInChunks(this.unite, this.reach, fromX, fromY, this.x, this.y, 'raceImprovedShell')

        this.moveTargetEffect()

        this.remainingSteps = this.remainingSteps - 1
        if (this.remainingSteps <= 0) {
            this.destroy()
        }
    }

    /** Where this machine sees the hero, the effect of one sliding async included: only a picture */
    private moveTargetEffect = () => {
        const target = this.target

        if (this.targetEffect && target) {
            BlzSetSpecialEffectPosition(
                this.targetEffect,
                target.getHeroX(),
                target.getHeroY(),
                target.getHeroZ() + TARGET_EFFECT_HEIGHT
            )
        }
    }

    private forgetTarget = () => {
        this.target = undefined

        if (this.targetEffect) {
            // hidden first: an effect does not visually disappear the instant it is destroyed
            BlzSetSpecialEffectScale(this.targetEffect, 0)
            DestroyEffect(this.targetEffect)
            this.targetEffect = undefined
        }
    }

    /**
     * Off a circle it went into, going towards its centre: put back on its edge, its way turned as a ball's off a wall,
     * and homing in on nobody any more, or it would go straight back into it. Whether it bounced. Run on every machine
     * alike, from a synced circle.
     */
    reflectOffCircle = (centerX: number, centerY: number, radius: number): boolean => {
        const dx = this.x - centerX
        const dy = this.y - centerY
        const squaredDistance = dx * dx + dy * dy
        const towards = this.diffX * dx + this.diffY * dy

        if (squaredDistance >= radius * radius || squaredDistance <= 0 || towards >= 0) {
            return false
        }

        const distance = SquareRoot(squaredDistance)
        const nx = dx / distance
        const ny = dy / distance
        const fromX = this.x
        const fromY = this.y

        this.forgetTarget()
        this.diffX = this.diffX - (2 * towards * nx) / distance
        this.diffY = this.diffY - (2 * towards * ny) / distance
        this.x = RMinBJ(RMaxBJ(centerX + nx * radius, globals.MAP_MIN_X), globals.MAP_MAX_X)
        this.y = RMinBJ(RMaxBJ(centerY + ny * radius, globals.MAP_MIN_Y), globals.MAP_MAX_Y)
        SetUnitX(this.unite, this.x)
        SetUnitY(this.unite, this.y)
        BlzSetUnitFacingEx(this.unite, Atan2(this.diffY, this.diffX) * bj_RADTODEG)
        registerSpawnedUnitInChunks(this.unite, this.reach, fromX, fromY, this.x, this.y, 'raceImprovedShell')

        return true
    }

    isDestroyed = () => !this.unite

    /** Stops where it is and dies there, its body staying until destroy */
    die = () => {
        this.trig?.destroy()
        this.trig = undefined
        this.forgetTarget()
        this.unite && KillUnit(this.unite)
    }

    destroy = () => {
        if (!this.unite) {
            return
        }

        this.onDestroy?.()
        this.forgetTarget()
        unregisterSpawnedMonster(this.unite)
        forgetSpawnedUnitInChunks(this.unite)
        RemoveUnit(this.unite)
        ;(this.unite as any) = null
        this.trig?.destroy()
        this.trig = undefined
    }
}
