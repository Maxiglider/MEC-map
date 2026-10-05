import { Timer } from 'w3ts'
import { GetLocZ } from '../../../Utils/LocationUtils'
import { createTimer } from '../../../Utils/mapUtils'
import { Constants } from '../../01_libraries/Constants'
import { DrawLine, setLineAlpha } from '../../01_libraries/Draw_lines'
import { Text } from '../../01_libraries/Text'
import { requestContactChunksRebuild } from '../../04_STRUCTURES/Monster/ContactChunks'
import { computeKillRectCorners } from '../../04_STRUCTURES/Monster/KillRectGeometry'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { MONSTER_NEAR_DIFF_MAX } from '../../04_STRUCTURES/Monster/MonsterArray'
import { MonsterNoMove } from '../../04_STRUCTURES/Monster/MonsterNoMove'
import type { RectangleRegion } from '../../04_STRUCTURES/Region/RectangleRegion'
import { collisionLandmarkZOffset } from '../../07_TRIGGERS/CollisionLandmarks/CollisionLandmarkEffect'
import { getAsyncMousePosition } from '../../Async_slide/AsyncMouse'
import { screen2World } from '../../Async_slide/Screen2World'
import { Make } from '../Make/Make'

/** How often the circle is put back under the cursor */
const FOLLOW_PERIOD = 0.01
/** The circle shown for a monster type without immolation, whose offset still moves its kill rect */
const MIN_CIRCLE_RADIUS = 16
const RECT_LINE_COLOR = 'yellow'
/** As the lines -debugCollisions draws the kill rect of a monster that moves with */
const MOVING_KILL_RECT_LINE_WIDTH = 1

/**
 * -setMonsterHitboxOffset clicks: a first click picks a monster of the making level, a second one is where the centre
 * of its collision circle goes. The offset from its unit is given to its monster type; then the next monster.
 * -cancel between the two clicks lets the monster go.
 *
 * Between the two clicks, a collision circle of the size of the monster's follows the cursor of the maker - or, for
 * an immobile monster with a kill rect, that rect drawn in yellow. It is made on every machine, a handle made on some
 * machines only desyncing the game, and seen on the maker's only; and it is moved on the maker's machine alone, from
 * where its cursor is there and then: what is only drawn changes nothing of the game, so the cursor need not travel
 * through the network to everybody first.
 */
export class MakeMonsterHitboxOffset extends Make {
    private monster: Monster | null = null
    private circle: effect | null = null
    private circleZOffset = 0
    private followTimer: Timer | null = null
    /** For a monster with a kill rect, the rect shown instead of the circle */
    private rectLines: lightning[] = []
    private rectAngle = 0
    private rectWidth = 0
    private rectLength = 0
    /** The real kill rect of the monster, hidden from the maker while the rect follows its cursor */
    private hiddenKillRegion: RectangleRegion | null = null

    constructor(maker: unit) {
        super(maker, 'monsterHitboxOffset')
    }

    doActions = () => {
        if (super.doBaseActions()) {
            if (!this.monster) {
                this.select()
                return
            }

            const monster = this.monster
            const monsterType = monster.getMonsterType()
            this.release()

            // its unit may be gone since the first click: its level ended, or it was deleted
            const widget = monster.getWidget()
            if (!widget || !monsterType) {
                Text.erP(this.makerOwner, 'that monster is no longer on the map: click another one')
                return
            }

            // the very point clicked, not rounded to the grid of -roundToGrid: an offset is a matter of a few units
            const x = GetOrderTarget() ? this.orderX : GetOrderPointX()
            const y = GetOrderTarget() ? this.orderY : GetOrderPointY()
            const offsetX = R2I(x - GetWidgetX(widget))
            const offsetY = R2I(y - GetWidgetY(widget))

            monsterType.setHitboxOffset(offsetX, offsetY)
            // the spawned monsters already on the map were put in the contact chunks with the previous offset
            requestContactChunksRebuild()
            Text.mkP(
                this.makerOwner,
                `hitbox offset of "${monsterType.label}" set to ${offsetX} ${offsetY}: click the next monster`
            )
        }
    }

