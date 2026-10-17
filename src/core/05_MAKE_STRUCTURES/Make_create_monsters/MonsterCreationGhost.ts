import { createEvent } from '../../../Utils/mapUtils'
import type { Escaper } from '../../04_STRUCTURES/Escaper/Escaper'
import type { MonsterType } from '../../04_STRUCTURES/Monster/MonsterType'
import { ghostModelOfMonsterType, MonsterGhost } from '../Make_move_monsters/MonsterGhost'

/** The way a ghost faces while the way its monster will face is not known yet: the one the game gives a unit */
export const GHOST_DEFAULT_FACING = 270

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
    private ghost: MonsterGhost | null = null
    private tMouseMove: trigger | null
    private isFollowing = true

    constructor(escaper: Escaper, mt: MonsterType, placer?: GhostPlacer) {
        this.escaper = escaper
        this.mt = mt
        this.placer = placer ?? ((x, y) => ({ x, y, facing: GHOST_DEFAULT_FACING }))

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

        // as Make.doBaseActions rounds a click
        const grid = this.escaper.roundToGrid
        if (grid) {
            x = Math.round(x / grid) * grid
            y = Math.round(y / grid) * grid
        }

        const place = this.placer(x, y)
        place ? this.show(place.x, place.y, place.facing) : this.hideGhost()
    }

    private show = (x: number, y: number, facing: number) => {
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
