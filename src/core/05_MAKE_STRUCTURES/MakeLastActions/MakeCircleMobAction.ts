import { Text } from '../../01_libraries/Text'
import { Level } from '../../04_STRUCTURES/Level/Level'
import { CircleMob } from '../../04_STRUCTURES/Monster_properties/CircleMob'
import { MakeAction } from './MakeAction'

/**
 * A whole circle made by -createCircleMob, its center and its mobs, for -cancel and -redo once the making is over: the
 * same circle taken off and put back, so that what was changed on it since still finds it
 */
export class MakeCircleMobAction extends MakeAction {
    private circleMob: CircleMob

    constructor(level: Level, circleMob: CircleMob) {
        super(level)
        this.circleMob = circleMob
    }

    destroy = () => {}

    cancel = (): boolean => {
        if (!this.isActionMadeB || !this.circleMob.disable()) {
            return false
        }
        this.isActionMadeB = false
        this.owner && Text.mkP(this.owner.getPlayer(), 'circle mob creation cancelled')
        return true
    }

    redo = (): boolean => {
        if (this.isActionMadeB || !this.circleMob.enable()) {
            return false
        }
        this.isActionMadeB = true
        this.owner && Text.mkP(this.owner.getPlayer(), 'circle mob creation redone')
        return true
    }
}
