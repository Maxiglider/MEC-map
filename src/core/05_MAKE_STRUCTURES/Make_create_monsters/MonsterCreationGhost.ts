import { createEvent } from '../../../Utils/mapUtils'
import type { Escaper } from '../../04_STRUCTURES/Escaper/Escaper'
import type { MonsterType } from '../../04_STRUCTURES/Monster/MonsterType'
import { turnFacing } from '../../04_STRUCTURES/Monster/TurnAround'
import { isShiftHeld } from '../../Keyboard_shortcuts/ModifierKeys'
import { ghostModelOfMonsterType, MonsterGhost } from '../Make_move_monsters/MonsterGhost'

/** The way a ghost faces while the way its monster will face is not known yet: the one the game gives a unit */
export const GHOST_DEFAULT_FACING = 270
/** The ways a ghost is turned to with shift stay multiples of it, in degrees, as with -moveMonster */
const AIM_STEP = 5
/** Closer to the ghost, the cursor gives no clear way for it to face */
const AIM_MIN_DISTANCE = 32

/** Where the monster would stand for a click there, and the way it would face: undefined where none would be made */
export type GhostPlacer = (x: number, y: number) => { x: number; y: number; facing: number } | undefined

/**
 * The ghost of the monster a -createMonster... is about to make (see MonsterGhost), seen by the maker only: it follows
 * the mouse, rounded to the grid as a click is (-roundToGrid), where the click would make it start - the cursor itself,
 * or what the placer works out from it (-createMonsterAuto). Frozen where a click set where the monster starts while
 * more are needed before it is made, and hidden while a monster being made stands there already.
 *
 * The mouse of the maker travels to every machine while it is listened to, as for -moveMonster: the ghost is made and
 * moved on all of them alike, from where every machine is told the cursor is.
 */
export class MonsterCreationGhost {
    private escaper: Escaper
    private mt: MonsterType
    private placer: GhostPlacer
    /**
     * With shift held, the ghost stops following the mouse and faces the cursor, as with -moveMonster: the way it faces
     * is told here, for the monster to be made facing it. Undefined for a making that cannot turn its monster.
     */
    private onAim: ((facing: number) => void) | undefined
    private ghost: MonsterGhost | null = null
    private ghostX = 0
    private ghostY = 0
    private tMouseMove: trigger | null
    private isFollowing = true

    constructor(escaper: Escaper, mt: MonsterType, placer?: GhostPlacer, onAim?: (facing: number) => void) {
        this.escaper = escaper
        this.mt = mt
        this.placer = placer ?? ((x, y) => ({ x, y, facing: GHOST_DEFAULT_FACING }))
        this.onAim = onAim

        this.tMouseMove = createEvent({
            events: [t => TriggerRegisterPlayerEvent(t, escaper.getPlayer(), EVENT_PLAYER_MOUSE_MOVE)],
            actions: [() => this.followMouse()],
        })
    }

    private followMouse = () => {
        if (!this.isFollowing) {
            return
        }

        let x = BlzGetTriggerPlayerMouseX()
        let y = BlzGetTriggerPlayerMouseY()

        // the cursor is not over the terrain (UI, minimap...)
        if (x === 0 && y === 0) {
            return
        }

        if (this.onAim && this.ghost && isShiftHeld(this.escaper.getPlayer())) {
            this.aimAt(x, y)
            return
        }

        // as Make.doBaseActions rounds a click
        const grid = this.escaper.roundToGrid
        if (grid) {
            x = Math.round(x / grid) * grid
            y = Math.round(y / grid) * grid
        }

        const place = this.placer(x, y)
        place ? this.show(place.x, place.y, place.facing) : this.hideGhost()
    }

    /** The ghost turned to face the cursor, by whole steps, where it stands */
    private aimAt = (x: number, y: number) => {
        const dx = x - this.ghostX
        const dy = y - this.ghostY
        if (dx * dx + dy * dy < AIM_MIN_DISTANCE * AIM_MIN_DISTANCE) {
            return
        }

        const facing = turnFacing(Math.round((bj_RADTODEG * Atan2(dy, dx)) / AIM_STEP) * AIM_STEP, 0)
        this.onAim?.(facing)
        this.show(this.ghostX, this.ghostY, facing)
    }

    /** The way the monster will face changed (a new one drawn at random): the ghost turned to it where it stands */
    setFacing = (facing: number) => {
        this.ghost?.place(this.ghostX, this.ghostY, facing)
    }

    private show = (x: number, y: number, facing: number) => {
        this.ghostX = x
        this.ghostY = y

        if (this.ghost) {
            this.ghost.place(x, y, facing)
        } else {
            this.ghost = new MonsterGhost(ghostModelOfMonsterType(this.mt), x, y, facing, this.escaper.getPlayer())
        }
    }

    private hideGhost = () => {
        this.ghost?.destroy()
        this.ghost = null
    }

    /** Where a click set the monster to start, more clicks being needed before it is made: it stays there */
    freezeAt = (x: number, y: number, facing = GHOST_DEFAULT_FACING) => {
        this.isFollowing = false
        this.show(x, y, facing)
    }

    /** The monster made, or a monster being made standing on the map: none until the mouse is followed again */
    hide = () => {
        this.isFollowing = false
        this.hideGhost()
    }

    /** Back to the mouse: gone from where it stood until the cursor is next seen, where a monster may stand now */
    follow = () => {
        this.isFollowing = true
        this.hideGhost()
    }

    destroy = () => {
        this.tMouseMove && DestroyTrigger(this.tMouseMove)
        this.tMouseMove = null
        this.hideGhost()
    }
}
