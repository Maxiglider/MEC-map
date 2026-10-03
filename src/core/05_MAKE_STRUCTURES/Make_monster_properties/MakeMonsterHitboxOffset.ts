import { Text } from '../../01_libraries/Text'
import { requestContactChunksRebuild } from '../../04_STRUCTURES/Monster/ContactChunks'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { MONSTER_NEAR_DIFF_MAX } from '../../04_STRUCTURES/Monster/MonsterArray'
import { Make } from '../Make/Make'

/**
 * -setMonsterHitboxOffset clicks: a first click picks a monster of the making level, a second one is where the centre
 * of its collision circle goes. The offset from its unit is given to its monster type; then the next monster.
 */
export class MakeMonsterHitboxOffset extends Make {
    private monster: Monster | null = null

    constructor(maker: unit) {
        super(maker, 'monsterHitboxOffset')
    }

    doActions = () => {
        if (super.doBaseActions()) {
            if (!this.monster) {
                const monster = this.escaper.getMakingLevel().monsters.getMonsterNear(this.orderX, this.orderY)
                if (!monster || !monster.u || !monster.getMonsterType()) {
                    Text.erP(
                        this.makerOwner,
                        'no monster found near click location (max range: ' + MONSTER_NEAR_DIFF_MAX + ')'
                    )
                    return
                }
                this.monster = monster
                Text.mkP(this.makerOwner, 'click where the centre of its collision circle goes')
                return
            }

            const monster = this.monster
            const monsterType = monster.getMonsterType()
            this.monster = null

            // its unit may be gone since the first click: its level ended, or it was deleted
            if (!monster.u || !monsterType) {
                Text.erP(this.makerOwner, 'that monster is no longer on the map: click another one')
                return
            }

            // the very point clicked, not rounded to the grid of -roundToGrid: an offset is a matter of a few units
            const x = GetOrderTarget() ? this.orderX : GetOrderPointX()
            const y = GetOrderTarget() ? this.orderY : GetOrderPointY()
            const offsetX = R2I(x - GetUnitX(monster.u))
            const offsetY = R2I(y - GetUnitY(monster.u))

            monsterType.setHitboxOffset(offsetX, offsetY)
            // the spawned monsters already on the map were put in the contact chunks with the previous offset
            requestContactChunksRebuild()
            Text.mkP(
                this.makerOwner,
                `hitbox offset of "${monsterType.label}" set to ${offsetX} ${offsetY}: click the next monster`
            )
        }
    }
}
