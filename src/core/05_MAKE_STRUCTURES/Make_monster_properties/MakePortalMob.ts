import { Text } from 'core/01_libraries/Text'
import { PortalMob } from 'core/04_STRUCTURES/Monster_properties/PortalMob'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { PORTAL_MOB_MAX_FREEZE_DURATION } from '../../04_STRUCTURES/Monster_properties/PortalMob'
import { MakeSelectMonsters } from '../Make/MakeSelectMonsters'

/**
 * -createPortalMob: a click on a monster, right or left, makes it the trigger mob of a new portal mob; then its target
 * mob is picked as MakeSelectMonsters does - a left click, a left drag or two right clicks for a rectangle holding it
 * alone - and the making stops.
 */
export class MakePortalMob extends MakeSelectMonsters {
    private freezeDuration: number
    private portalMob?: PortalMob
    private triggerMob?: Monster
    private targetMob: Monster | null = null
    private portalEffect: string | null
    private portalEffectDuration: number | null = null

    constructor(maker: unit, freezeDuration: number, portalEffect: string | null, portalEffectDuration: number | null) {
        super(maker, 'createPortalMob')

        if (freezeDuration !== 0 && (freezeDuration > PORTAL_MOB_MAX_FREEZE_DURATION || freezeDuration < 0)) {
            throw 'PortalMob : wrong duration'
        }

        this.freezeDuration = freezeDuration
        this.portalEffect = portalEffect
        this.portalEffectDuration = portalEffectDuration
    }

    private createPortalMob = () => {
        if (this.triggerMob) {
            this.portalMob = this.escaper
                .getMakingLevel()
                .portalMobs.new(this.triggerMob, this.freezeDuration, this.portalEffect, this.portalEffectDuration)
        }
    }

    setTargetMob = (monster: Monster): boolean => {
        this.portalMob?.setTargetMob(monster)
        this.targetMob = monster
        return true
    }

    private cancelOneTargetMob = () => {
        if (this.portalMob && this.portalMob.setTriggerMob(null)) {
            return true
        }

        return false
    }

    private redoOneTargetMob = () => {
        if (this.portalMob && !this.portalMob.getTriggerMob()) {
            this.portalMob.setTriggerMob(this.targetMob)

            return true
        }

        return false
    }

    private setTrigger = (monster: Monster) => {
        this.triggerMob = monster
        this.createPortalMob()
        Text.mkP(
            this.makerOwner,
            'trigger mob added for a new portal mob: now pick its target mob (left click, left drag or two right clicks)'
        )
    }

    /** A right click: on the trigger mob first, then a corner of a rectangle holding the target mob */
    doActions = () => {
        if (!this.doBaseActions()) {
            return
        }

        if (this.portalMob) {
            this.selectionRightClick()
            return
        }

        const monster = this.escaper.getMakingLevel().monsters.getMonsterNear(this.orderX, this.orderY)
        monster ? this.setTrigger(monster) : Text.erP(this.makerOwner, 'no monster clicked for your making level')
    }

    protected onMonstersSelected(monsters: Monster[]) {
        if (monsters.length > 1) {
            Text.erP(
                this.makerOwner,
                this.portalMob
                    ? 'a portal mob has a single target mob: pick one monster'
                    : 'click a single monster for the trigger mob'
            )
            return
        }

        const monster = monsters[0]
        if (!this.portalMob) {
            this.setTrigger(monster)
            return
        }

        //vérification que le portal mob existe toujours
        if (!this.portalMob.getTriggerMob()) {
            Text.erP(this.makerOwner, 'the portal mob you are working on has been removed')
            this.escaper.destroyMake()
            return
        }

        if (this.portalMob.getTargetMob() === monster) {
            Text.erP(this.makerOwner, 'this monster is already a target mob of this portal mob')
            return
        }

        this.setTargetMob(monster)
        Text.mkP(this.makerOwner, 'target mob added')
        this.escaper.destroyMake()
    }

    cancelLastAction = () => {
        if (this.cancelCorner()) {
            return true
        }

        if (this.portalMob) {
            if (this.cancelOneTargetMob()) {
                Text.mkP(this.makerOwner, 'last target mob removed')
            } else {
                this.portalMob.destroy()
                delete this.portalMob
                Text.mkP(this.makerOwner, 'portal mob removed')
            }

            return true
        } else {
            return false
        }
    }

    redoLastAction = () => {
        if (!this.portalMob) {
            if (this.triggerMob) {
                this.createPortalMob()
                Text.mkP(this.makerOwner, 'trigger mob added for a new portal mob')
                return true
            } else {
                return false
            }
        } else if (this.redoOneTargetMob()) {
            Text.mkP(this.makerOwner, 'target mob added')
            return true
        } else {
            return false
        }
    }
}
