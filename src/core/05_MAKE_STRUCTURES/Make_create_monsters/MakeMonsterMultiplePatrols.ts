import { Text } from 'core/01_libraries/Text'
import { MonsterMultiplePatrols } from '../../04_STRUCTURES/Monster/MonsterMultiplePatrols'
import { MonsterType } from '../../04_STRUCTURES/Monster/MonsterType'
import { LandmarkForMake } from '../Make/LandmarkForMake'
import { Make } from '../Make/Make'
import { ghostModelOfMonsterType } from '../Make_move_monsters/MonsterGhost'
import { MakeMonsterAction } from '../MakeLastActions/MakeMonsterAction'
import { MonsterCreationGhost } from './MonsterCreationGhost'

export class MakeMonsterMultiplePatrols extends Make {
    private mt: MonsterType
    private mode: string //normal ou string
    private lastX: number[] = []
    private lastY: number[] = []
    private lastLocId: number
    private locPointeur: number
    private landmarkForMake?: LandmarkForMake
    /** The ghost of the monster the first click would make, under the mouse: none while one is being made */
    private ghost: MonsterCreationGhost
    private monster?: MonsterMultiplePatrols

    constructor(maker: unit, mode: string, mt: MonsterType) {
        super(maker, 'monsterCreateMultiplePatrols')

        if (mode !== 'normal' && mode !== 'string') {
            throw this.constructor.name + ' : wrong mode "' + mode + '"'
        }

        this.mt = mt
        this.mode = mode
        this.lastLocId = -1
        this.locPointeur = -1
        this.ghost = new MonsterCreationGhost(this.escaper, ghostModelOfMonsterType(mt), undefined, undefined, (x, y) =>
            this.previewPatrol(x, y)
        )
    }

    /** Made at the first click: no ghost while it stands on the map, its patrol drawn as the next click would make it */
    private refreshGhost = () => {
        this.locPointeur >= 0 ? this.ghost.hide() : this.ghost.follow()
        this.ghost.refreshPatrolPreview()
    }

    /**
     * The patrol of the monster being made with a next location where the mouse is: its legs one after the other, back
     * from the last one to the first in the normal mode, as it walks them (see MonsterMultiplePatrols)
     */
    private previewPatrol = (x: number, y: number) => {
        const monster = this.monster
        if (!monster || this.locPointeur < 0) {
            return undefined
        }

        const xs = monster.x
        const ys = monster.y
        const segments: number[] = []
        for (let i = 1; i < xs.length; i++) {
            segments.push(xs[i - 1], ys[i - 1], xs[i], ys[i])
        }
        const last = xs.length - 1
        segments.push(xs[last], ys[last], x, y)
        if (this.mode === 'normal' && xs.length >= 2) {
            segments.push(x, y, xs[0], ys[0])
        }
        return segments
    }

    getMonsterType = (): MonsterType => {
        return this.mt
    }

    getMode = (): string => {
        return this.mode
    }

    getMonster = () => {
        return this.monster
    }

    nextMonster = () => {
        this.lastLocId = -1
        this.locPointeur = -1

        this.landmarkForMake && this.landmarkForMake.destroy()
        delete this.landmarkForMake

        if (this.monster) {
            this.escaper.newAction(new MakeMonsterAction(this.escaper.getMakingLevel(), this.monster))
            delete this.monster
        }

        this.refreshGhost()
    }

    getLocPointeur = (): number => {
        return this.locPointeur
    }

    setUnitLastClicPosition = (x: number, y: number) => {
        if (!this.landmarkForMake) {
            this.landmarkForMake = new LandmarkForMake(this.escaper, x, y)
        } else {
            this.landmarkForMake.move(x, y)
        }
    }

    saveLoc = (x: number, y: number) => {
        this.locPointeur = this.locPointeur + 1
        this.lastX[this.locPointeur] = x
        this.lastY[this.locPointeur] = y
        this.lastLocId = this.locPointeur
        this.setUnitLastClicPosition(x, y)
        this.escaper.destroyCancelledActions()
        this.refreshGhost()
    }

    unsaveLoc = (): boolean => {
        if (this.locPointeur < 0) {
            return false
        }

        this.monster && this.monster.destroyLastLoc()

        this.locPointeur = this.locPointeur - 1
        if (this.locPointeur >= 0) {
            this.setUnitLastClicPosition(this.lastX[this.locPointeur], this.lastY[this.locPointeur])
        } else {
            this.landmarkForMake && this.landmarkForMake.destroy()
            delete this.landmarkForMake
            this.monster && this.monster.removeUnit()
        }
        this.refreshGhost()
        return true
    }

    setMonster = (monster: MonsterMultiplePatrols) => {
        if (this.monster) {
            this.monster.destroy()
        }
        this.monster = monster
        this.ghost.refreshPatrolPreview()
    }

    cancelLastAction = () => {
        return this.unsaveLoc()
    }

    redoLastAction = () => {
        if (this.locPointeur < this.lastLocId) {
            this.locPointeur = this.locPointeur + 1
            this.monster && this.monster.addNewLoc(this.lastX[this.locPointeur], this.lastY[this.locPointeur])
            this.setUnitLastClicPosition(this.lastX[this.locPointeur], this.lastY[this.locPointeur])
            this.refreshGhost()
            return true
        }
        return false
    }

    destroy = () => {
        if (this.monster) {
            this.escaper.newAction(new MakeMonsterAction(this.escaper.getMakingLevel(), this.monster))
        }

        this.landmarkForMake && this.landmarkForMake.destroy()
        delete this.landmarkForMake
        this.ghost.destroy()

        super.destroy()
    }

    doActions = () => {
        if (super.doBaseActions()) {
            let erreur: number

            if (this.getLocPointeur() >= 0) {
                if (this.monster) {
                    erreur = this.monster.addNewLoc(this.orderX, this.orderY)
                    if (erreur > 0) {
                        if (erreur === 2) {
                            Text.erP(this.makerOwner, 'Too close to the last location !')
                        }
                        if (erreur === 1) {
                            Text.erP(this.makerOwner, 'Too close to the first location !')
                        }
                    } else {
                        this.saveLoc(this.orderX, this.orderY)
                    }
                }
            } else {
                MonsterMultiplePatrols.destroyLocs()
                MonsterMultiplePatrols.storeNewLoc(this.orderX, this.orderY)
                this.saveLoc(this.orderX, this.orderY)

                const monster = new MonsterMultiplePatrols(this.getMonsterType(), this.getMode())
                this.escaper.getMakingLevel().monsters.new(monster, true)
                this.setMonster(monster)
            }
        }
    }
}
