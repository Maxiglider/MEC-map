import { GetLocDist } from 'core/01_libraries/Basic_functions'
import { Constants } from 'core/01_libraries/Constants'
import { Text } from 'core/01_libraries/Text'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { createMonsterSmartPatrol } from '../../04_STRUCTURES/Monster/MonsterSimplePatrol'
import { MonsterType } from '../../04_STRUCTURES/Monster/MonsterType'
import { IsTerrainTypeOfKind } from '../../04_STRUCTURES/TerrainType/Terrain_type_functions'
import { MakeOneByOneOrTwoClicks } from '../Make/MakeOneByOneOrTwoClicks'
import { ghostModelOfMonsterType } from '../Make_move_monsters/MonsterGhost'
import { MakeMonsterAction } from '../MakeLastActions/MakeMonsterAction'
import { MonsterCreationGhost } from './MonsterCreationGhost'

/**
 * What the "auto" mode bounds a patrol with: a terrain that kills, or one that teleports, the hero getting through
 * neither
 */
const isPatrolBorder = (x: number, y: number) => {
    const terrainTypeId = GetTerrainType(x, y)
    return IsTerrainTypeOfKind(terrainTypeId, 'death') || IsTerrainTypeOfKind(terrainTypeId, 'teleport')
}

export class MakeMonsterSimplePatrol extends MakeOneByOneOrTwoClicks {
    private static MIN_DIST = 5
    private static MAX_DIST = 2000
    private static ECART_DIST = 32
    private static ECART_ANGLE = 9
    private static DIST_ON_TERRAIN_MAX = 300
    private static DIST_ON_TERRAIN_DEFAULT = 50
    private static distOnTerrain: number = 50

    static getDistOnTerrain = () => MakeMonsterSimplePatrol.distOnTerrain

    /** How far the mouse goes before the ghost of the "auto" mode is worked out again */
    private static AUTO_GHOST_STEP = 16

    private mt: MonsterType
    private forcedAngle: number | undefined = undefined

    constructor(maker: unit, mode: string, mt: MonsterType, angle?: number) {
        super(maker, 'monsterCreateSimplePatrol', mode, ['normal', 'string', 'auto'])

        if (!mt) {
            throw this.constructor.name + ' : monster type required'
        }

        this.mt = mt
        this.forcedAngle = angle
        this.ghost = new MonsterCreationGhost(
            this.escaper,
            ghostModelOfMonsterType(mt),
            mode === 'auto' ? (x, y) => this.placeAutoGhost(x, y) : undefined,
            undefined,
            mode === 'auto'
                ? (x, y) => {
                      const patrol = this.getAutoPatrol(x, y)
                      return patrol && [patrol.x1, patrol.y1, patrol.x2, patrol.y2]
                  }
                : // from the start a click set to the mouse, where the next click would make it go
                  (x, y) => (this.isLastLocSavedUsed() ? [this.lastX, this.lastY, x, y] : undefined)
        )
    }

    getMonsterType = (): MonsterType => {
        return this.mt
    }

    //for "auto" mode
    static changeDistOnTerrain(newDist: number) {
        if (newDist < 0 || newDist > MakeMonsterSimplePatrol.DIST_ON_TERRAIN_MAX) {
            return false
        }

        MakeMonsterSimplePatrol.distOnTerrain = newDist
        return true
    }

    //for "auto" mode
    static changeDistOnTerrainDefault() {
        MakeMonsterSimplePatrol.distOnTerrain = MakeMonsterSimplePatrol.DIST_ON_TERRAIN_DEFAULT
    }

    /** The ghost of the monster about to be made: under the mouse, at its start once a click set it */
    private ghost: MonsterCreationGhost

    /** The last place the patrol of the "auto" mode was worked out for, by steps of AUTO_GHOST_STEP, and what it gave */
    private autoGhostCellX: number | undefined = undefined
    private autoGhostCellY: number | undefined = undefined
    private autoGhostPatrol: { x1: number; y1: number; x2: number; y2: number } | undefined = undefined

    /**
     * The patrol the "auto" mode would make for a click there: worked out again only once the mouse went to another
     * step of AUTO_GHOST_STEP - looking for the death terrains around asks the terrain thousands of times
     */
    private getAutoPatrol = (x: number, y: number) => {
        const cellX = Math.floor(x / MakeMonsterSimplePatrol.AUTO_GHOST_STEP)
        const cellY = Math.floor(y / MakeMonsterSimplePatrol.AUTO_GHOST_STEP)

        if (cellX !== this.autoGhostCellX || cellY !== this.autoGhostCellY) {
            this.autoGhostCellX = cellX
            this.autoGhostCellY = cellY
            const patrol = this.findAutoPatrol(x, y)
            this.autoGhostPatrol = typeof patrol === 'string' ? undefined : patrol
        }

        return this.autoGhostPatrol
    }

    /** Where the "auto" mode would make the monster start for a click there, facing as NewPatrolMonster turns it */
    private placeAutoGhost = (x: number, y: number) => {
        const patrol = this.getAutoPatrol(x, y)

        return (
            patrol && {
                x: patrol.x1,
                y: patrol.y1,
                facing: bj_RADTODEG * Atan2(patrol.y1 - patrol.y2, patrol.x1 - patrol.x2),
            }
        )
    }

    protected onLocSaved(x: number, y: number) {
        this.ghost.freezeAt(x, y)
        this.ghost.refreshPatrolPreview()
    }

    protected onLocUnsaved() {
        this.ghost.follow()
        this.ghost.refreshPatrolPreview()
    }

    protected onDestroy() {
        this.ghost.destroy()
    }

