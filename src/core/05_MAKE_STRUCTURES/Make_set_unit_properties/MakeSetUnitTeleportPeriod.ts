import { Text } from '../../01_libraries/Text'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import {
    MONSTER_TELEPORT_PERIOD_MAX,
    MONSTER_TELEPORT_PERIOD_MIN,
    MonsterTeleport,
} from '../../04_STRUCTURES/Monster/MonsterTeleport'
import { MakeSelectMonsters } from '../Make/MakeSelectMonsters'
import { MakeMonstersChangeAction, MonsterChange } from '../MakeLastActions/MakeMonstersChangeAction'

/** -setUnitTeleportPeriod: the teleporting monsters picked as MakeSelectMonsters does are given a period, until -stop */
export class MakeSetUnitTeleportPeriod extends MakeSelectMonsters {
    private period: number

    constructor(maker: unit, period: number) {
        super(maker, 'setUnitTeleportPeriod', ['MonsterTeleport'], 'teleporting monster')

        if (period < MONSTER_TELEPORT_PERIOD_MIN || period > MONSTER_TELEPORT_PERIOD_MAX) {
            throw this.constructor.name + ' : wrong period "' + period + '"'
        }

        this.period = period
    }

    protected onMonstersSelected(monsters: Monster[]) {
        const changes: MonsterChange<number>[] = []
        for (const monster of monsters) {
            if (monster instanceof MonsterTeleport) {
                const before = monster.getPeriod()
                monster.setPeriod(this.period)
                changes.push({ monster, before, after: this.period })
            }
        }

        const nbMonstersFixed = changes.length
        if (nbMonstersFixed > 0) {
            this.escaper.newAction(
                new MakeMonstersChangeAction(
                    this.escaper.getMakingLevel(),
                    changes,
                    (monster, period) => monster instanceof MonsterTeleport && monster.setPeriod(period),
                    'teleport period change'
                )
            )
        }

        Text.mkP(this.makerOwner, I2S(nbMonstersFixed) + (nbMonstersFixed > 1 ? ' monsters fixed.' : ' monster fixed.'))
    }
}
