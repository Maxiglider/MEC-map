import { Text } from '../../01_libraries/Text'
import { Make } from '../Make/Make'

export class MakeRandomizeMonsterUnitVariation extends Make {
    constructor(maker: unit) {
        super(maker, 'randomizeMonsterUnitVariation')
    }

    doActions = () => {
        if (super.doBaseActions()) {
            const monster = this.escaper.getMakingLevel().monsters.getMonsterNear(this.orderX, this.orderY)
            if (!monster) {
                return
            }

            if (monster.randomizeDestructableVariation()) {
                Text.mkP(this.makerOwner, 'variation : ' + I2S(monster.getDestructableVariation()))
            } else {
                Text.erP(this.makerOwner, 'this monster has no destructable of several variations')
            }
        }
    }
}
