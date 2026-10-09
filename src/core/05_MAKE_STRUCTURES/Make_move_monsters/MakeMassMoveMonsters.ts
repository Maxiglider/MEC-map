import { MemoryHandler } from 'Utils/MemoryHandler'
import { getUdgLevels } from '../../../../globals'
import { createEvent } from '../../../Utils/mapUtils'
import { Text } from '../../01_libraries/Text'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { turned, turnFacing, turnPointAround } from '../../04_STRUCTURES/Monster/TurnAround'
import { isCtrlHeld, isShiftHeld } from '../../Keyboard_shortcuts/ModifierKeys'
import { MakeSelectMonsters } from '../Make/MakeSelectMonsters'
import { MakeMassMoveMonstersAction } from '../MakeLastActions/MakeMassMoveMonstersAction'
import { MakeMonstersAction } from '../MakeLastActions/MakeMonstersAction'
import { AIM_MIN_DISTANCE, TURN_STEP } from './MakeMoveMonster'
import { getMonsterWidgetPlace, GhostPatrolLines, MonsterGhost } from './MonsterGhost'

/** A monster held, frozen where its unit or destructable stood, and its ghost */
type HeldMonster = {
    monster: Monster
    /** Where its unit stood when it froze, and the way it faced */
    x: number
    y: number
    facing: number
    ghost: MonsterGhost
    patrolLines: GhostPatrolLines
}

/**
 * -massMoveMonsters: -moveMonster for a group. The monsters are picked as MakeSelectMonsters does (two right clicks
 * for the corners of a rectangle, or the left button dragged), and freeze where they stand; each gets a ghost, as with
 * -moveMonster, and all of them follow the mouse together: the cursor is the centre of the group, the middle of the
 * rectangle around where their units froze. A right click is where that centre goes: every monster is shifted by as
 * much, keeping its place in the group. Then the next group. -cancel while they are held lets them go on.
 *
 * As -moveMonster does: with shift held, the ghosts stop following the mouse and the group turns around its centre as
 * the cursor turns around it, by steps of TURN_STEP; End mirrors the group, west and east swapped across its centre;
 * with ctrl held, the right click pastes copies of the monsters there instead, and the group stays held to paste more.
 *
 * The move is rounded so that monsters on the grid of -roundToGrid stay on it. A monster carried around another one (a
 * circle mob) is not taken: the one it turns around moves it.
 */
export class MakeMassMoveMonsters extends MakeSelectMonsters {
    private held: HeldMonster[] = []
    /** The middle of the rectangle around where the units of the monsters held froze: what turns and follows the mouse */
    private centerX = 0
    private centerY = 0
    /** Where the centre of the ghosts stands: where the mouse was last seen over the terrain while shift was not held */
    private mouseX = 0
    private mouseY = 0
    /** How far shift and the mouse have turned the group, in degrees, after End mirrored it if it did */
    private angle = 0
    private mirrored = false
    /** Whether the way they face was changed: a monster facing a way drawn at random then keeps the one shown */
    private facingChosen = false
    /** While shift is held, the way from the centre to the cursor at which the group is turned by angle */
    private aimReference: number | null = null
    private tMouseMove: trigger | null = null

    constructor(maker: unit) {
        super(maker, 'monstersMassMove')
    }

    protected isSelecting() {
        return this.held.length === 0
    }

    /** A right click: a corner while picking, where the centre of the group goes while holding one */
    doActions = () => {
        if (!super.doBaseActions()) {
            return
        }

        if (this.isSelecting()) {
            this.selectionRightClick()
            return
        }

        isCtrlHeld(this.makerOwner) ? this.paste() : this.place()
    }

