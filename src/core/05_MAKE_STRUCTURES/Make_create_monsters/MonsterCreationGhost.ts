import { createEvent } from '../../../Utils/mapUtils'
import { DrawLine, setLineAlpha } from '../../01_libraries/Draw_lines'
import type { Escaper } from '../../04_STRUCTURES/Escaper/Escaper'
import { turnFacing } from '../../04_STRUCTURES/Monster/TurnAround'
import { isShiftHeld } from '../../Keyboard_shortcuts/ModifierKeys'
import { GhostModel, MonsterGhost, PATROL_LINE_COLOR, PATROL_LINE_WIDTH } from '../Make_move_monsters/MonsterGhost'

/** The way a ghost faces while the way its monster will face is not known yet: the one the game gives a unit */
export const GHOST_DEFAULT_FACING = 270
/** The ways a ghost is turned to with shift stay multiples of it, in degrees, as with -moveMonster */
const AIM_STEP = 5
/** Closer to the ghost, the cursor gives no clear way for it to face */
const AIM_MIN_DISTANCE = 32

/** Where the monster would stand for a click there, and the way it would face: undefined where none would be made */
export type GhostPlacer = (x: number, y: number) => { x: number; y: number; facing: number } | undefined

/**
 * The patrol the monster would have for a click there, as segments x1, y1, x2, y2 one after the other: undefined or
 * empty for none
 */
export type PatrolPreviewer = (x: number, y: number) => number[] | undefined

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
    private model: GhostModel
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
    /**
     * The patrol the monster would have for a click where the mouse is, in the yellow of -moveMonster, as -debugRegions
     * draws the patrols: shown whether the ghost follows the mouse or stands where a click set its start
     */
    private previewPatrol: PatrolPreviewer | undefined
    private patrolLines: lightning[] = []
    /** Where the mouse was last seen over the terrain, rounded to the grid: what the patrol is drawn for again */
    private mouseX = 0
    private mouseY = 0
    private isMouseSeen = false

    constructor(
        escaper: Escaper,
        model: GhostModel,
        placer?: GhostPlacer,
        onAim?: (facing: number) => void,
        previewPatrol?: PatrolPreviewer
    ) {
        this.escaper = escaper
        this.model = model
        this.placer = placer ?? ((x, y) => ({ x, y, facing: GHOST_DEFAULT_FACING }))
        this.onAim = onAim
        this.previewPatrol = previewPatrol

        this.tMouseMove = createEvent({
            events: [t => TriggerRegisterPlayerEvent(t, escaper.getPlayer(), EVENT_PLAYER_MOUSE_MOVE)],
            actions: [() => this.followMouse()],
        })
    }

    private followMouse = () => {
        const x = BlzGetTriggerPlayerMouseX()
        const y = BlzGetTriggerPlayerMouseY()

        // the cursor is not over the terrain (UI, minimap...)
        if (x === 0 && y === 0) {
            return
        }

        if (this.isFollowing && this.onAim && this.ghost && isShiftHeld(this.escaper.getPlayer())) {
            this.aimAt(x, y)
            return
        }

        // as Make.doBaseActions rounds a click
        const grid = this.escaper.roundToGrid
        this.mouseX = grid ? Math.round(x / grid) * grid : x
        this.mouseY = grid ? Math.round(y / grid) * grid : y
        this.isMouseSeen = true

        this.refreshPatrolPreview()

        if (!this.isFollowing) {
            return
        }

        const place = this.placer(this.mouseX, this.mouseY)
        place ? this.show(place.x, place.y, place.facing) : this.hideGhost()
    }

    /**
     * The patrol drawn again for where the mouse is: as it moves, and as a click changes what a next one would make.
     * Lines made, moved and destroyed on every machine alike, seen by the maker only.
     */
    refreshPatrolPreview = () => {
        const segments =
            this.previewPatrol && this.isMouseSeen ? this.previewPatrol(this.mouseX, this.mouseY) : undefined
        const nbSegments = segments ? Math.floor(segments.length / 4) : 0
        const isMaker = GetLocalPlayer() === this.escaper.getPlayer()

        for (let i = 0; i < nbSegments; i++) {
            const x1 = segments![4 * i]
            const y1 = segments![4 * i + 1]
            const x2 = segments![4 * i + 2]
            const y2 = segments![4 * i + 3]

            if (i < this.patrolLines.length) {
                MoveLightning(this.patrolLines[i], false, x1, y1, x2, y2)
                continue
            }

            const line = DrawLine(x1, y1, x2, y2, PATROL_LINE_COLOR, PATROL_LINE_WIDTH)
            if (line) {
                !isMaker && setLineAlpha(line, 0)
                this.patrolLines.push(line)
            }
        }

        while (this.patrolLines.length > nbSegments) {
            const line = this.patrolLines.pop()
            line && DestroyLightning(line)
        }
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

    /**
     * Where a click makes the monster start: where its ghost stands while it follows the mouse - left there by shift
     * turning it too -, the click itself (x, y) when there is none
     */
    getClickPoint = (x: number, y: number): { x: number; y: number } =>
        this.isFollowing && this.ghost ? { x: this.ghostX, y: this.ghostY } : { x, y }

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
            this.ghost = new MonsterGhost(this.model, x, y, facing, this.escaper.getPlayer())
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

        for (const line of this.patrolLines) {
            DestroyLightning(line)
        }
        this.patrolLines = []
    }
}
