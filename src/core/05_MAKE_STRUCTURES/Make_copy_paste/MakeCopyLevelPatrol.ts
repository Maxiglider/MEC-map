import { Text } from 'core/01_libraries/Text'
import { Level } from 'core/04_STRUCTURES/Level/Level'
import { MemoryHandler } from 'Utils/MemoryHandler'
import { getUdgLevels } from '../../../../globals'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { MakeSelectMonsters } from '../Make/MakeSelectMonsters'
import { MakeMonstersAction } from '../MakeLastActions/MakeMonstersAction'

/** -copyLevelPatrol: the monsters picked as MakeSelectMonsters does are copied to another level, until -stop */
export class MakeCopyLevelPatrol extends MakeSelectMonsters {
    private targetLevel: Level

    constructor(maker: unit, targetLevel: Level) {
        super(maker, 'copyLevelPatrol')
        this.targetLevel = targetLevel
    }

    protected onMonstersSelected(monsters: Monster[]) {
        const copies: Monster[] = []

        for (const monster of monsters) {
            const json = monster.toJson()
            const copy = getUdgLevels().newFromJsonMonster(json, this.targetLevel, this.targetLevel.isActivated(), true)
            json && MemoryHandler.destroyObject(json)
            copy && copies.push(copy)
        }

        if (copies.length > 0) {
            this.escaper.newAction(new MakeMonstersAction(this.targetLevel, copies))
        }

        Text.mkP(
            this.makerOwner,
            I2S(copies.length) +
                (copies.length > 1 ? ' monsters' : ' monster') +
                ` copied to level: ${this.targetLevel.getId()}, pick the next ones to copy`
        )
    }
}
