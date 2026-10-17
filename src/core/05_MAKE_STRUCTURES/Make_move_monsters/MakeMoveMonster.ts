import { MemoryHandler } from 'Utils/MemoryHandler'
import { getUdgLevels } from '../../../../globals'
import { createEvent } from '../../../Utils/mapUtils'
import { Text } from '../../01_libraries/Text'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { turned, turnFacing, turnPointAround } from '../../04_STRUCTURES/Monster/TurnAround'
import { isCtrlHeld, isShiftHeld } from '../../Keyboard_shortcuts/ModifierKeys'
import { MakeSelectMonsters } from '../Make/MakeSelectMonsters'
import { MakeMonstersAction } from '../MakeLastActions/MakeMonstersAction'
import { MakeMoveMonstersAction, MovedMonster } from '../MakeLastActions/MakeMoveMonstersAction'
import { getMonsterWidgetPlace, ghostModelOfMonster, GhostPatrolLines, MonsterGhost } from './MonsterGhost'

/** The angles the monsters held are turned by stay multiples of it, in degrees */
const TURN_STEP = 5
/** Closer to the ghosts, the cursor gives no clear way for them to face */
const AIM_MIN_DISTANCE = 32

/** A monster held, where it stood when picked, and its ghost */
type HeldMonster = {
    monster: Monster
    /** Where its unit or destructable stood when it was picked, and the way it faced */
    x: number
    y: number
    facing: number
    /** The hitbox offset of its type: its model is seen that far off its unit, whatever way it faces */
    offsetX: number
    offsetY: number
    ghost: MonsterGhost
    patrolLines: GhostPatrolLines
}

/**
 * -moveMonster (mvm): monsters of the making level are picked as MakeSelectMonsters does - a left click for one,
 * the left button dragged or two right clicks for the corners of a rectangle. Each gets, where it stands when picked,
 * a ghost (see MonsterGhost) and a yellow copy of its patrol, which follow the mouse of the maker together: the cursor
 * is the centre of the group, the middle of the rectangle around where their models were seen. A right click is where
 * that centre goes: every place each monster stands or goes to is shifted by as much. Then the next pick. -cancel
 * while they are held lets them go.
 *
 * The monsters picked are not stopped: their places are shifted from where they stood when picked, wherever they have
 * gone since, and their units made again there. The level goes on as the players will see it.
 *
 * With shift held, the ghosts stop following the mouse and the monsters turn, their patrols with them, by steps of
 * TURN_STEP; End mirrors them (see MoveMonsterInputs); with ctrl held, the right click pastes copies there instead,
 * turned as they are shown, and the monsters stay held to paste more. One monster held is handled as it always was:
 * - shift makes it face the cursor, and End makes it a half-turn as in a mirror, its patrol mirrored across the line
 *   through where it was picked that is square to the way it faced;
 * - with -roundToGrid, its model goes on the grid.
 * A group turns as the cursor turns around its centre, from the way the cursor was when shift started turning it; End
 * mirrors it across the line going north through its centre; with -roundToGrid, its move is rounded, so that monsters
 * on the grid stay on it.
 *
 * Each monster turns around where its unit was picked shifted as its model is from the centre: its places are those of its
 * unit, and the offset of its model stays the same whatever way it faces - turned around its model, it would end up
 * off its ghost. Without a hitbox offset, it is the centre itself.
 *
 * A click of the mouse wheel on a monster picks it without -moveMonster (`oneShot`): once it has gone, or has been let
 * go, the making stops by itself. The middle button places it as the right one does.
 *
 * A monster carried around another one (a circle mob) is not taken: the one it turns around moves it.
 */
export class MakeMoveMonster extends MakeSelectMonsters {
    private held: HeldMonster[] = []
    /** Started by a click of the mouse wheel: the making stops once a monster has gone or has been let go */
    private oneShot: boolean
    /** The middle of the rectangle around where the models of the monsters held were seen: what follows the mouse */
    private centerX = 0
    private centerY = 0
    /** Where the centre of the ghosts stands: where the mouse was last seen over the terrain while shift was not held */
    private mouseX = 0
    private mouseY = 0
    /** How far shift and the mouse have turned them, in degrees */
    private angle = 0
    /** Whether End has mirrored them: mirrored first, then turned by angle */
    private mirrored = false
    /**
     * Whether the way they face was chosen, with shift or End: a monster facing a way drawn at random then keeps the
     * one shown by its ghost
     */
    private facingChosen = false
    /** A group with shift held: the way from the centre to the cursor at which it is turned by angle */
    private aimReference: number | null = null
    private tMouseMove: trigger | null = null

