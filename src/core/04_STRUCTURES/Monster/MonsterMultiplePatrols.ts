import { arrayValuesRound, GetLocDist } from 'core/01_libraries/Basic_functions'
import { Constants } from 'core/01_libraries/Constants'
import { udg_monsters } from '../../../../globals'
import { ArrivalWatch } from './ArrivalWatch'
import type { ContactAreaBuilder } from './ContactChunks'
import { requestContactChunksRebuild } from './ContactChunks'
import { Monster } from './Monster'
import { NewPatrolMonster } from './Monster_functions'
import { MonsterType } from './MonsterType'
import { turned, turnPointAround } from './TurnAround'

export class MonsterMultiplePatrols extends Monster {
    static X: number[] = []
    static Y: number[] = []

    private currentMove: number
    private sens: number //0 : normal toujours positif, 1 : sens normal avec changement, 2 : sens inversé avec changement

    x: number[] = []
    y: number[] = []

    /**
     * The point the unit walks to, its arrival watched: a native region only told when a unit crossed into it, and a
     * unit already standing on its next point, or stopping at the edge of a small one, was left standing for good.
     */
    private arrivalWatch = new ArrivalWatch(() => this.nextMove())

    constructor(mt: MonsterType, mode: string, forceId: number | null = null) {
        super(mt, forceId)

        //mode == "normal" (0, 1, 2, 3, 0 , 1...) ou mode == "string" (0, 1, 2, 3, 2, 1...)
        if (mode !== 'normal' && mode !== 'string') {
            throw this.constructor.name + ' : wrong mode "' + mode + '"'
        }

        if (mode === 'normal') {
            this.sens = 0
        } else {
            this.sens = 1
        }

        MonsterMultiplePatrols.X.forEach((x, n) => {
            this.x[n] = x
            this.y[n] = MonsterMultiplePatrols.Y[n]
        })

        this.currentMove = -1
        MonsterMultiplePatrols.destroyLocs()
    }

    static count = () => {
        let n = 0

        for (const [_, monster] of pairs(udg_monsters)) {
            if (monster instanceof MonsterMultiplePatrols) {
                n++
            }
        }

        return n
    }

    static storeNewLoc(x: number, y: number) {
        const nbLocsBefore = MonsterMultiplePatrols.X.length
        MonsterMultiplePatrols.X[nbLocsBefore] = x
        MonsterMultiplePatrols.Y[nbLocsBefore] = y
        return true
    }

    static destroyLocs() {
        MonsterMultiplePatrols.X = []
        MonsterMultiplePatrols.Y = []
    }

    getContactAreaLabel(): string {
        return this.circleMobParent ? super.getContactAreaLabel() : 'multiplePatrol'
    }

    protected describeOwnContactArea(area: ContactAreaBuilder) {
        for (let i = 0; i < this.x.length; i++) {
            if (i === 0) {
                area.addPoint(this.x[i], this.y[i])
            } else {
                area.addSegment(this.x[i - 1], this.y[i - 1], this.x[i], this.y[i])
            }
        }

        // the last leg, walked back to the first point in "normal" mode
        if (this.sens === 0 && this.x.length > 2) {
            area.addSegment(this.x[this.x.length - 1], this.y[this.y.length - 1], this.x[0], this.y[0])
        }
    }

    activateMove(id: number) {
        if (!this.u) {
            return
        }

        this.arrivalWatch.walkTo(this.u, this.x[id], this.y[id])
    }

    nextMove = () => {
        const lastLocInd = this.x.length - 1

        if (this.sens === 0 || this.sens === 1) {
            if (this.currentMove >= lastLocInd) {
                if (this.sens === 0) {
                    this.currentMove = 0
                } else {
                    this.sens = 2
                    this.currentMove = this.currentMove - 1
                }
            } else {
                this.currentMove = this.currentMove + 1
            }
        } else {
            if (this.currentMove <= 0) {
                this.sens = 1
                this.currentMove = 1
            } else {
                this.currentMove = this.currentMove - 1
            }
        }

        this.activateMove(this.currentMove)
    }

