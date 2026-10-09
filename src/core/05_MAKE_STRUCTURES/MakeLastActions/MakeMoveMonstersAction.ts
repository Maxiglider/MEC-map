import { Text } from '../../01_libraries/Text'
import { Level } from '../../04_STRUCTURES/Level/Level'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { MakeAction } from './MakeAction'

/**
 * A monster moved by -moveMonster: turned around cx, cy, its own point to turn around, and fixedFacing, the way it was
 * given in place of a way drawn at random before being turned (null: it kept its own)
 */
export type MovedMonster = { monster: Monster; cx: number; cy: number; fixedFacing: number | null }

/**
 * Monsters moved together by -moveMonster, for -cancel and -redo: each mirrored, turned by angle around its own point,
 * then shifted by dx, dy
 */
export class MakeMoveMonstersAction extends MakeAction {
    private moved: MovedMonster[]
    private dx: number
    private dy: number
    private angle: number
    private mirror: boolean

    constructor(level: Level, moved: MovedMonster[], dx: number, dy: number, angle: number, mirror: boolean) {
        super(level)
        this.moved = moved
        this.dx = dx
        this.dy = dy
        this.angle = angle
        this.mirror = mirror
    }

    destroy = () => {}

    private message = (what: string) => {
        this.owner && Text.mkP(this.owner.getPlayer(), (this.moved.length === 1 ? 'monster ' : 'monsters ') + what)
    }

    cancel = (): boolean => {
        if (!this.isActionMadeB) {
            return false
        }
        // turned back around where the turning point went, then shifted back: a mirrored one is mirrored again, and
        // mirroring then turning by angle undoes turning by angle after mirroring
        const angle = this.mirror ? this.angle : -this.angle
        for (const { monster, cx, cy, fixedFacing } of this.moved) {
            if (monster.isDeleted()) {
                continue
            }
            monster.moveBy(-this.dx, -this.dy, angle, cx + this.dx, cy + this.dy, this.mirror)
            if (fixedFacing !== null) {
                monster.makeFacingRandom()
                monster.moveBy(0, 0) // its unit made again, facing at random
            }
        }
        this.isActionMadeB = false
        this.message('move cancelled')
        return true
    }

    redo = (): boolean => {
        if (this.isActionMadeB) {
            return false
        }
        for (const { monster, cx, cy, fixedFacing } of this.moved) {
            if (monster.isDeleted()) {
                continue
            }
            fixedFacing !== null && monster.fixRandomFacing(fixedFacing)
            monster.moveBy(this.dx, this.dy, this.angle, cx, cy, this.mirror)
        }
        this.isActionMadeB = true
        this.message('move redone')
        return true
    }
}
