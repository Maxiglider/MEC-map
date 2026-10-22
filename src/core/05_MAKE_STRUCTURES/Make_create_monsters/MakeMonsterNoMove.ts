import { MonsterNoMove } from '../../04_STRUCTURES/Monster/MonsterNoMove'
import { MonsterType } from '../../04_STRUCTURES/Monster/MonsterType'
import { Make } from '../Make/Make'
import { ghostModelOfMonsterType } from '../Make_move_monsters/MonsterGhost'
import { MakeDeleteMonstersAction } from '../MakeLastActions/MakeDeleteMonstersAction'
import { MakeMonsterAction } from '../MakeLastActions/MakeMonsterAction'
import { MonsterCreationGhost } from './MonsterCreationGhost'

/**
 * -createMonsterImmobile (crmi): a monster where the maker clicks, facing the angle asked, or a way drawn at random for
 * each one - drawn before the click, so that the ghost faces it and the monster keeps it. With shift held, the ghost
 * faces the cursor: that way is the one of every monster made next, none drawn at random any more.
 */
export class MakeMonsterNoMove extends Make {
    private mt: MonsterType
    /** -1: a way drawn at random for each monster */
    private facingAngle: number
    /** The way the next monster will face: facingAngle, or the one drawn at random for it, on every machine alike */
    private nextFacing: number
    /** The ghost of the monster a click would make, under the mouse */
    private ghost: MonsterCreationGhost

    constructor(maker: unit, mt: MonsterType, facingAngle: number) {
        super(maker, 'monsterCreateNoMove')

        this.mt = mt
        this.facingAngle = facingAngle
        this.nextFacing = this.drawNextFacing()
        this.ghost = new MonsterCreationGhost(
            this.escaper,
            ghostModelOfMonsterType(mt),
            (x, y) => ({ x, y, facing: this.nextFacing }),
            facing => {
                this.facingAngle = facing
                this.nextFacing = facing
            }
        )
    }

    private drawNextFacing = () => (this.facingAngle === -1 ? GetRandomDirectionDeg() : this.facingAngle)

    destroy() {
        super.destroy()
        this.ghost.destroy()
    }

    getMonsterType = (): MonsterType => {
        return this.mt
    }

    getFacingAngle = (): number => {
        return this.facingAngle
    }

    doActions = () => {
        if (super.doBaseActions()) {
            // where its ghost stands, the cursor gone elsewhere if shift turned it
            const clickPoint = this.ghost.getClickPoint(this.orderX, this.orderY)
            this.orderX = clickPoint.x
            this.orderY = clickPoint.y

            if (this.getMonsterType().getCreateTerrainLabel()) {
                const targetMob = this.escaper
                    .getMakingLevel()
                    .monsters.getMonsterNoMoveNearTile(this.orderX, this.orderY)

                if (targetMob) {
                    if (targetMob.getMonsterType()?.getCreateTerrainLabel()) {
                        targetMob.delete()
                        targetMob.removeUnit() // delete checks if unit exists, mct units dont have a unit
                        this.escaper.newAction(new MakeDeleteMonstersAction(this.escaper.getMakingLevel(), [targetMob]))
                    }
                }
            }

            const monster = new MonsterNoMove(this.getMonsterType(), this.orderX, this.orderY, this.nextFacing)
            this.escaper.getMakingLevel().monsters.new(monster, true)
            this.escaper.newAction(new MakeMonsterAction(this.escaper.getMakingLevel(), monster))

            // the next one's, which its ghost faces at once
            this.nextFacing = this.drawNextFacing()
            this.ghost.setFacing(this.nextFacing)
        }
    }

    cancelLastAction = (): boolean => {
        //implement cancel/redo
        return false
    }

    redoLastAction = (): boolean => {
        return false
    }
}
