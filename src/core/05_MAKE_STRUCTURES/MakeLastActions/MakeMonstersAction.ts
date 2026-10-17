import { Text } from 'core/01_libraries/Text'
import { Level } from '../../04_STRUCTURES/Level/Level'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { MakeAction } from './MakeAction'

/** Monsters made together (copies pasted by -moveMonster), cancelled and redone together */
export class MakeMonstersAction extends MakeAction {
    private monsters: Monster[]

    constructor(level: Level, monsters: Monster[]) {
        super(level)
        this.monsters = monsters
        // made: their paths at once among those -debugRegions draws
        level.refreshMonstersDebugLines()
    }

    destroy = () => {
        if (!this.isActionMadeB) {
            for (const monster of this.monsters) {
                monster.destroy()
            }
        }
    }

    cancel = (): boolean => {
        if (!this.isActionMadeB) {
            return false
        }
        for (const monster of this.monsters) {
            monster.delete()
        }
        this.level?.refreshMonstersDebugLines()
        this.isActionMadeB = false
        this.owner && Text.mkP(this.owner.getPlayer(), 'monsters creation cancelled')
        return true
    }

    redo = (): boolean => {
        if (this.isActionMadeB) {
            return false
        }
        for (const monster of this.monsters) {
            monster.undelete()
        }
        this.level?.refreshMonstersDebugLines()
        this.isActionMadeB = true
        this.owner && Text.mkP(this.owner.getPlayer(), 'monsters creation redone')
        return true
    }
}
