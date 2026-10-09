import { createTimer } from 'Utils/mapUtils'
import { udg_monsters } from '../../../../globals'
import { Constants } from '../../01_libraries/Constants'
import { Natives } from '../../wc3_natives_unsecured/Natives'
import type { ContactAreaBuilder } from './ContactChunks'
import { Monster } from './Monster'
import { MonsterMultiplePatrols } from './MonsterMultiplePatrols'
import { MonsterType } from './MonsterType'
import { NewPatrolMonster } from './Monster_functions'
import { turned, turnPointAround } from './TurnAround'

export const initMonsterSimplePatrol = () => {
    //vérification que les monstres multi-patrouilles patrouillent bien
    simplePatrolMobs = Natives.UCreateGroup()

    const checkSimplePatrolMobsPeriod = 5

    const CheckSimplePatrolMobsEnum = () => {
        if (GetUnitCurrentOrder(Natives.UGetEnumUnit()) === 0) {
            udg_monsters[GetUnitUserData(Natives.UGetEnumUnit())].createUnit()
        }
    }

    const CheckSimplePatrolMobs_Actions = () => {
        ForGroup(simplePatrolMobs, CheckSimplePatrolMobsEnum)
    }

    const Init_MonsterSimplePatrol = () => {
        createTimer(checkSimplePatrolMobsPeriod, true, CheckSimplePatrolMobs_Actions)
    }

    Init_MonsterSimplePatrol()
    /////////////////////////////////////////////////////////////////////////
}

let simplePatrolMobs: group

export class MonsterSimplePatrol extends Monster {
    x1: number
    y1: number
    x2: number
    y2: number

    constructor(mt: MonsterType, x1: number, y1: number, x2: number, y2: number, forceId: number | null = null) {
        super(mt, forceId)

        this.x1 = x1
        this.y1 = y1
        this.x2 = x2
        this.y2 = y2
    }

    static count = () => {
        let n = 0

        for (const [_, monster] of pairs(udg_monsters)) {
            if (monster instanceof MonsterSimplePatrol) {
                n++
            }
        }

        return n
    }

    getContactAreaLabel(): string {
        return this.circleMobParent ? super.getContactAreaLabel() : 'simplePatrol'
    }

    protected describeOwnContactArea(area: ContactAreaBuilder) {
        area.addSegment(this.x1, this.y1, this.x2, this.y2)
    }

    removeUnit() {
        if (this.u) {
            GroupRemoveUnit(simplePatrolMobs, this.u)
            super.removeUnit()
        }
    }

    killUnit = () => {
        if (this.u && IsUnitAliveBJ(this.u)) {
            GroupRemoveUnit(simplePatrolMobs, this.u)
            super.killUnit()
        }
    }

    createUnit = () => {
        super.createUnit(() => (this.mt ? NewPatrolMonster(this.mt, this.x1, this.y1, this.x2, this.y2) : undefined))

        this.u && GroupAddUnit(simplePatrolMobs, this.u)
    }

    forEachPatrolSegment(cb: (this: void, x1: number, y1: number, x2: number, y2: number) => void) {
        cb(this.x1, this.y1, this.x2, this.y2)
    }

    protected hasMovePoints() {
        return true
    }

    movesByOrders() {
        return true
    }

    protected turnPointsAround(cx: number, cy: number, angle: number, mirror: boolean) {
        turnPointAround(this.x1, this.y1, cx, cy, angle, mirror)
        this.x1 = turned.x
        this.y1 = turned.y
        turnPointAround(this.x2, this.y2, cx, cy, angle, mirror)
        this.x2 = turned.x
        this.y2 = turned.y
        return true
    }

    protected movePointsBy(dx: number, dy: number) {
        this.x1 += dx
        this.y1 += dy
        this.x2 += dx
        this.y2 += dy
        return true
    }

    toJson() {
        const output = super.toJson()
        if (output) {
            output['x1'] = R2I(this.x1)
            output['y1'] = R2I(this.y1)
            output['x2'] = R2I(this.x2)
            output['y2'] = R2I(this.y2)
        }
        return output
    }
}

export const createMonsterSmartPatrol = (
    mt: MonsterType,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    forceId: number | null = null
) => {
    const moveDistance = Math.sqrt(Math.pow(Math.abs(x1 - x2), 2) + Math.pow(Math.abs(y1 - y2), 2))

    if (moveDistance < Constants.MAX_DISTANCE_PER_MOVE_ORDER) {
        return new MonsterSimplePatrol(mt, x1, y1, x2, y2, forceId)
    } else {
        const amountOfPatrols = Math.ceil(moveDistance / Constants.MAX_DISTANCE_PER_MOVE_ORDER)
        const dx = (x1 - x2) / amountOfPatrols
        const dy = (y1 - y2) / amountOfPatrols

        MonsterMultiplePatrols.destroyLocs()

        for (let i = 0; i <= amountOfPatrols; i++) {
            const ddx = i * dx
            const ddy = i * dy

            MonsterMultiplePatrols.storeNewLoc(x1 - ddx, y1 - ddy)
        }

        return new MonsterMultiplePatrols(mt, 'string', forceId)
    }
}
