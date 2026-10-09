import { Text } from '../../01_libraries/Text'
import { Level } from '../../04_STRUCTURES/Level/Level'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { MakeAction } from './MakeAction'

/**
 * Monsters moved together by -massMoveMonsters, for -cancel and -redo: each mirrored, turned by angle around cx, cy then
 * shifted, as MakeMoveMonsterAction does for one. fixedFacings: for each, the way it was given in place of a way drawn
 * at random, before being turned (null: it kept its own)
 */
export class MakeMassMoveMonstersAction extends MakeAction {
    private monsters: Monster[]
    private fixedFacings: (number | null)[]
    private dx: number
    private dy: number
    private angle: number
    private cx: number
    private cy: number
    private mirror: boolean

    constructor(
        level: Level,
        monsters: Monster[],
        fixedFacings: (number | null)[],
        dx: number,
        dy: number,
        angle: number,
        cx: number,
        cy: number,
        mirror: boolean
    ) {
        super(level)
        this.monsters = monsters
        this.fixedFacings = fixedFacings
        this.dx = dx
        this.dy = dy
        this.angle = angle
        this.cx = cx
        this.cy = cy
        this.mirror = mirror
    }

    destroy = () => {}

    cancel = (): boolean => {
        if (!this.isActionMadeB) {
            return false
        }
        // as MakeMoveMonsterAction undoes it
        const angle = this.mirror ? this.angle : -this.angle
        for (let i = 0; i < this.monsters.length; i++) {
            const monster = this.monsters[i]
            if (monster.isDeleted()) {
                continue
            }
            monster.moveBy(-this.dx, -this.dy, angle, this.cx + this.dx, this.cy + this.dy, this.mirror)
            if (this.fixedFacings[i] !== null) {
                monster.makeFacingRandom()
                monster.moveBy(0, 0) // its unit made again, facing at random
            }
        }
        this.isActionMadeB = false
        this.owner && Text.mkP(this.owner.getPlayer(), 'monsters move cancelled')
        return true
    }

    redo = (): boolean => {
        if (this.isActionMadeB) {
            return false
        }
        for (let i = 0; i < this.monsters.length; i++) {
            const monster = this.monsters[i]
            if (monster.isDeleted()) {
                continue
            }
            const fixedFacing = this.fixedFacings[i]
            fixedFacing !== null && monster.fixRandomFacing(fixedFacing)
            monster.moveBy(this.dx, this.dy, this.angle, this.cx, this.cy, this.mirror)
        }
        this.isActionMadeB = true
        this.owner && Text.mkP(this.owner.getPlayer(), 'monsters move redone')
        return true
    }
}
