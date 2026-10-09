import { Text } from '../../01_libraries/Text'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { MakeSelectMonsters } from '../Make/MakeSelectMonsters'
import { MakeMonstersChangeAction, MonsterChange } from '../MakeLastActions/MakeMonstersChangeAction'

/**
 * -randomizeMonsterUnitVariation: the monsters picked as MakeSelectMonsters does are given another variation at
 * random, those whose type is made with a destructable of several variations, until -stop
 */
export class MakeRandomizeMonsterUnitVariation extends MakeSelectMonsters {
    constructor(maker: unit) {
        super(maker, 'randomizeMonsterUnitVariation')
    }

    protected onMonstersSelected(monsters: Monster[]) {
        const changes: MonsterChange<number>[] = []
        for (const monster of monsters) {
            const before = monster.getDestructableVariation()
            if (monster.randomizeDestructableVariation()) {
                changes.push({ monster, before, after: monster.getDestructableVariation() })
            }
        }
        const randomized = changes.map(change => change.monster)

        if (changes.length > 0) {
            this.escaper.newAction(
                new MakeMonstersChangeAction(
                    this.escaper.getMakingLevel(),
                    changes,
                    (monster, variation) => monster.changeDestructableVariation(variation),
                    'variation change'
                )
            )
        }

        if (randomized.length === 0) {
            Text.erP(
                this.makerOwner,
                monsters.length === 1
                    ? 'this monster has no destructable of several variations'
                    : 'none of these monsters has a destructable of several variations'
            )
        } else if (monsters.length === 1) {
            Text.mkP(this.makerOwner, 'variation : ' + I2S(randomized[0].getDestructableVariation()))
        } else {
            Text.mkP(
                this.makerOwner,
                I2S(randomized.length) +
                    (randomized.length > 1 ? ' monsters' : ' monster') +
                    ' given another variation' +
                    (randomized.length < monsters.length
                        ? ' (' + I2S(monsters.length - randomized.length) + ' without several variations left out)'
                        : '')
            )
        }
    }
}
