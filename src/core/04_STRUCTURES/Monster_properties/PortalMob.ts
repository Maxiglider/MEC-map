import { animUtils } from 'Utils/AnimUtils'
import { GetLocZ } from 'Utils/LocationUtils'
import { MemoryHandler } from 'Utils/MemoryHandler'
import { createTimer } from 'Utils/mapUtils'
import { StopUnit } from 'core/01_libraries/Basic_functions'
import { AutoContinueAfterSliding } from 'core/07_TRIGGERS/Slide_and_CheckTerrain_triggers/Auto_continue_after_sliding'
import { Timer } from 'w3ts'
import { globals } from '../../../../globals'
import { Escaper } from '../Escaper/Escaper'
import { Level } from '../Level/Level'
import { Monster } from '../Monster/Monster'

export const PORTAL_MOB_MAX_FREEZE_DURATION = 10

export class PortalMob {
    level?: Level
    private triggerMob: Monster | null
    private targetMob: Monster | null
    private freezeDuration: number
    private portalEffect: string | null
    private portalEffectDuration: number

    id: number = -1

    private timers = MemoryHandler.getEmptyArray<Timer>()

    constructor(
        triggerMob: Monster,
        freezeDuration: number,
        portalEffect: string | null,
        portalEffectDuration: number | null
    ) {
        if (freezeDuration < 0 || freezeDuration > PORTAL_MOB_MAX_FREEZE_DURATION) {
            throw this.constructor.name + ' : invalid freeze duration'
        }

        this.triggerMob = triggerMob
        this.targetMob = null

        triggerMob.setPortalMob(this)

        this.freezeDuration = freezeDuration
        this.portalEffect = portalEffect
        this.portalEffectDuration = portalEffectDuration || freezeDuration || 1
    }

    getTriggerMob = () => this.triggerMob

    getTargetMob = () => this.targetMob

    initialize = () => {}

    close = () => {}

    redoTriggerMobPermanentEffect = () => {}

    setTriggerMob = (monster: Monster | null): boolean => {
        if (this.triggerMob) {
            return false
        }

        this.triggerMob = monster
        this.triggerMob?.setPortalMob(this)

        return true
    }

    setTargetMob = (monster: Monster | null): boolean => {
        if (this.targetMob) {
            return false
        }

        this.targetMob = monster
        this.targetMob?.setPortalMob(this)

        return true
    }

    getFreezeDuration = () => this.freezeDuration

    setFreezeDuration = (freezeDuration: number) => {
        if (freezeDuration < 0 || freezeDuration > PORTAL_MOB_MAX_FREEZE_DURATION) {
            throw this.constructor.name + ' : invalid freeze duration'
        }

        this.freezeDuration = freezeDuration
    }

    getPortalEffect = () => this.portalEffect

    setPortalEffect = (portalEffect: string | null) => {
        this.portalEffect = portalEffect
    }

    getPortalEffectDuration = () => this.portalEffectDuration

    /** A one-way portal only takes heroes from its trigger mob to its target mob: its target mob does nothing */
    private oneWay = false

    isOneWay = () => this.oneWay

    setOneWay = (oneWay: boolean) => {
        this.oneWay = oneWay
    }

    setPortalEffectDuration = (portalEffectDuration: number | null) => {
        this.portalEffectDuration = portalEffectDuration || this.freezeDuration || 1
    }

    destroy = () => {
        this.triggerMob?.removePortalMob()
        this.targetMob?.removePortalMob()

        this.level && this.level.portalMobs.removePortalMob(this.id)

        this.timers.forEach(t => t.destroy())
        MemoryHandler.destroyArray(this.timers)
    }

    activate = (monster: Monster, escaper: Escaper, hero: unit) => {
        if (!this.targetMob || escaper.isPortalCooldown()) {
            return
        }

        if (this.oneWay && monster !== this.triggerMob) {
            return
        }

        const targetMob = this.triggerMob === monster ? this.targetMob : this.triggerMob

        const arrival = targetMob?.getHitboxCenter()
        if (!targetMob?.u || !arrival) {
            return
        }

        // where its model is seen, which a hitbox offset moves off its unit
        const arrivalX = arrival.x
        const arrivalY = arrival.y

        StopUnit(hero)
        // the last click is forgotten too: arriving on a walk terrain from a slide replays it, and the hero then set
        // off to it right after the teleport, freeze duration or not
        AutoContinueAfterSliding.ClearLastClickSave(escaper.getId())
        escaper.moveHero(arrivalX, arrivalY)

        // The hero arrives at the height of the mob he comes out of, and falls from there like anyone else. It goes
        // through the escaper rather than the unit: a hero sliding as an effect has a height of its own, which
        // SetUnitFlyHeight leaves alone, and a map whose heroes leave the ground (a ramp, a jump pad) then saw them
        // keep the height they went in with and fall through the arrival (user's report, Aerial Slide, 2026-09-23).
        escaper.setHeroFlyHeight(GetUnitFlyHeight(targetMob.u), 0)

        // the ground of the arrival, not of where he came from, so that the next slide step measures no fall
        escaper.setLastZ(GetLocZ(arrivalX, arrivalY))
        escaper.setOldDiffZ(0)
        escaper.setSpeedZ(0)

        escaper.enablePortalCooldown()
        this.portalEffect && escaper.createPortalEffect(this.portalEffect)

        if (this.freezeDuration > 0) {
            animUtils.setAnimation(hero, globals.animOnRevive || 'channel')
            escaper.absoluteSlideSpeed(0)
            escaper.setCanClick(false)

            this.timers.push(
                createTimer(this.freezeDuration, false, () => {
                    escaper.stopAbsoluteSlideSpeed()
                    escaper.setCanClick(true)
                    SetUnitAnimation(hero, 'stand')

                    escaper.disablePortalCooldown(0.5)
                })
            )
        } else {
            escaper.disablePortalCooldown(0.5)
        }

        this.portalEffect &&
            this.timers.push(
                createTimer(this.portalEffectDuration, false, () => {
                    escaper.destroyPortalEffect()
                })
            )

        // Move cam
        if (escaper.panCameraOnPortal) {
            escaper.moveCameraToHeroIfNecessary()

            // TODO; SECONDARYHERO?
        }
    }

    toJson = () => {
        // a deleted monster (-deleteMonster, kept for an undo) is not saved: neither is the portal going from it, nor
        // its way to it, else the next load refers to a monster that no longer exists
        if (!this.triggerMob || this.triggerMob.isDeleted()) {
            return false
        }

        const output = MemoryHandler.getEmptyObject<any>()

        output['id'] = this.id
        output['triggerMobId'] = this.triggerMob.id
        output['targetMobId'] = this.targetMob?.isDeleted() ? undefined : this.targetMob?.id
        output['freezeDuration'] = this.freezeDuration
        output['portalEffect'] = this.portalEffect
        output['portalEffectDuration'] = this.portalEffectDuration
        output['oneWay'] = this.oneWay

        return output
    }
}
