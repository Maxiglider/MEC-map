import { MemoryHandler } from 'Utils/MemoryHandler'
import { getUdgLevels } from '../../../../globals'
import { createEvent } from '../../../Utils/mapUtils'
import { Text } from '../../01_libraries/Text'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { MONSTER_NEAR_DIFF_MAX } from '../../04_STRUCTURES/Monster/MonsterArray'
import { turnFacing } from '../../04_STRUCTURES/Monster/TurnAround'
import { isCtrlHeld, isShiftHeld } from '../../Keyboard_shortcuts/ModifierKeys'
import { Make } from '../Make/Make'
import { MakeMonsterAction } from '../MakeLastActions/MakeMonsterAction'
import { MakeMoveMonsterAction } from '../MakeLastActions/MakeMoveMonsterAction'
import { getMonsterWidgetPlace, GhostPatrolLines, MonsterGhost } from './MonsterGhost'

/** The angles the monster held is turned by stay multiples of it, in degrees */
export const TURN_STEP = 5
/** Closer to the ghost, the cursor gives no clear way for it to face */
export const AIM_MIN_DISTANCE = 32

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
 * Between the two clicks, a ghost of the monster follows the mouse of the maker (see MonsterGhost), moved on every
 * machine by the mouse of the maker as the game carries it to everybody.
 *
 * A monster that patrols has a copy of its patrol following the mouse with its ghost, in yellow: where its legs will
 * be once moved.
 */
export class MakeMoveMonster extends Make {
    private monster: Monster | null = null
    /** Started by a click of the mouse wheel: the making stops once a monster has gone or has been let go */
    private oneShot: boolean
    /** Where its model was seen when it froze: what the clicks move, a hitbox offset putting it off its unit */
    private frozenX = 0
    private frozenY = 0
    /** That hitbox offset, by which the ghost stands off the cursor so that its model is under it */
    private offsetX = 0
    private offsetY = 0
    /**
     * Where its unit stood when it froze: what it turns around. Its places are those of its unit, and the offset of its
     * model stays the same whatever way it faces: turned around its model, it would end up off its ghost.
     */
    private pivotX = () => this.frozenX - this.offsetX
    private pivotY = () => this.frozenY - this.offsetY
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
    private ghost: MonsterGhost | null = null
    private tMouseMove: trigger | null = null
    /** The yellow copy of its patrol, shifted with the mouse */
    private patrolLines: GhostPatrolLines | null = null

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

    /** A click of the mouse wheel, where the machine of the maker saw the cursor */
    middleClickAt = (x: number, y: number) => {
        this.clickAt(x, y, true)
    }

    private clickAt = (x: number, y: number, roundToGrid: boolean) => {
        // A monster held goes where its ghost stands, not under the cursor: they part while shift turns it, and do not
        // meet again until the mouse moves once shift is let go
        if (this.monster) {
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
        const cx = this.pivotX()
        const cy = this.pivotY()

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

        // no message: the monster is seen where it went
        this.oneShot && this.escaper.destroyMake()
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
            this.pivotX(),
            this.pivotY(),
            this.mirrored
        )
        level.isActivated() && copy.createUnit()
        // no message: the copy is seen where it was pasted
        this.escaper.newAction(new MakeMonsterAction(level, copy))
    }

    private select = () => {
        const monster = this.escaper.getMakingLevel().monsters.getMonsterNear(this.orderX, this.orderY)
        const place = monster && getMonsterWidgetPlace(monster)

        if (!monster || !place) {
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
        this.frozenX = place.x + this.offsetX
        this.frozenY = place.y + this.offsetY
        this.frozenFacing = place.facing
        this.angle = 0
        this.mirrored = false
        this.facingChosen = false
        this.mouseX = this.orderX
        this.mouseY = this.orderY
        monster.freeze()
        this.createGhost()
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
        this.placeGhost()
        this.placePatrolLines(this.mouseX, this.mouseY)
    }

    private stopIfOneShot = () => {
        this.oneShot && this.escaper.destroyMake()
    }

    private createGhost = () => {
        if (!this.monster) {
            return
        }

        this.ghost = new MonsterGhost(
            this.monster,
            this.orderX - this.offsetX,
            this.orderY - this.offsetY,
            this.frozenFacing,
            this.makerOwner
        )
        this.patrolLines = new GhostPatrolLines(this.monster, this.makerOwner)
        this.placePatrolLines(this.orderX, this.orderY)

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
        this.placeGhost()
        this.placePatrolLines(x, y)
    }

    /** Its unit under where the mouse was last seen, so that its model is under it, turned as the monster will be */
    private placeGhost = () => {
        this.ghost?.place(
            this.mouseX - this.offsetX,
            this.mouseY - this.offsetY,
            turnFacing(this.frozenFacing, this.angle, this.mirrored)
        )
    }

    /** Mirrored, turned and shifted as the monster would be, the ghost standing at x, y */
    private placePatrolLines = (x: number, y: number) => {
        this.patrolLines?.place(
            this.pivotX(),
            this.pivotY(),
            this.angle,
            this.mirrored,
            x - this.frozenX,
            y - this.frozenY
        )
    }

    /** The ghost and the mouse let go of; the monster is the caller's business */
    private release = () => {
        this.tMouseMove && DestroyTrigger(this.tMouseMove)
        this.tMouseMove = null
        this.ghost?.destroy()
        this.ghost = null
        this.patrolLines?.destroy()
        this.patrolLines = null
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
