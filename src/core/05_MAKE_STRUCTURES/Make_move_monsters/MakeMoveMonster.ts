import { MemoryHandler } from 'Utils/MemoryHandler'
import { getUdgLevels } from '../../../../globals'
import { createEvent } from '../../../Utils/mapUtils'
import { DrawLine, setLineAlpha } from '../../01_libraries/Draw_lines'
import { Text } from '../../01_libraries/Text'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { MONSTER_NEAR_DIFF_MAX } from '../../04_STRUCTURES/Monster/MonsterArray'
import { turned, turnFacing, turnPointAround } from '../../04_STRUCTURES/Monster/TurnAround'
import { isCtrlHeld, isShiftHeld } from '../../Keyboard_shortcuts/ModifierKeys'
import { Natives } from '../../wc3_natives_unsecured/Natives'
import { Make } from '../Make/Make'
import { MakeMonsterAction } from '../MakeLastActions/MakeMonsterAction'
import { MakeMoveMonsterAction } from '../MakeLastActions/MakeMoveMonsterAction'

/** How much of the ghost the maker sees through: 60% */
const GHOST_ALPHA = 102
const ABILITY_LOCUST = FourCC('Aloc')
const ABILITY_FORME_CORBEAU = FourCC('Amrf')
/** The copy of its patrol under the mouse: as the red lines of -debugRegions, in yellow */
const PATROL_LINE_COLOR = 'yellow'
const PATROL_LINE_WIDTH = 2
/** The angles the monster held is turned by stay multiples of it, in degrees */
const TURN_STEP = 5
/** Closer to the ghost, the cursor gives no clear way for it to face */
const AIM_MIN_DISTANCE = 32

/**
 * -moveMonster: a first click picks a monster of the making level, which freezes where it stands; a second one is
 * where it goes. Every place it stands or goes to is shifted by as much as from where it froze to that click - an
 * immobile monster is put right there. Then the next monster. -cancel between the two clicks lets the monster go on.
 *
 * Between the two clicks, with shift held, the ghost stops following the mouse and faces the cursor instead: the
 * monster turns around where it froze, its patrol with it, by steps of TURN_STEP; a click then places it where the
 * ghost stands. End makes it a half-turn as in a mirror, its patrol mirrored (see MoveMonsterInputs). With ctrl held,
 * the second click pastes a copy of the monster there instead, turned as it is shown, and the monster stays held to
 * paste more.
 *
 * A click of the mouse wheel on a monster picks it without -moveMonster (`oneShot`): once it has gone, or has been let
 * go, the making stops by itself. The middle button places it as the right one does.
 *
 * Between the two clicks, a ghost of the monster follows the mouse of the maker: a unit of the same type and skin,
 * facing the same way, seen only by the maker. It is a unit, and units are the same on every machine: it is made
 * and moved on all of them, moved by the mouse of the maker as the game carries it to everybody - only its
 * transparency is told apart, which nothing of the game reads.
 *
 * A monster that patrols has a copy of its patrol following the mouse with its ghost, in yellow: where its legs will
 * be once moved. Lines made and moved on every machine as the ghost is, and seen by the maker only.
 */
export class MakeMoveMonster extends Make {
    private monster: Monster | null = null
    /** Started by a click of the mouse wheel: the making stops once a monster has gone or has been let go */
    private oneShot: boolean
    /** Where its model was seen when it froze: what the clicks move, a hitbox offset putting it off its unit */
    private frozenX = 0
    private frozenY = 0
    /** That hitbox offset, by which the ghost unit stands off the cursor so that its model is under it */
    private offsetX = 0
    private offsetY = 0
    /** How far shift and the mouse have turned it, in degrees, and the way it faced when it froze */
    private angle = 0
    /** Whether End has mirrored it: mirrored first, then turned by angle */
    private mirrored = false
    /**
     * Whether the way it faces was chosen, with shift or End: a monster facing a way drawn at random then keeps the one
     * shown by its ghost
     */
    private facingChosen = false
    private frozenFacing = 0
    /** Where the ghost stands: where the mouse was last seen over the terrain while shift was not held */
    private mouseX = 0
    private mouseY = 0
    private ghost: unit | null = null
    private tMouseMove: trigger | null = null
    /** The legs of its patrol as they are, and the yellow copy drawn of each, shifted with the mouse */
    private patrolSegments: number[][] = []
    private patrolLines: lightning[] = []