    constructor(maker: unit, oneShot = false) {
        super(maker, 'monsterMove')
        this.oneShot = oneShot
    }

    protected isSelecting() {
        return this.held.length === 0
    }

    /** A right click: a corner while picking, where the centre of the monsters goes while holding some */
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

    /** A click of the mouse wheel, where the machine of the maker saw the cursor: picks the monster there, or places */
    middleClickAt = (x: number, y: number) => {
        if (this.isSelecting()) {
            this.selectNear(x, y) || this.stopIfOneShot()
            return
        }

        isCtrlHeld(this.makerOwner) ? this.paste() : this.place()
    }

    private stopIfOneShot = () => {
        this.oneShot && this.escaper.destroyMake()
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
                monsters.length === 1
                    ? 'this monster turns around another one: move that one instead'
                    : 'none of these monsters can be moved: those turning around another one move with it'
            )
            this.stopIfOneShot()
            return
        }

        this.escaper.destroyCancelledActions()

        let minX = 0
        let maxX = 0
        let minY = 0
        let maxY = 0

        for (let i = 0; i < movable.length; i++) {
            const monster = movable[i]
            const { x, y, facing } = places[i]
            const monsterType = monster.getMonsterType()
            const offsetX = monsterType?.getHitboxOffsetX() ?? 0
            const offsetY = monsterType?.getHitboxOffsetY() ?? 0

            if (i === 0 || x + offsetX < minX) minX = x + offsetX
            if (i === 0 || x + offsetX > maxX) maxX = x + offsetX
            if (i === 0 || y + offsetY < minY) minY = y + offsetY
            if (i === 0 || y + offsetY > maxY) maxY = y + offsetY

            this.held.push({
                monster,
                x,
                y,
                facing,
                offsetX,
                offsetY,
                ghost: new MonsterGhost(ghostModelOfMonster(monster), x, y, facing, this.makerOwner),
                patrolLines: new GhostPatrolLines(monster, this.makerOwner),
            })
        }

        this.centerX = (minX + maxX) / 2
        this.centerY = (minY + maxY) / 2
        this.mouseX = this.centerX
        this.mouseY = this.centerY
        this.angle = 0
        this.mirrored = false
        this.facingChosen = false
        this.aimReference = null
        this.placeGhosts()

        // the mouse of the maker travels to every machine while this event is listened to, and only then
        this.tMouseMove = createEvent({
            events: [t => TriggerRegisterPlayerEvent(t, this.makerOwner, EVENT_PLAYER_MOUSE_MOVE)],
            actions: [() => this.followMouse()],
        })

        Text.mkP(
            this.makerOwner,
            movable.length === 1
                ? 'click where the monster goes (with ctrl: a copy), hold shift and move the mouse to turn it, End for a mirror half-turn, -cancel to let it go'
                : I2S(movable.length) +
                      ' monsters held' +
                      (nbLeft > 0 ? ' (' + I2S(nbLeft) + ' turning around another one left out)' : '') +
                      ': click where their centre goes (with ctrl: copies), hold shift and move the mouse to turn them, End for a mirror, -cancel to let them go'
        )
    }

    private isSingle = () => this.held.length === 1

    /** What the centre is shifted by: a monster alone has its model put on the grid, a group its move rounded to it */
    private moveX = () =>
        this.isSingle() ? this.roundToGrid(this.mouseX) - this.centerX : this.roundToGrid(this.mouseX - this.centerX)
    private moveY = () =>
        this.isSingle() ? this.roundToGrid(this.mouseY) - this.centerY : this.roundToGrid(this.mouseY - this.centerY)

    private roundToGrid = (d: number) => {
        const grid = this.escaper.roundToGrid
        return grid ? Math.round(d / grid) * grid : d
    }

    /** What a monster held turns around: where its unit was picked, shifted as its model is from the centre */
    private pivotX = (h: HeldMonster) => this.centerX - h.offsetX
    private pivotY = (h: HeldMonster) => this.centerY - h.offsetY

    private place = () => {
        const level = this.escaper.getMakingLevel()
        const dx = this.moveX()
        const dy = this.moveY()
        const angle = this.angle
        const mirrored = this.mirrored
        const facingChosen = this.facingChosen
        const held = this.held
        const pivots = held.map(h => [this.pivotX(h), this.pivotY(h)])

        this.release()

        const moved: MovedMonster[] = []
        for (let i = 0; i < held.length; i++) {
            const h = held[i]
            const monster = h.monster
            if (monster.isDeleted() || !monster.getWidget()) {
                continue
            }
            // the way its ghost faced, which the turn below starts from
            const fixedFacing = facingChosen && monster.fixRandomFacing(h.facing) ? h.facing : null
            const [cx, cy] = pivots[i]
            if (monster.moveBy(dx, dy, angle, cx, cy, mirrored)) {
                moved.push({ monster, cx, cy, fixedFacing })
            }
        }

        if (moved.length === 0) {
            Text.erP(
                this.makerOwner,
                held.length === 1 ? 'that monster is no longer on the map' : 'these monsters are no longer on the map'
            )
            this.stopIfOneShot()
            return
        }

        // no message: the monsters are seen where they went
        this.escaper.newAction(new MakeMoveMonstersAction(level, moved, dx, dy, angle, mirrored))
        this.stopIfOneShot()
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
            copy.moveBy(dx, dy, this.angle, this.pivotX(h), this.pivotY(h), this.mirrored)
            level.isActivated() && copy.createUnit()
            copies.push(copy)
        }

        if (copies.length === 0) {
            Text.erP(
                this.makerOwner,
                this.isSingle() ? 'this monster could not be copied' : 'these monsters could not be copied'
            )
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
     * Shift held, the cursor at x, y, by whole steps: a monster alone turns to face it; a group turns as the cursor turns
     * around its centre, the way to the cursor when shift starts turning it standing for the angle it had
     */
    private aimAt = (x: number, y: number) => {
        const dx = x - this.mouseX
        const dy = y - this.mouseY
        if (dx * dx + dy * dy < AIM_MIN_DISTANCE * AIM_MIN_DISTANCE) {
            return
        }

        const towardCursor = (Math.atan2(dy, dx) * 180) / Math.PI
        let base: number
        if (this.isSingle()) {
            // the angle that makes it face the cursor, once mirrored if it is: turnFacing(facing, angle, mirrored)
            const facing = this.held[0].facing
            base = this.mirrored ? 180 - facing : facing
        } else {
            if (this.aimReference === null) {
                this.aimReference = towardCursor - this.angle
                return
            }
            base = this.aimReference
        }

        const angle = turnFacing(Math.round((towardCursor - base) / TURN_STEP) * TURN_STEP, 0)
        this.facingChosen = true

        if (angle !== this.angle) {
            this.angle = angle
            this.placeGhosts()
        }
    }

    /**
     * End pressed by the maker: the monsters held are mirrored as they are shown. A monster alone makes a half-turn: it
     * faces the other way, its patrol mirrored across the line through where it was picked that is square to the way it
     * faced - a route going ahead of it then goes behind it. A group is mirrored across the line going north through its
     * centre.
     *
     * Mirroring across the line square to the way f, what is shown - mirrored if it was, then turned by angle - becomes
     * mirrored the other way, then turned by 2f - angle. A group mirrors across the one square to f = 0. Rounded to a
     * step, as every angle of them is.
     */
    mirror = () => {
        if (this.held.length === 0) {
            return
        }

        const facing = this.isSingle() ? turnFacing(this.held[0].facing, this.angle, this.mirrored) : 0
        this.mirrored = !this.mirrored
        this.facingChosen = true
        this.aimReference = null
        this.angle = turnFacing(Math.round((2 * facing - this.angle) / TURN_STEP) * TURN_STEP, 0)
        this.placeGhosts()
    }

    /** Every ghost, and its patrol lines, mirrored, turned around its pivot then shifted as its monster would be */
    private placeGhosts = () => {
        const shiftX = this.mouseX - this.centerX
        const shiftY = this.mouseY - this.centerY

        for (const h of this.held) {
            const cx = this.pivotX(h)
            const cy = this.pivotY(h)
            turnPointAround(h.x, h.y, cx, cy, this.angle, this.mirrored)
            h.ghost.place(turned.x + shiftX, turned.y + shiftY, turnFacing(h.facing, this.angle, this.mirrored))
            h.patrolLines.place(cx, cy, this.angle, this.mirrored, shiftX, shiftY)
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

    cancelLastAction = () => {
        if (this.held.length === 0) {
            return this.cancelCorner()
        }
        const nbHeld = this.held.length
        this.release()
        Text.mkP(this.makerOwner, nbHeld === 1 ? 'monster unselected' : 'monsters unselected')
        this.stopIfOneShot()
        return true
    }

    /** Stopped while holding monsters: the ghosts go */
    destroy() {
        super.destroy()
        this.release()
    }
}
