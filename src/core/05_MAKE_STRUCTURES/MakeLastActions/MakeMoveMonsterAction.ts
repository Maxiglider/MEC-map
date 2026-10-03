import { Text } from '../../01_libraries/Text'
import { Level } from '../../04_STRUCTURES/Level/Level'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { MakeAction } from './MakeAction'

/** A monster shifted by -moveMonster, for -cancel and -redo */
export class MakeMoveMonsterAction extends MakeAction {
    private monster: Monster
    private dx: number
    private dy: number

    constructor(level: Level, monster: Monster, dx: number, dy: number) {
        super(level)
        this.monster = monster
        this.dx = dx
        this.dy = dy
    }

    destroy = () => {}

    cancel = (): boolean => {
        if (!this.isActionMadeB || this.monster.isDeleted()) {
            return false
        }
        this.monster.moveBy(-this.dx, -this.dy)
        this.isActionMadeB = false
        this.owner && Text.mkP(this.owner.getPlayer(), 'monster move cancelled')
        return true
    }

    redo = (): boolean => {
        if (this.isActionMadeB || this.monster.isDeleted()) {
            return false
        }
        this.monster.moveBy(this.dx, this.dy)
        this.isActionMadeB = true
        this.owner && Text.mkP(this.owner.getPlayer(), 'monster move redone')
        return true
    }
}
