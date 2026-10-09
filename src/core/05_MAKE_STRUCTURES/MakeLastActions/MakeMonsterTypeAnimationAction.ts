import { Text } from '../../01_libraries/Text'
import { MonsterAnimationMode, MonsterType } from '../../04_STRUCTURES/Monster/MonsterType'
import { MakeAction } from './MakeAction'

/** The animation of a monster type, as -setMonsterAnimation sets it: no mode for none */
export type MonsterTypeAnimation = {
    mode: MonsterAnimationMode | undefined
    animation: string | undefined
    speedRatio: number
    effect: string | undefined
}

export const getMonsterTypeAnimation = (monsterType: MonsterType): MonsterTypeAnimation => ({
    mode: monsterType.getAnimationMode(),
    animation: monsterType.getAnimationName(),
    speedRatio: monsterType.getAnimationSpeedRatio(),
    effect: monsterType.getAnimationEffect(),
})

const setMonsterTypeAnimation = (
    monsterType: MonsterType,
    { mode, animation, speedRatio, effect }: MonsterTypeAnimation
) => monsterType.setAnimation(mode, animation, speedRatio, effect, true)

/**
 * The animation of a monster type changed by -setMonsterAnimation, for -cancel and -redo: the one it had before, or
 * the one it was given, set again, its units made again to play it at their own speed ratio. Of no level: a type is of
 * every one.
 */
export class MakeMonsterTypeAnimationAction extends MakeAction {
    private monsterType: MonsterType
    private before: MonsterTypeAnimation
    private after: MonsterTypeAnimation

    constructor(monsterType: MonsterType, before: MonsterTypeAnimation, after: MonsterTypeAnimation) {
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
        setMonsterTypeAnimation(this.monsterType, this.before)
        this.isActionMadeB = false
        this.owner && Text.mkP(this.owner.getPlayer(), 'monster type animation change cancelled')
        return true
    }

    redo = (): boolean => {
        if (this.isActionMadeB) {
            return false
        }
        setMonsterTypeAnimation(this.monsterType, this.after)
        this.isActionMadeB = true
        this.owner && Text.mkP(this.owner.getPlayer(), 'monster type animation change redone')
        return true
    }
}
