import { Text } from '../../01_libraries/Text'
import { MonsterAnimation, MonsterType } from '../../04_STRUCTURES/Monster/MonsterType'
import { MakeAction } from './MakeAction'

/**
 * The animation of a monster type changed by -setMonsterAnimation, for -cancel and -redo: the one it had before, or
 * the one it was given, set again, its units made again to take it. Of no level: a type is of every one.
 */
export class MakeMonsterTypeAnimationAction extends MakeAction {
    private monsterType: MonsterType
    private before: MonsterAnimation
    private after: MonsterAnimation

    constructor(monsterType: MonsterType, before: MonsterAnimation, after: MonsterAnimation) {
        super()
        this.monsterType = monsterType
        this.before = before
        this.after = after
    }

    destroy = () => {}

    cancel = (): boolean => {
        if (!this.isActionMadeB) {
            return false
        }
        this.monsterType.setAnimation(this.before, true)
        this.isActionMadeB = false
        this.owner && Text.mkP(this.owner.getPlayer(), 'monster type animation change cancelled')
        return true
    }

    redo = (): boolean => {
        if (this.isActionMadeB) {
            return false
        }
        this.monsterType.setAnimation(this.after, true)
        this.isActionMadeB = true
        this.owner && Text.mkP(this.owner.getPlayer(), 'monster type animation change redone')
        return true
    }
}
