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
 * What a property of the monsters picked is given: { value } - a value undefined to remove it - or undefined to leave
 * it as each monster has it. Not null against undefined: both are nil in Lua, which told "remove" from "leave" no more.
 */
export type JumpPadChange<T> = { value: T | undefined } | undefined

/**
 * -setMonsterJumpPad and -setMonsterJumpPadEffect: the monsters picked as MakeSelectMonsters does are given the
 * height of a jump pad, its effect, or both, until -stop. What is not given is left as each monster has it.
 */
export class MakeSetMonsterJumpPad extends MakeSelectMonsters {
    private jumpPad: JumpPadChange<number>
    private effect: JumpPadChange<string>

    constructor(maker: unit, jumpPad: JumpPadChange<number>, effect: JumpPadChange<string>) {
        super(maker, 'setMonsterJumpPad')
        this.jumpPad = jumpPad
        this.effect = effect
    }

    protected onMonstersSelected(monsters: Monster[]) {
        const changes: MonsterChange<JumpPad>[] = []

        for (const monster of monsters) {
            const before = getJumpPad(monster)
            const after: JumpPad = {
                jumpPad: this.jumpPad ? this.jumpPad.value : before.jumpPad,
                effect: this.effect ? this.effect.value : before.effect,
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
        if (this.jumpPad) {
            const jumpPad = this.jumpPad.value
            parts.push(jumpPad === undefined ? 'no jump pad' : 'jump pad ' + I2S(jumpPad))
        }
        if (this.effect) {
            const effect = this.effect.value
            parts.push(effect === undefined ? 'no effect' : 'effect ' + effect)
        }
        return parts.join(', ')
    }
}
