import { Text } from '../../01_libraries/Text'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { MonsterType } from '../../04_STRUCTURES/Monster/MonsterType'
import { MakeSelectMonsters } from '../Make/MakeSelectMonsters'
import { MakeMonstersChangeAction, MonsterChange } from '../MakeLastActions/MakeMonstersChangeAction'

/** -setUnitMonsterType: the monsters picked as MakeSelectMonsters does are given a monster type, until -stop */
export class MakeSetUnitMonsterType extends MakeSelectMonsters {
    private mt: MonsterType

    constructor(maker: unit, mt: MonsterType) {
        super(maker, 'setUnitMonsterType')
        this.mt = mt
    }

    protected onMonstersSelected(monsters: Monster[]) {
        const changes: MonsterChange<MonsterType>[] = []
        for (const monster of monsters) {
            const before = monster.getMonsterType()
            if (before && monster.setMonsterType(this.mt)) {
                changes.push({ monster, before, after: this.mt })
            }
        }

        const nbMonstersFixed = changes.length
        if (nbMonstersFixed > 0) {
            this.escaper.newAction(
                new MakeMonstersChangeAction(
                    this.escaper.getMakingLevel(),
                    changes,
                    (monster, mt) => monster.setMonsterType(mt),
                    'monster type change'
                )
            )
        }

        Text.mkP(this.makerOwner, I2S(nbMonstersFixed) + (nbMonstersFixed > 1 ? ' monsters fixed.' : ' monster fixed.'))
    }
}