    constructor(maker: unit, oneShot = false) {
        super(maker, 'monsterMove')
        this.oneShot = oneShot
    }

    /** A right click */
    doActions = () => {
        if (super.doBaseActions()) {
            this.clickAt(this.orderX, this.orderY, false)
        }
    }

    /**
     * A click of the mouse wheel, where the machine of the maker saw the cursor. A monster held goes where its ghost
     * stands instead: under the cursor too, as the network carried it.
     */
    middleClickAt = (x: number, y: number) => {
        this.monster ? this.clickAt(this.mouseX, this.mouseY, true) : this.clickAt(x, y, true)
    }

    private clickAt = (x: number, y: number, roundToGrid: boolean) => {
        // shift held, the ghost stays where it is while the cursor turns it: that is where the monster goes
        if (this.monster && isShiftHeld(this.makerOwner)) {
            x = this.mouseX
            y = this.mouseY
            roundToGrid = true
        }

        const grid = this.escaper.roundToGrid
        this.orderX = roundToGrid && grid ? Math.round(x / grid) * grid : x
        this.orderY = roundToGrid && grid ? Math.round(y / grid) * grid : y

        if (!this.monster) {
            this.select()
            return
        }

        isCtrlHeld(this.makerOwner) ? this.paste() : this.place()
    }

    private place = () => {
        const monster = this.monster
        if (!monster) {
            return
        }

        const level = this.escaper.getMakingLevel()
        const dx = this.orderX - this.frozenX
        const dy = this.orderY - this.frozenY
        const angle = this.angle
        const mirrored = this.mirrored
        const facingChosen = this.facingChosen
        const frozenFacing = this.frozenFacing
        const cx = this.frozenX
        const cy = this.frozenY

        this.release()

        if (monster.isDeleted() || !monster.getWidget()) {
            Text.erP(this.makerOwner, 'that monster is no longer on the map')
            this.stopIfOneShot()
            return
        }

        monster.unfreeze()
        // the way its ghost faced, which the turn below starts from
        const fixedFacing = facingChosen && monster.fixRandomFacing(frozenFacing) ? frozenFacing : null
        monster.moveBy(dx, dy, angle, cx, cy, mirrored)
        this.escaper.newAction(new MakeMoveMonsterAction(level, monster, dx, dy, angle, cx, cy, mirrored, fixedFacing))

        const turnedBy = (mirrored ? ', mirrored' : '') + (angle !== 0 ? ` and turned by ${R2I(angle)}°` : '')
        if (this.oneShot) {
            Text.mkP(this.makerOwner, `monster moved by ${R2I(dx)} ${R2I(dy)}${turnedBy}`)
            this.escaper.destroyMake()
        } else {
            Text.mkP(this.makerOwner, `monster moved by ${R2I(dx)} ${R2I(dy)}${turnedBy}: click the next monster`)
        }
    }

    /** A copy of the monster held where the ghost stands, turned as it is shown; the monster stays held */
    private paste = () => {
        const monster = this.monster
        if (!monster) {
            return
        }

        if (monster.isDeleted()) {
            this.release()
            Text.erP(this.makerOwner, 'that monster is no longer on the map')
            this.stopIfOneShot()
            return
        }

        const level = this.escaper.getMakingLevel()
        const json = monster.toJson()
        const copy = json ? getUdgLevels().newFromJsonMonster(json, level, false, true) : null
        // given back by MemoryHandler itself: typed `any`, json.__destroy() is compiled without its self
        json && MemoryHandler.destroyObject(json)

        if (!copy) {
            Text.erP(this.makerOwner, 'this monster could not be copied')
            return
        }

        this.facingChosen && copy.fixRandomFacing(this.frozenFacing)
        copy.moveBy(
            this.orderX - this.frozenX,
            this.orderY - this.frozenY,
            this.angle,
            this.frozenX,
            this.frozenY,
            this.mirrored
        )
        level.isActivated() && copy.createUnit()
        this.escaper.newAction(new MakeMonsterAction(level, copy))
        Text.mkP(this.makerOwner, 'monster copied: click again to paste another, without ctrl to move it')
    }

