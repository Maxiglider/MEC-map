import { Text } from '../../01_libraries/Text'
import { Level } from '../../04_STRUCTURES/Level/Level'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { MakeAction } from './MakeAction'

/**
 * A monster mirrored, turned by angle around cx, cy then shifted by -moveMonster, for -cancel and -redo. fixedFacing: the
 * way it was given in place of a way drawn at random, before being turned (null: it kept its own)
 */
export class MakeMoveMonsterAction extends MakeAction {
    private monster: Monster
    private dx: number
    private dy: number
    private angle: number
    private cx: number
    private cy: number
    private mirror: boolean
    private fixedFacing: number | null

    constructor(
        level: Level,
        monster: Monster,
        dx: number,
        dy: number,
        angle = 0,
        cx = 0,
        cy = 0,
        mirror = false,
        fixedFacing: number | null = null
    ) {
        super(level)
        this.monster = monster
        this.dx = dx
        this.dy = dy
        this.angle = angle
        this.cx = cx
        this.cy = cy
        this.mirror = mirror
        this.fixedFacing = fixedFacing
    }

    destroy = () => {}

    cancel = (): boolean => {
        if (!this.isActionMadeB || this.monster.isDeleted()) {
            return false
        }
        // turned back around where the turning point went, then shifted back: a mirrored one is mirrored again, and
        // mirroring then turning by angle undoes turning by angle after mirroring
        const angle = this.mirror ? this.angle : -this.angle
        this.monster.moveBy(-this.dx, -this.dy, angle, this.cx + this.dx, this.cy + this.dy, this.mirror)
        if (this.fixedFacing !== null) {
            this.monster.makeFacingRandom()
            this.monster.moveBy(0, 0) // its unit made again, facing at random
        }
        this.isActionMadeB = false
        this.owner && Text.mkP(this.owner.getPlayer(), 'monster move cancelled')
        return true
    }

    redo = (): boolean => {
        if (this.isActionMadeB || this.monster.isDeleted()) {
            return false
        }
        this.fixedFacing !== null && this.monster.fixRandomFacing(this.fixedFacing)
        this.monster.moveBy(this.dx, this.dy, this.angle, this.cx, this.cy, this.mirror)
        this.isActionMadeB = true
        this.owner && Text.mkP(this.owner.getPlayer(), 'monster move redone')
        return true
    }
}
