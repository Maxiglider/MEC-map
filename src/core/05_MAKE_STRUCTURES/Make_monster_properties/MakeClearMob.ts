import { Text } from 'core/01_libraries/Text'
import {
    CLEAR_MOB_MAX_DURATION,
    ClearMob,
    FRONT_MONTANT_DURATION,
} from 'core/04_STRUCTURES/Monster_properties/ClearMob'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { MakeSelectMonsters } from '../Make/MakeSelectMonsters'

/**
 * -createClearMob: a click on a monster, right or left, makes it the trigger mob of a new clear mob; then its block mobs
 * are picked as MakeSelectMonsters does - a left click for one, a left drag or two right clicks for a rectangle - until
 * -stop. -cancel takes back the last pick, then the clear mob; -redo puts them back.
 */
export class MakeClearMob extends MakeSelectMonsters {
    private disableDuration: number
    private clearMob?: ClearMob
    private triggerMob?: Monster
    /** The block mobs added, pick by pick: the first nbPicksMade are on the clear mob, the next ones cancelled */
    private picks: Monster[][] = []
    private nbPicksMade = 0

    constructor(maker: unit, disableDuration: number) {
        super(maker, 'createClearMob')

        if (
            disableDuration !== 0 &&
            (disableDuration > CLEAR_MOB_MAX_DURATION || disableDuration < FRONT_MONTANT_DURATION)
        ) {
            throw 'ClearMob : wrong duration'
        }

        this.disableDuration = disableDuration
    }

    private createClearMob = () => {
        if (this.triggerMob) {
            this.clearMob = this.escaper.getMakingLevel().clearMobs.new(this.triggerMob, this.disableDuration, true)
        }
    }

    private setTriggerMob = (monster: Monster) => {
        this.triggerMob = monster
        this.picks = []
        this.nbPicksMade = 0
        this.createClearMob()
        Text.mkP(
            this.makerOwner,
            'trigger mob added for a new clear mob: now pick its block mobs (left click, left drag or two right clicks)'
        )
    }

    /** A right click: on the trigger mob first, then a corner of a rectangle of block mobs */
    doActions = () => {
        if (!this.doBaseActions()) {
            return
        }

        if (this.clearMob) {
            this.selectionRightClick()
            return
        }

        const monster = this.escaper.getMakingLevel().monsters.getMonsterNear(this.orderX, this.orderY)
        monster ? this.setTriggerMob(monster) : Text.erP(this.makerOwner, 'no monster clicked for your making level')
    }

    protected onMonstersSelected(monsters: Monster[]) {
        const clearMob = this.clearMob
        if (!clearMob) {
            monsters.length === 1
                ? this.setTriggerMob(monsters[0])
                : Text.erP(this.makerOwner, 'click a single monster for the trigger mob')
            return
        }

        //vérification que le clear mob existe toujours
        if (!clearMob.getTriggerMob()) {
            Text.erP(this.makerOwner, 'the clear mob you are working on has been removed')
            this.escaper.destroyMake()
            return
        }

        const added = monsters.filter(monster => monster !== clearMob.getTriggerMob() && clearMob.addBlockMob(monster))
        if (added.length === 0) {
            Text.erP(
                this.makerOwner,
                monsters.length === 1
                    ? 'this monster is already a block mob of this clear mob'
                    : 'these monsters are already block mobs of this clear mob'
            )
            return
        }

        // a new pick drops the cancelled ones
        this.picks.splice(this.nbPicksMade)
        this.picks.push(added)
        this.nbPicksMade++
        Text.mkP(this.makerOwner, added.length === 1 ? 'block mob added' : I2S(added.length) + ' block mobs added')
    }

    cancelLastAction = () => {
        if (this.cancelCorner()) {
            return true
        }

        if (!this.clearMob) {
            return false
        }

        if (this.nbPicksMade > 0) {
            this.nbPicksMade--
            const pick = this.picks[this.nbPicksMade]
            for (const _ of pick) {
                this.clearMob.removeLastBlockMob()
            }
            Text.mkP(
                this.makerOwner,
                pick.length === 1 ? 'last block mob removed' : I2S(pick.length) + ' last block mobs removed'
            )
        } else {
            this.clearMob.destroy()
            delete this.clearMob
            Text.mkP(this.makerOwner, 'clear mob removed')
        }

        return true
    }

    redoLastAction = () => {
        if (!this.clearMob) {
            if (!this.triggerMob) {
                return false
            }
            this.createClearMob()
            Text.mkP(this.makerOwner, 'trigger mob added for a new clear mob')
            return true
        }

        if (this.nbPicksMade >= this.picks.length) {
            return false
        }

        const pick = this.picks[this.nbPicksMade]
        this.nbPicksMade++
        for (const monster of pick) {
            this.clearMob.addBlockMob(monster)
        }
        Text.mkP(this.makerOwner, pick.length === 1 ? 'block mob added' : I2S(pick.length) + ' block mobs added')
        return true
    }
}