    private select = () => {
        const monster = this.escaper.getMakingLevel().monsters.getMonsterNear(this.orderX, this.orderY)

        if (!monster || !monster.u) {
            Text.erP(this.makerOwner, 'no monster found near click location (max range: ' + MONSTER_NEAR_DIFF_MAX + ')')
            this.stopIfOneShot()
            return
        }

        if (!monster.isMovable()) {
            Text.erP(this.makerOwner, 'this monster turns around another one: move that one instead')
            this.stopIfOneShot()
            return
        }

        this.escaper.destroyCancelledActions()
        this.monster = monster
        const monsterType = monster.getMonsterType()
        this.offsetX = monsterType?.getHitboxOffsetX() ?? 0
        this.offsetY = monsterType?.getHitboxOffsetY() ?? 0
        this.frozenX = GetUnitX(monster.u) + this.offsetX
        this.frozenY = GetUnitY(monster.u) + this.offsetY
        this.frozenFacing = GetUnitFacing(monster.u)
        this.angle = 0
        this.mirrored = false
        this.facingChosen = false
        this.mouseX = this.orderX
        this.mouseY = this.orderY
        monster.freeze()
        this.createGhost(monster.u)
        Text.mkP(
            this.makerOwner,
            'click where the monster goes (with ctrl: a copy), hold shift and move the mouse to turn it, End for a mirror half-turn, -cancel to let it go'
        )
    }

    /** Shift held, the cursor at x, y: the monster held turns to face it, by whole steps */
    private aimAt = (x: number, y: number) => {
        const dx = x - this.mouseX
        const dy = y - this.mouseY
        if (dx * dx + dy * dy < AIM_MIN_DISTANCE * AIM_MIN_DISTANCE) {
            return
        }

        // the angle that makes it face the cursor, once mirrored if it is: turnFacing(frozenFacing, angle, mirrored)
        const towardCursor = (Math.atan2(dy, dx) * 180) / Math.PI
        const base = this.mirrored ? 180 - this.frozenFacing : this.frozenFacing
        const angle = turnFacing(Math.round((towardCursor - base) / TURN_STEP) * TURN_STEP, 0)
        this.facingChosen = true

        if (angle !== this.angle) {
            this.angle = angle
            this.showTransform()
        }
    }

    /**
     * End pressed by the maker: the monster held makes a half-turn as in a mirror. It faces the other way, and its
     * patrol is mirrored across the line through where it froze that is square to the way it faced - a route going
     * ahead of it then goes behind it, the same shape seen in a mirror rather than turned.
     */
    mirror = () => {
        if (!this.monster) {
            return
        }

        // Mirroring across the line square to the way f it faces, what is shown - mirrored if it was, then turned by
        // angle - becomes mirrored the other way, then turned by 2f - angle: it then faces f + 180. Rounded to a step,
        // as every angle of it is.
        const facing = turnFacing(this.frozenFacing, this.angle, this.mirrored)
        this.mirrored = !this.mirrored
        this.facingChosen = true
        const angle = 2 * facing - this.angle
        this.angle = turnFacing(Math.round(angle / TURN_STEP) * TURN_STEP, 0)
        this.showTransform()
    }

    /** The ghost and the patrol lines turned and mirrored as the monster will be */
    private showTransform = () => {
        this.ghost && BlzSetUnitFacingEx(this.ghost, turnFacing(this.frozenFacing, this.angle, this.mirrored))
        this.placePatrolLines(this.mouseX, this.mouseY)
    }

    private stopIfOneShot = () => {
        this.oneShot && this.escaper.destroyMake()
    }

