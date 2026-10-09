import { Text } from '../../01_libraries/Text'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { MakeSelectMonsters } from '../Make/MakeSelectMonsters'
import { MakeDeleteMonstersAction } from '../MakeLastActions/MakeDeleteMonstersAction'

/** -deleteMonster: the monsters picked as MakeSelectMonsters does are deleted, until -stop */
export class MakeDeleteMonsters extends MakeSelectMonsters {
    constructor(maker: unit) {
        super(maker, 'deleteMonsters')
    }

    protected onMonstersSelected(monsters: Monster[]) {
        for (const monster of monsters) {
            monster.delete()
        }

        Text.mkP(
            this.makerOwner,
            I2S(monsters.length) + (monsters.length > 1 ? ' monsters removed.' : ' monster removed.')
        )
        this.escaper.newAction(new MakeDeleteMonstersAction(this.escaper.getMakingLevel(), monsters))
    }
}
