import { Text } from '../../01_libraries/Text'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { MakeSelectMonsters } from '../Make/MakeSelectMonsters'
import { MakeDeleteMonstersAction } from '../MakeLastActions/MakeDeleteMonstersAction'

/** -deleteCaster: the casters picked as MakeSelectMonsters does are deleted, until -stop */
export class MakeDeleteCasters extends MakeSelectMonsters {
    constructor(maker: unit) {
        super(maker, 'deleteCasters', ['Caster'], 'caster')
    }

    protected onMonstersSelected(casters: Monster[]) {
        for (const caster of casters) {
            caster.delete()
        }

        Text.mkP(this.makerOwner, I2S(casters.length) + (casters.length > 1 ? ' casters removed.' : ' caster removed.'))
        this.escaper.newAction(new MakeDeleteMonstersAction(this.escaper.getMakingLevel(), casters))
    }
}