    protected onMonstersSelected(monsters: Monster[]) {
        const movable: Monster[] = []
        const places: { x: number; y: number; facing: number }[] = []
        for (const monster of monsters) {
            const place = monster.isMovable() ? getMonsterWidgetPlace(monster) : undefined
            if (place) {
                movable.push(monster)
                places.push(place)
            }
        }
        const nbLeft = monsters.length - movable.length

        if (movable.length === 0) {
            Text.erP(
                this.makerOwner,
                'none of these monsters can be moved: those turning around another one move with it'
            )
            return
        }

        this.escaper.destroyCancelledActions()

        let minX = 0
        let maxX = 0
        let minY = 0
        let maxY = 0

        for (let i = 0; i < places.length; i++) {
            const { x, y } = places[i]
            if (i === 0 || x < minX) minX = x
            if (i === 0 || x > maxX) maxX = x
            if (i === 0 || y < minY) minY = y
            if (i === 0 || y > maxY) maxY = y
        }

        this.centerX = (minX + maxX) / 2
        this.centerY = (minY + maxY) / 2
        this.mouseX = this.centerX
        this.mouseY = this.centerY
        this.angle = 0
        this.mirrored = false
        this.facingChosen = false
        this.aimReference = null

        for (let i = 0; i < movable.length; i++) {
            const monster = movable[i]
            const { x, y, facing } = places[i]
            monster.freeze()
            this.held.push({
                monster,
                x,
                y,
                facing,
                ghost: new MonsterGhost(monster, x, y, facing, this.makerOwner),
                patrolLines: new GhostPatrolLines(monster, this.makerOwner),
            })
        }
        this.placeGhosts()

        // the mouse of the maker travels to every machine while this event is listened to, and only then
        this.tMouseMove = createEvent({
            events: [t => TriggerRegisterPlayerEvent(t, this.makerOwner, EVENT_PLAYER_MOUSE_MOVE)],
            actions: [() => this.followMouse()],
        })

        Text.mkP(
            this.makerOwner,
            I2S(movable.length) +
                (movable.length > 1 ? ' monsters held' : ' monster held') +
                (nbLeft > 0 ? ' (' + I2S(nbLeft) + ' turning around another one left out)' : '') +
                ': click where their centre goes (with ctrl: copies), hold shift and move the mouse to turn them, End for a mirror, -cancel to let them go'
        )
    }

    /** The shift of the group to where its ghosts stand, rounded to the grid so that monsters on it stay on it */
    private moveX = () => this.roundToGrid(this.mouseX - this.centerX)
    private moveY = () => this.roundToGrid(this.mouseY - this.centerY)

    private roundToGrid = (d: number) => {
        const grid = this.escaper.roundToGrid
        return grid ? Math.round(d / grid) * grid : d
    }

    private place = () => {
        const level = this.escaper.getMakingLevel()
        const dx = this.moveX()
        const dy = this.moveY()
        const held = this.held
        const angle = this.angle
        const mirrored = this.mirrored
        const facingChosen = this.facingChosen
        const cx = this.centerX
        const cy = this.centerY

        this.release()

        const moved: Monster[] = []
        const fixedFacings: (number | null)[] = []
        for (const h of held) {
            const monster = h.monster
            if (monster.isDeleted() || !monster.getWidget()) {
                continue
            }
            monster.unfreeze()
            // the way its ghost faced, which the turn below starts from
            const fixedFacing = facingChosen && monster.fixRandomFacing(h.facing) ? h.facing : null
            if (monster.moveBy(dx, dy, angle, cx, cy, mirrored)) {
                moved.push(monster)
                fixedFacings.push(fixedFacing)
            }
        }

        if (moved.length === 0) {
            Text.erP(this.makerOwner, 'these monsters are no longer on the map')
            return
        }

        // no message: the monsters are seen where they went
        this.escaper.newAction(
            new MakeMassMoveMonstersAction(level, moved, fixedFacings, dx, dy, angle, cx, cy, mirrored)
        )
    }

