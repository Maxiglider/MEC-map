import { ChangeTerrainType } from 'core/07_TRIGGERS/Modify_terrain_Functions/Modify_terrain_functions'
import { Timer } from 'w3ts'
import { getUdgTerrainTypes, globals, udg_monsters } from '../../../../globals'
import { ForceAngleBetween0And360 } from '../../01_libraries/Basic_functions'
import { Natives } from '../../wc3_natives_unsecured/Natives'
import { RectangleRegion } from '../Region/RectangleRegion'
import { registerMonsterInChunks, type ContactAreaBuilder } from './ContactChunks'
import { hitboxCenterAt } from './HitboxOffset'
import { computeKillRectCorners } from './KillRectGeometry'
import { Monster } from './Monster'
import { NewImmobileMonster } from './Monster_functions'
import { MonsterType } from './MonsterType'
import { getMonsterWidgetFacing } from './MonsterWidget'
import { turned, turnFacing, turnPointAround } from './TurnAround'

export class MonsterNoMove extends Monster {
    x: number
    y: number
    private angle: number
    private killRegion?: RectangleRegion

    private oldCreateTerrainId: number | null = null

    constructor(mt: MonsterType, x: number, y: number, angle: number, forceId: number | null = null) {
        super(mt, forceId)

        this.x = x
        this.y = y
        this.angle = angle === -1 ? angle : ForceAngleBetween0And360(angle)
    }

    static count = () => {
        let n = 0

        for (const [_, monster] of pairs(udg_monsters)) {
            if (monster instanceof MonsterNoMove) {
                n++
            }
        }

        return n
    }

    createUnit() {
        super.createUnit(() =>
            this.mt ? NewImmobileMonster(this.mt, this.x, this.y, this.angle, !this.hasAttackGroundPos()) : undefined
        )

        this.wander()
        this.startCreateTerrain()
        this.applyKillRegion()
    }

    canBeDestructable(): boolean {
        return !this.circleMobParent
    }

    protected getDestructablePlace() {
        return this.canBeDestructable() ? { x: this.x, y: this.y, angle: this.angle } : undefined
    }

    private moveTimer: Timer | null = null
    private wanderTimer: Timer | null = null
    private wanderEffect: effect | null = null
    private initialWander = true

    removeUnit = () => {
        super.removeUnit()

        if (this.moveTimer) {
            this.moveTimer.destroy()
            this.moveTimer = null
        }

        if (this.wanderTimer) {
            this.wanderTimer.destroy()
            this.wanderTimer = null
        }

        if (this.wanderEffect) {
            DestroyEffect(this.wanderEffect)
            this.wanderEffect = null
        }

        this.stopCreateTerrain()
        this.destroyKillRegion()
    }

    /** The region a wanderable monster roams in, which is also everywhere it can be touched */
    private getWanderRegion = () => {
        if (!this.level || !this.mt?.isWanderable()) {
            return undefined
        }

        return this.level.regions.getRegionAtWithFlag(this.x, this.y, 'wanderable')
    }

    /** A wandering one walks by orders */
    movesByOrders() {
        return !!this.getWanderRegion()
    }

    getContactAreaLabel(): string {
        if (this.circleMobParent) {
            return super.getContactAreaLabel()
        }

        return this.getWanderRegion() ? 'wanderingMob' : 'immobileMob'
    }

    protected describeOwnContactArea(area: ContactAreaBuilder) {
        const wanderRegion = this.getWanderRegion()

        if (wanderRegion) {
            area.addRect(wanderRegion.getMinX(), wanderRegion.getMinY(), wanderRegion.getMaxX(), wanderRegion.getMaxY())
        } else {
            area.addPoint(this.x, this.y)
        }

        if (this.killRegion) {
            area.addRect(
                this.killRegion.getMinX(),
                this.killRegion.getMinY(),
                this.killRegion.getMaxX(),
                this.killRegion.getMaxY()
            )
        }
    }

    wander = () => {
        const targetUnit = this.u

        if (!this.level || !targetUnit || !this.mt) {
            return
        }

        if (!this.mt.isWanderable()) {
            return
        }

        const region = this.getWanderRegion()

        if (!region) {
            return
        }

        const createTimer = () => {
            this.moveTimer = new Timer().start(
                Math.random() * globals.wanderExtraTime + (this.initialWander ? 0 : globals.wanderMinTime),
                false,
                () => {
                    if (this.initialWander) {
                        this.initialWander = false
                    }

                    if (this.wanderEffect) DestroyEffect(this.wanderEffect)
                    this.wanderEffect = Natives.UAddSpecialEffectTargetUnitBJ(
                        'overhead',
                        targetUnit,
                        globals.wanderEffectStr
                    )

                    this.wanderTimer = new Timer().start(Math.random() * 1.5 + 0.5, false, () => {
                        let targetPoint = region.getRandomPoint()

                        for (let i = 0; i < 20; i++) {
                            if (
                                distanceBetweenPoints(
                                    GetUnitX(targetUnit),
                                    GetUnitY(targetUnit),
                                    targetPoint.x,
                                    targetPoint.y
                                ) < 1200
                            ) {
                                break
                            }

                            if (!!targetPoint) targetPoint.__destroy()
                            targetPoint = region.getRandomPoint()
                        }

                        IssuePointOrder(targetUnit, 'move', targetPoint.x, targetPoint.y)

                        this.wanderEffect && DestroyEffect(this.wanderEffect)
                        this.wanderEffect = null

                        this.wanderTimer?.destroy()
                        this.wanderTimer = null

                        targetPoint.__destroy()
                    })

                    this.moveTimer?.destroy()
                    this.moveTimer = null

                    createTimer()
                }
            )
        }

        createTimer()
    }

