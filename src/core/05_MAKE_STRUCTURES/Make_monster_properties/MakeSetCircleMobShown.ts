import { Text } from '../../01_libraries/Text'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { MakeSelectMonsters } from '../Make/MakeSelectMonsters'
import { MakeMonstersChangeAction, MonsterChange } from '../MakeLastActions/MakeMonstersChangeAction'

const setCircleMobShown = (monster: Monster, shown: boolean) => {
    monster.getCircleMobParent()?.setMobShown(monster, shown)
}

/**
 * -setCircleMobShown: the monsters of circles picked as MakeSelectMonsters does are hidden, a gap turning with their
 * circle in their place, or shown again, until -stop. The last monster shown of a circle stays so.
 */
export class MakeSetCircleMobShown extends MakeSelectMonsters {
    private shown: boolean

    constructor(maker: unit, shown: boolean) {
        super(maker, 'setCircleMobShown')
        this.shown = shown
    }

    protected onMonstersSelected(monsters: Monster[]) {
        const changes: MonsterChange<boolean>[] = []
        let nbOffCircle = 0
        let nbLastShown = 0

        for (const monster of monsters) {
            const circleMob = monster.getCircleMobParent()
            if (!circleMob) {
                nbOffCircle++
                continue
            }

            const before = !circleMob.isMobHidden(monster.getId())
            if (before === this.shown) {
                continue
            }

            if (circleMob.setMobShown(monster, this.shown)) {
                changes.push({ monster, before, after: this.shown })
            } else {
                nbLastShown++
            }
        }

        if (changes.length > 0) {
            this.escaper.newAction(
                new MakeMonstersChangeAction(
                    this.escaper.getMakingLevel(),
                    changes,
                    setCircleMobShown,
                    this.shown ? 'circle mob showing' : 'circle mob hiding'
                )
            )
        }

        const done = this.shown ? ' shown again' : ' hidden'
        let message = I2S(changes.length) + (changes.length > 1 ? ' circle mobs' : ' circle mob') + done
        if (nbLastShown > 0) {
            message = message + ', ' + I2S(nbLastShown) + ' kept: a circle keeps one monster shown at least'
        }
        if (nbOffCircle > 0) {
            message = message + ', ' + I2S(nbOffCircle) + ' not on a circle left out'
        }
        changes.length > 0 ? Text.mkP(this.makerOwner, message) : Text.erP(this.makerOwner, message)
    }
}
