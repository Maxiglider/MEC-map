import { Text } from '../../01_libraries/Text'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { MakeSelectMonsters } from '../Make/MakeSelectMonsters'
import { MakeMonstersChangeAction, MonsterChange } from '../MakeLastActions/MakeMonstersChangeAction'

/** What makes a monster a jump pad: the height it throws a hero to (none: no jump pad), and the effect shown then */
type JumpPad = { jumpPad: number | undefined; effect: string | undefined }

const getJumpPad = (monster: Monster): JumpPad => ({
    jumpPad: monster.getJumpPad(),
    effect: monster.getJumpPadEffect(),
})

const setJumpPad = (monster: Monster, { jumpPad, effect }: JumpPad) => {
    monster.setJumpPad(jumpPad)
    monster.setJumpPadEffect(effect)
}

/**
 * -setMonsterJumpPad and -setMonsterJumpPadEffect: the monsters picked as MakeSelectMonsters does are given the
 * height of a jump pad, its effect, or both, until -stop. What is not given (null) is left as each monster has it.
 */
export class MakeSetMonsterJumpPad extends MakeSelectMonsters {
    private jumpPad: number | undefined | null
    private effect: string | undefined | null

    constructor(maker: unit, jumpPad: number | undefined | null, effect: string | undefined | null) {
        super(maker, 'setMonsterJumpPad')
        this.jumpPad = jumpPad
        this.effect = effect
    }

    protected onMonstersSelected(monsters: Monster[]) {
        const changes: MonsterChange<JumpPad>[] = []

        for (const monster of monsters) {
            const before = getJumpPad(monster)
            const after: JumpPad = {
                jumpPad: this.jumpPad === null ? before.jumpPad : this.jumpPad,
                effect: this.effect === null ? before.effect : this.effect,
            }
            setJumpPad(monster, after)
            changes.push({ monster, before, after })
        }

        this.escaper.newAction(
            new MakeMonstersChangeAction(this.escaper.getMakingLevel(), changes, setJumpPad, 'jump pad change')
        )

        Text.mkP(
            this.makerOwner,
            I2S(monsters.length) + (monsters.length > 1 ? ' monsters' : ' monster') + ' changed: ' + this.describe()
        )
    }

    private describe = () => {
        const parts: string[] = []
        if (this.jumpPad !== null) {
            parts.push(this.jumpPad === undefined ? 'no jump pad' : 'jump pad ' + I2S(this.jumpPad))
        }
        if (this.effect !== null) {
            parts.push(this.effect === undefined ? 'no effect' : 'effect ' + this.effect)
        }
        return parts.join(', ')
    }
}