    /**
     * The "auto" mode: the two ends of the patrol of a monster for a click at x, y - each a little into the slide from
     * the death or teleport terrains found on both sides of it - or why there is none
     */
    private findAutoPatrol = (
        orderX: number,
        orderY: number
    ): { x1: number; y1: number; x2: number; y2: number } | string => {
        let x1: number = 0
        let y1: number = 0
        let x2: number = 0
        let y2: number = 0
        let dist: number = 0
        let angle: number = 0
        let found: boolean

        if (isPatrolBorder(orderX, orderY)) {
            return 'You clicked on a death or teleport terrain !'
        }

        //find approximatively first location
        found = false
        dist = MakeMonsterSimplePatrol.MIN_DIST
        while (true) {
            if (found || dist > MakeMonsterSimplePatrol.MAX_DIST) break

            if (this.forcedAngle) {
                angle = this.forcedAngle
                x1 = orderX + dist * CosBJ(angle)
                y1 = orderY + dist * SinBJ(angle)
                found = isPatrolBorder(x1, y1)
                if (found) break
            } else {
                angle = 0
                x1 = orderX + dist * CosBJ(angle)
                y1 = orderY + dist * SinBJ(angle)
                found = isPatrolBorder(x1, y1)
                if (found) break

                angle = 90
                x1 = orderX + dist * CosBJ(angle)
                y1 = orderY + dist * SinBJ(angle)
                found = isPatrolBorder(x1, y1)
                if (found) break

                angle = 180
                x1 = orderX + dist * CosBJ(angle)
                y1 = orderY + dist * SinBJ(angle)
                found = isPatrolBorder(x1, y1)
                if (found) break

                angle = 270
                x1 = orderX + dist * CosBJ(angle)
                y1 = orderY + dist * SinBJ(angle)
                found = isPatrolBorder(x1, y1)
                if (found) break

                angle = 1
                while (true) {
                    if (found || angle >= 360) break
                    x1 = orderX + dist * CosBJ(angle)
                    y1 = orderY + dist * SinBJ(angle)
                    found = isPatrolBorder(x1, y1)
                    angle = angle + MakeMonsterSimplePatrol.ECART_ANGLE
                }
                angle = angle - MakeMonsterSimplePatrol.ECART_ANGLE
            }

            dist = dist + MakeMonsterSimplePatrol.ECART_DIST
        }

        //first location not found
        if (!found) {
            return 'Death or teleport terrain too far !'
        }

        //precise position of first location
        while (true) {
            if (!isPatrolBorder(x1, y1)) break
            dist = dist - 1
            x1 = orderX + dist * CosBJ(angle)
            y1 = orderY + dist * SinBJ(angle)
        }
        dist = dist + MakeMonsterSimplePatrol.distOnTerrain + 1
        x1 = orderX + dist * CosBJ(angle)
        y1 = orderY + dist * SinBJ(angle)

        //prepare angle for the second location
        if (angle >= 180) {
            angle = angle - 180
        } else {
            angle = angle + 180
        }

        //find approximatively second location
        found = false
        dist = MakeMonsterSimplePatrol.MIN_DIST
        while (true) {
            if (found || dist > MakeMonsterSimplePatrol.MAX_DIST) break
            x2 = orderX + dist * CosBJ(angle)
            y2 = orderY + dist * SinBJ(angle)
            found = isPatrolBorder(x2, y2)
            dist = dist + MakeMonsterSimplePatrol.ECART_DIST
        }

        //second location not found
        if (!found) {
            return 'Death or teleport terrain too far for the second location !'
        }

        //precise position of second location
        while (true) {
            if (!isPatrolBorder(x2, y2)) break
            dist = dist - 1
            x2 = orderX + dist * CosBJ(angle)
            y2 = orderY + dist * SinBJ(angle)
        }
        dist = dist + MakeMonsterSimplePatrol.distOnTerrain + 1
        x2 = orderX + dist * CosBJ(angle)
        y2 = orderY + dist * SinBJ(angle)

        return { x1, y1, x2, y2 }
    }

    doActions = () => {
        if (super.doBaseActions()) {
            let monster: Monster | null = null

            //normal or string modes
            if (['normal', 'string'].includes(this.getMode())) {
                if (this.isLastLocSavedUsed()) {
                    if (GetLocDist(this.lastX, this.lastY, this.orderX, this.orderY) <= Constants.PATROL_DISTANCE_MIN) {
                        Text.erP(this.makerOwner, 'Too close to the start location !')
                        return
                    } else {
                        monster = createMonsterSmartPatrol(
                            this.getMonsterType(),
                            this.lastX,
                            this.lastY,
                            this.orderX,
                            this.orderY
                        )

                        if (this.getMode() == 'normal') {
                            this.unsaveLocDefinitely()
                        } else {
                            //string
                            this.saveLoc(this.orderX, this.orderY)
                        }
                    }
                } else {
                    this.saveLoc(this.orderX, this.orderY)
                }
            }

            //auto mode
            if (this.getMode() == 'auto') {
                const patrol = this.findAutoPatrol(this.orderX, this.orderY)

                if (typeof patrol === 'string') {
                    Text.erP(this.makerOwner, patrol)
                    return
                }

                //the two locations were found, creating monster
                monster = createMonsterSmartPatrol(
                    this.getMonsterType(),
                    patrol.x1 + GetRandomInt(-4, 4),
                    patrol.y1 + GetRandomInt(-4, 4),
                    patrol.x2 + GetRandomInt(-4, 4),
                    patrol.y2 + GetRandomInt(-4, 4)
                )
            }

            if (monster) {
                this.escaper.getMakingLevel().monsters.new(monster, true)
                this.escaper.newAction(new MakeMonsterAction(this.escaper.getMakingLevel(), monster))
            }
        }
    }
}