    private select = () => {
        const monster = this.escaper.getMakingLevel().monsters.getMonsterNear(this.orderX, this.orderY)
        const monsterType = monster?.getMonsterType()

        if (!monster || !monster.hasWidget() || !monsterType) {
            Text.erP(this.makerOwner, 'no monster found near click location (max range: ' + MONSTER_NEAR_DIFF_MAX + ')')
            return
        }

        this.monster = monster

        const dimensions = monsterType.getKillRectDimensions()
        const killRegion = monster.getKillRegion()
        if (monster instanceof MonsterNoMove && killRegion && dimensions) {
            // drawn as its own, which the maker no longer sees meanwhile: one rect to place, not two
            this.createRect(
                monster.getKillRectAngle(),
                dimensions.width,
                dimensions.height,
                killRegion.getDefaultDebugLineWidth()
            )
            this.hiddenKillRegion = killRegion
            killRegion.setDebugHiddenForPlayer(this.makerOwner, true)
            Text.mkP(this.makerOwner, 'click where the centre of its kill rect goes, -cancel to let it go')
        } else if (dimensions && monster.u) {
            // the kill rect a monster that moves carries, turned as it faces now; its own lines are hidden with its
            // circle just below
            this.createRect(GetUnitFacing(monster.u), dimensions.width, dimensions.height, MOVING_KILL_RECT_LINE_WIDTH)
            Text.mkP(this.makerOwner, 'click where the centre of its kill rect goes, -cancel to let it go')
        } else {
            this.createCircle(monsterType.getImmolationRadius())
            Text.mkP(this.makerOwner, 'click where the centre of its collision circle goes, -cancel to let it go')
        }

        // its own circle of -debugCollisions, which the offset moves as well, no longer seen by the maker meanwhile
        monster.setCollisionLandmarkHiddenForPlayer(this.makerOwner, true)

        // started on every machine alike, a timer being a handle too; it only moves anything on the maker's
        this.followTimer = createTimer(FOLLOW_PERIOD, true, () => this.followCursor())
    }

    /**
     * Its kill rect drawn in yellow, turned as the monster's and as thick as its own: four lines made on every machine,
     * lightnings being handles too, and seen by the maker alone
     */
    private createRect = (angle: number, width: number, length: number, lineWidth: number) => {
        this.rectAngle = angle
        this.rectWidth = width
        this.rectLength = length

        const corners = computeKillRectCorners(this.orderX, this.orderY, angle, width, length)
        const isMaker = GetLocalPlayer() === this.makerOwner

        for (let i = 0; i < 4; i++) {
            const next = (i + 1) % 4
            const line = DrawLine(
                corners.x[i],
                corners.y[i],
                corners.x[next],
                corners.y[next],
                RECT_LINE_COLOR,
                lineWidth
            )
            if (line) {
                !isMaker && setLineAlpha(line, 0)
                this.rectLines.push(line)
            }
        }
    }

    private placeRect = (x: number, y: number) => {
        const corners = computeKillRectCorners(x, y, this.rectAngle, this.rectWidth, this.rectLength)

        for (let i = 0; i < this.rectLines.length; i++) {
            const next = (i + 1) % 4
            MoveLightning(this.rectLines[i], false, corners.x[i], corners.y[i], corners.x[next], corners.y[next])
        }
    }

    private createCircle = (immolationRadius: number) => {
        const radius = immolationRadius > 0 ? immolationRadius : MIN_CIRCLE_RADIUS
        const isMaker = GetLocalPlayer() === this.makerOwner

        this.circle =
            AddSpecialEffect(isMaker ? Constants.COLLISION_LANDMARK_MODEL : '', this.orderX, this.orderY) ?? null
        if (!this.circle) {
            return
        }
        BlzSetSpecialEffectScale(this.circle, radius / Constants.COLLISION_LANDMARK_MODEL_BASE_RADIUS)
        this.circleZOffset = collisionLandmarkZOffset(radius)
        this.placeCircle(this.orderX, this.orderY)
    }

    private placeCircle = (x: number, y: number) => {
        this.circle && BlzSetSpecialEffectPosition(this.circle, x, y, GetLocZ(x, y) - this.circleZOffset)
    }

    /** Local: the cursor of this machine, read on the maker's only */
    private followCursor = () => {
        if (GetLocalPlayer() !== this.makerOwner) {
            return
        }

        const mouse = getAsyncMousePosition()
        const point = screen2World(mouse.x, mouse.y)

        // the cursor is not over the terrain, or a cliff hides where it points
        if (point) {
            this.placeCircle(point.x, point.y)
            this.placeRect(point.x, point.y)
        }
    }

    /** The circle or the rect, and the monster, let go of */
    private release = () => {
        this.followTimer?.destroy()
        this.followTimer = null
        if (this.circle) {
            // hidden first: an effect does not visually disappear the instant it is destroyed
            BlzSetSpecialEffectScale(this.circle, 0)
            DestroyEffect(this.circle)
            this.circle = null
        }
        for (const line of this.rectLines) {
            DestroyLightning(line)
        }
        this.rectLines = []
        this.hiddenKillRegion?.setDebugHiddenForPlayer(this.makerOwner, false)
        this.hiddenKillRegion = null
        this.monster?.setCollisionLandmarkHiddenForPlayer(this.makerOwner, false)
        this.monster = null
    }

    cancelLastAction = () => {
        if (!this.monster) {
            return false
        }
        this.release()
        Text.mkP(this.makerOwner, 'monster unselected')
        return true
    }

    destroy() {
        super.destroy()
        this.release()
    }
}