    createUnit = () => {
        if (this.x.length < 2) {
            return //need at least 2 locations to create a unit
        }

        super.createUnit(() =>
            this.mt ? NewPatrolMonster(this.mt, this.x[0], this.y[0], this.x[1], this.y[1]) : undefined
        )

        this.currentMove = 1
        if (this.sens === 2) {
            this.sens = 1
        }
        this.activateMove(1)
    }

    removeUnit() {
        this.arrivalWatch.stop()
        super.removeUnit()
    }

    getX = (id: number) => {
        return this.x[id]
    }

    getY = (id: number): number => {
        return this.y[id]
    }

    destroyLastLoc = (): boolean => {
        const lastLocInd = this.x.length - 1

        if (lastLocInd < 0) {
            return false
        }

        delete this.x[lastLocInd]
        delete this.y[lastLocInd]
        requestContactChunksRebuild()

        if (lastLocInd === 1) {
            this.removeUnit()
        }

        if (lastLocInd === this.currentMove) {
            this.currentMove = this.currentMove - 1
            this.activateMove(this.currentMove)
        }

        return true
    }

    addNewLocAt(id: number, x: number, y: number) {
        this.x[id] = x
        this.y[id] = y
        requestContactChunksRebuild() // one more leg it can be touched along
    }

    setLocAt(id: number, x: number, y: number) {
        this.x[id] = x
        this.y[id] = y
        if (id === this.currentMove) {
            this.activateMove(id)
        }
        requestContactChunksRebuild()
    }

    /**
     * Every leg, and the one back from the last point to the first in "normal" mode, as describeOwnContactArea has
     * them: in "string" mode the monster turns back at the last point, never walking from it to the first
     */
    forEachPatrolSegment(cb: (this: void, x1: number, y1: number, x2: number, y2: number) => void) {
        for (let i = 1; i < this.x.length; i++) {
            cb(this.x[i - 1], this.y[i - 1], this.x[i], this.y[i])
        }

        if (this.sens === 0 && this.x.length > 2) {
            const last = this.x.length - 1
            cb(this.x[last], this.y[last], this.x[0], this.y[0])
        }
    }

    protected hasMovePoints() {
        return true
    }

    movesByOrders() {
        return true
    }

    protected turnPointsAround(cx: number, cy: number, angle: number, mirror: boolean) {
        for (let i = 0; i < this.x.length; i++) {
            turnPointAround(this.x[i], this.y[i], cx, cy, angle, mirror)
            this.x[i] = turned.x
            this.y[i] = turned.y
        }
        return true
    }

    protected movePointsBy(dx: number, dy: number) {
        for (let i = 0; i < this.x.length; i++) {
            this.x[i] += dx
            this.y[i] += dy
        }
        return true
    }

    addNewLoc(x: number, y: number) {
        let lastLocInd = this.x.length - 1

        if (GetLocDist(this.getX(lastLocInd), this.getY(lastLocInd), x, y) <= Constants.PATROL_DISTANCE_MIN) {
            return 2
        }

        if (
            lastLocInd >= 0 &&
            this.sens === 0 &&
            GetLocDist(this.x[0], this.y[0], x, y) <= Constants.PATROL_DISTANCE_MIN
        ) {
            return 1
        }

        lastLocInd++

        this.addNewLocAt(lastLocInd, x, y)
        if (lastLocInd === 1) {
            this.createUnit()
        }

        return 0
    }

    destroy = () => {
        while (this.destroyLastLoc()) {}
        super.destroy()

        this.arrivalWatch.stop()
    }

    toJson() {
        const output = super.toJson()
        if (output) {
            output['mode'] = this.sens > 0 ? 'string' : 'normal'
            output['xArr'] = arrayValuesRound(this.x)
            output['yArr'] = arrayValuesRound(this.y)
        }
        return output
    }
}