    /** Copies of the monsters held where the ghosts stand, turned as they are shown; the monsters stay held */
    private paste = () => {
        const level = this.escaper.getMakingLevel()
        const dx = this.moveX()
        const dy = this.moveY()
        const copies: Monster[] = []

        for (const h of this.held) {
            if (h.monster.isDeleted()) {
                continue
            }

            const json = h.monster.toJson()
            const copy = json ? getUdgLevels().newFromJsonMonster(json, level, false, true) : null
            // given back by MemoryHandler itself: typed `any`, json.__destroy() is compiled without its self
            json && MemoryHandler.destroyObject(json)
            if (!copy) {
                continue
            }

            this.facingChosen && copy.fixRandomFacing(h.facing)
            copy.moveBy(dx, dy, this.angle, this.centerX, this.centerY, this.mirrored)
            level.isActivated() && copy.createUnit()
            copies.push(copy)
        }

        if (copies.length === 0) {
            Text.erP(this.makerOwner, 'these monsters could not be copied')
            return
        }

        // no message: the copies are seen where they were pasted
        this.escaper.newAction(new MakeMonstersAction(level, copies))
    }

    private followMouse = () => {
        const x = BlzGetTriggerPlayerMouseX()
        const y = BlzGetTriggerPlayerMouseY()

        // the cursor is not over the terrain (UI, minimap...)
        if (this.held.length === 0 || (x === 0 && y === 0)) {
            return
        }

        if (isShiftHeld(this.makerOwner)) {
            this.aimAt(x, y)
            return
        }

        this.aimReference = null
        this.mouseX = x
        this.mouseY = y
        this.placeGhosts()
    }

    /**
     * Shift held, the cursor at x, y: the group turns around its centre as the cursor turns around it, by whole steps.
     * The way to the cursor when shift starts turning is where the angle the group had stands.
     */
    private aimAt = (x: number, y: number) => {
        const dx = x - this.mouseX
        const dy = y - this.mouseY
        if (dx * dx + dy * dy < AIM_MIN_DISTANCE * AIM_MIN_DISTANCE) {
            return
        }

        const towardCursor = (Math.atan2(dy, dx) * 180) / Math.PI
        if (this.aimReference === null) {
            this.aimReference = towardCursor - this.angle
            return
        }

        const angle = turnFacing(Math.round((towardCursor - this.aimReference) / TURN_STEP) * TURN_STEP, 0)
        if (angle !== this.angle) {
            this.angle = angle
            this.facingChosen = true
            this.placeGhosts()
        }
    }

    /**
     * End pressed by the maker: the group is mirrored as it is shown, across the line going north through its centre -
     * mirroring what is turned by angle after a mirror gives what is turned by -angle after the other one
     */
    mirror = () => {
        if (this.held.length === 0) {
            return
        }

        this.mirrored = !this.mirrored
        this.angle = turnFacing(-this.angle, 0)
        this.facingChosen = true
        this.aimReference = null
        this.placeGhosts()
    }

    /** Every ghost, and its patrol lines, mirrored, turned around the centre then shifted as its monster would be */
    private placeGhosts = () => {
        const shiftX = this.mouseX - this.centerX
        const shiftY = this.mouseY - this.centerY

        for (const h of this.held) {
            turnPointAround(h.x, h.y, this.centerX, this.centerY, this.angle, this.mirrored)
            h.ghost.place(turned.x + shiftX, turned.y + shiftY, turnFacing(h.facing, this.angle, this.mirrored))
            h.patrolLines.place(this.centerX, this.centerY, this.angle, this.mirrored, shiftX, shiftY)
        }
    }

    /** The ghosts and the mouse let go of; the monsters are the caller's business */
    private release = () => {
        this.tMouseMove && DestroyTrigger(this.tMouseMove)
        this.tMouseMove = null
        for (const h of this.held) {
            h.ghost.destroy()
            h.patrolLines.destroy()
        }
        this.held = []
        this.angle = 0
        this.mirrored = false
        this.facingChosen = false
        this.aimReference = null
    }

    private unfreezeAll = () => {
        for (const h of this.held) {
            h.monster.unfreeze()
        }
    }

    cancelLastAction = () => {
        if (this.held.length === 0) {
            return this.cancelCorner()
        }
        this.unfreezeAll()
        this.release()
        Text.mkP(this.makerOwner, 'monsters unselected')
        return true
    }

    /** Stopped while holding a group: the monsters go on from where they froze */
    destroy() {
        super.destroy()
        this.unfreezeAll()
        this.release()
    }
}