    private createGhost = (u: unit) => {
        const ghost = Natives.UCreateUnit(
            Natives.UPlayer(PLAYER_NEUTRAL_PASSIVE),
            GetUnitTypeId(u),
            this.orderX - this.offsetX,
            this.orderY - this.offsetY,
            GetUnitFacing(u)
        )
        BlzSetUnitSkin(ghost, BlzGetUnitSkin(u))
        SetUnitColor(ghost, GetPlayerColor(GetOwningPlayer(u)))
        UnitAddAbility(ghost, ABILITY_LOCUST)
        SetUnitPathing(ghost, false)
        SetUnitInvulnerable(ghost, true)
        PauseUnit(ghost, true)

        const scale = this.monster?.getMonsterType()?.getScale() ?? -1
        if (scale !== -1) {
            SetUnitScale(ghost, scale, scale, scale)
        }

        const flyHeight = GetUnitFlyHeight(u)
        if (flyHeight > 0) {
            UnitAddAbility(ghost, ABILITY_FORME_CORBEAU)
            SetUnitFlyHeight(ghost, flyHeight, 0)
        }

        // the one thing told apart between the machines: only the maker sees it, and through it
        SetUnitVertexColor(ghost, 255, 255, 255, GetLocalPlayer() === this.makerOwner ? GHOST_ALPHA : 0)

        this.ghost = ghost
        this.createPatrolLines()

        // the mouse of the maker travels to every machine while this event is listened to, and only then
        this.tMouseMove = createEvent({
            events: [t => TriggerRegisterPlayerEvent(t, this.makerOwner, EVENT_PLAYER_MOUSE_MOVE)],
            actions: [() => this.followMouse()],
        })
    }

    private followMouse = () => {
        const x = BlzGetTriggerPlayerMouseX()
        const y = BlzGetTriggerPlayerMouseY()

        // the cursor is not over the terrain (UI, minimap...)
        if (!this.ghost || (x === 0 && y === 0)) {
            return
        }

        if (isShiftHeld(this.makerOwner)) {
            this.aimAt(x, y)
            return
        }

        this.mouseX = x
        this.mouseY = y
        SetUnitX(this.ghost, x - this.offsetX)
        SetUnitY(this.ghost, y - this.offsetY)
        this.placePatrolLines(x, y)
    }

    private createPatrolLines = () => {
        const isMaker = GetLocalPlayer() === this.makerOwner

        this.monster?.forEachPatrolSegment((x1, y1, x2, y2) => {
            const line = DrawLine(x1, y1, x2, y2, PATROL_LINE_COLOR, PATROL_LINE_WIDTH)
            if (line) {
                !isMaker && setLineAlpha(line, 0)
                this.patrolSegments.push([x1, y1, x2, y2])
                this.patrolLines.push(line)
            }
        })

        this.placePatrolLines(this.orderX, this.orderY)
    }

    /** Mirrored, turned and shifted as the monster would be, the ghost standing at x, y */
    private placePatrolLines = (x: number, y: number) => {
        const dx = x - this.frozenX
        const dy = y - this.frozenY

        for (let i = 0; i < this.patrolLines.length; i++) {
            const [x1, y1, x2, y2] = this.patrolSegments[i]
            turnPointAround(x1, y1, this.frozenX, this.frozenY, this.angle, this.mirrored)
            const tx1 = turned.x
            const ty1 = turned.y
            turnPointAround(x2, y2, this.frozenX, this.frozenY, this.angle, this.mirrored)
            MoveLightning(this.patrolLines[i], false, tx1 + dx, ty1 + dy, turned.x + dx, turned.y + dy)
        }
    }

    /** The ghost and the mouse let go of; the monster is the caller's business */
    private release = () => {
        this.tMouseMove && DestroyTrigger(this.tMouseMove)
        this.tMouseMove = null
        this.ghost && RemoveUnit(this.ghost)
        this.ghost = null
        for (const line of this.patrolLines) {
            DestroyLightning(line)
        }
        this.patrolLines = []
        this.patrolSegments = []
        this.monster = null
        this.angle = 0
        this.mirrored = false
        this.facingChosen = false
    }

    cancelLastAction = () => {
        if (!this.monster) {
            return false
        }
        this.monster.unfreeze()
        this.release()
        Text.mkP(this.makerOwner, 'monster unselected')
        this.stopIfOneShot()
        return true
    }

    /** Stopped between the two clicks: the monster goes on from where it froze */
    destroy() {
        super.destroy()
        this.monster?.unfreeze()
        this.release()
    }
}