    startCreateTerrain = () => {
        this.stopCreateTerrain()

        const ctl = this.mt?.getCreateTerrainLabel()

        if (ctl) {
            this.removeUnit()

            const ct = getUdgTerrainTypes().getByLabel(ctl)

            if (ct) {
                this.oldCreateTerrainId = GetTerrainType(this.x, this.y)
                ChangeTerrainType(this.x, this.y, ct.getTerrainTypeId())
            }
        }
    }

    stopCreateTerrain = () => {
        if (this.oldCreateTerrainId) {
            ChangeTerrainType(this.x, this.y, this.oldCreateTerrainId)
            this.oldCreateTerrainId = null
        }
    }

    /**
     * The kill rect of the monster type, centred on the monster (moved by the hitbox offset of its type) and turned
     * with it: its height along the angle of the monster, its width across. MEC's contact check kills a hero whose
     * collision circle touches it, on the way from one check to the next - a hero sliding as an effect included, which
     * has no unit to enter a rect.
     */
    applyKillRegion() {
        this.destroyKillRegion()

        const dimensions = this.mt?.getKillRectDimensions()
        if (!dimensions) {
            return
        }

        const center = hitboxCenterAt(
            this.x,
            this.y,
            this.mt?.getHitboxOffsetX() ?? 0,
            this.mt?.getHitboxOffsetY() ?? 0
        )
        const corners = computeKillRectCorners(
            center.x,
            center.y,
            this.getKillRectAngle(),
            dimensions.width,
            dimensions.height
        )

        // P1 is a corner, P2 the next one along the angle, P3 the next one across it
        this.killRegion = new RectangleRegion(
            corners.x[0],
            corners.y[0],
            corners.x[1],
            corners.y[1],
            corners.x[3],
            corners.y[3]
        )
        this.killRegion.setDefaultDebugLineColor('green')
        this.killRegion.setDefaultDebugLineWidth(1)
        // shown with the collision circles of -debugCollisions, and refreshed with them from now on
        this.refreshKillRectLandmark()

        // the unit joined the contact chunks before its kill rect existed
        registerMonsterInChunks(this)
    }

    private destroyKillRegion() {
        this.killRegion?.destroy()
        this.killRegion = undefined
    }

    /**
     * Its kill rect laid where it stands, once: none while a circle carries it, which moves its unit - it then carries
     * its kill rect as any monster that moves (ContactChunks), along with its unit
     */
    getKillRegion() {
        return this.circleMobParent ? undefined : this.killRegion
    }

    /** The angle its kill rect is turned by: a monster made with a random angle has the one its unit was given */
    getKillRectAngle = () => {
        if (this.angle !== -1) {
            return this.angle
        }
        const widget = this.getWidget()
        return widget ? getMonsterWidgetFacing(widget) : 0
    }

    protected hasMovePoints() {
        return true
    }

    fixRandomFacing(facing: number) {
        if (this.angle !== -1) {
            return false
        }
        this.angle = turnFacing(facing, 0)
        return true
    }

    makeFacingRandom() {
        this.angle = -1
    }

    protected turnPointsAround(cx: number, cy: number, angle: number, mirror: boolean) {
        this.stopCreateTerrain()
        turnPointAround(this.x, this.y, cx, cy, angle, mirror)
        this.x = turned.x
        this.y = turned.y
        this.angle = turnFacing(this.angle, angle, mirror)
        return true
    }

    forEachPossiblePosition(cb: (this: void, x: number, y: number) => void) {
        cb(this.x, this.y)
    }

    protected movePointsBy(dx: number, dy: number) {
        // its terrain made under it goes back to what it was before it leaves
        this.stopCreateTerrain()
        this.x += dx
        this.y += dy
        return true
    }

    toJson() {
        const output = super.toJson()
        if (output) {
            output['x'] = R2I(this.x)
            output['y'] = R2I(this.y)
            output['angle'] = R2I(this.angle)
        }
        return output
    }
}

const distanceBetweenPoints = (x1: number, y1: number, x2: number, y2: number) => {
    return Math.sqrt(Math.pow(x2 - x1, 2) + Math.pow(y2 - y1, 2))
}
