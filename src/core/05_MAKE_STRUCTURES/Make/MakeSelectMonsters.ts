import { createEvent } from '../../../Utils/mapUtils'
import { Text } from '../../01_libraries/Text'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { MONSTER_NEAR_DIFF_MAX } from '../../04_STRUCTURES/Monster/MonsterArray'
import { Natives } from '../../wc3_natives_unsecured/Natives'
import { LandmarkForMake } from './LandmarkForMake'
import { Make } from './Make'

/** A left button let go closer than this to where it was pressed is a click, not a drag */
const DRAG_MIN_DISTANCE = 16

/**
 * Picks a group of monsters of the making level, two ways:
 * - as MEC does: a right click sets a corner of a rectangle, marked on the ground, a second one the opposite corner;
 *   the monsters standing in it at the second click are picked;
 * - as an RTS does: the left button dragged draws the rectangle, the monsters in it once let go are picked. A left
 *   click that does not drag picks the monster under it.
 *
 * The left button is read through EVENT_PLAYER_MOUSE_DOWN and _UP, which the game carries to every machine: the
 * monsters are picked on all of them alike. The game selects what the drag covers on the machine of the maker: its hero
 * is selected back once the button is let go, so that its right clicks still reach the making.
 *
 * A monster is picked where its model is seen, a hitbox offset putting it off its unit (MonsterArray.getMonstersInRect).
 * What is done with the monsters picked is the business of the subclass (onMonstersSelected), as well as when the
 * picking listens: isSelecting. A subclass for some kinds of monster names their classes (pickedClassNames): the others are
 * not picked, as getMonsterNear filters them.
 */
export abstract class MakeSelectMonsters extends Make {
    /** The first corner set by a right click, marked on the ground until the second one */
    private cornerX = 0
    private cornerY = 0
    private landmark: LandmarkForMake | null = null
    /** Where the left button was pressed over the terrain, null while it is not or was pressed elsewhere */
    private dragStart: { x: number; y: number } | null = null
    private tLeftDown: trigger | null = null
    private tLeftUp: trigger | null = null
    /** The class of the monsters picked (Caster, MonsterTeleport...), and what they are called: any monster without */
    private pickedClassNames: string[] | undefined
    private pickedNoun: string

    constructor(maker: unit, kind: string, pickedClassNames?: string[], pickedNoun = 'monster') {
        super(maker, kind)
        this.pickedClassNames = pickedClassNames
        this.pickedNoun = pickedNoun

        this.tLeftDown = createEvent({
            events: [t => TriggerRegisterPlayerEvent(t, this.makerOwner, EVENT_PLAYER_MOUSE_DOWN)],
            actions: [() => this.onLeftDown()],
        })
        this.tLeftUp = createEvent({
            events: [t => TriggerRegisterPlayerEvent(t, this.makerOwner, EVENT_PLAYER_MOUSE_UP)],
            actions: [() => this.onLeftUp()],
        })
    }

    /** The monsters picked by a rectangle or a left click, at least one, sorted by id */
    protected abstract onMonstersSelected(monsters: Monster[]): void

    /** Whether the clicks pick monsters now: a subclass holding the ones picked keeps the clicks for itself */
    protected isSelecting(): boolean {
        return true
    }

    /** A right click: a corner of the rectangle. A subclass doing more with right clicks replaces it. */
    doActions = () => {
        if (this.doBaseActions() && this.isSelecting()) {
            this.selectionRightClick()
        }
    }

    /** A right click at orderX, orderY while picking: a corner of the rectangle */
    protected selectionRightClick = () => {
        if (!this.landmark) {
            this.escaper.destroyCancelledActions()
            this.cornerX = this.orderX
            this.cornerY = this.orderY
            this.landmark = new LandmarkForMake(this.escaper, this.orderX, this.orderY)
            return
        }

        this.removeLandmark()
        this.selectInRect(this.cornerX, this.cornerY, this.orderX, this.orderY)
    }

    private onLeftDown = () => {
        if (Natives.UBlzGetTriggerPlayerMouseButton() !== MOUSE_BUTTON_TYPE_LEFT) {
            return
        }

        const x = BlzGetTriggerPlayerMouseX()
        const y = BlzGetTriggerPlayerMouseY()
        // the cursor is not over the terrain (UI, minimap...)
        this.dragStart = this.isSelecting() && (x !== 0 || y !== 0) ? { x, y } : null
    }

    private onLeftUp = () => {
        if (Natives.UBlzGetTriggerPlayerMouseButton() !== MOUSE_BUTTON_TYPE_LEFT) {
            return
        }

        const start = this.dragStart
        this.dragStart = null
        if (!start || !this.isSelecting()) {
            return
        }

        this.selectHeroBack()

        const x = BlzGetTriggerPlayerMouseX()
        const y = BlzGetTriggerPlayerMouseY()
        if (x === 0 && y === 0) {
            return
        }

        // a drag replaces the corner set by a right click
        this.removeLandmark()

        if (Math.abs(x - start.x) < DRAG_MIN_DISTANCE && Math.abs(y - start.y) < DRAG_MIN_DISTANCE) {
            this.selectNear(x, y)
        } else {
            this.selectInRect(start.x, start.y, x, y)
        }
    }

    /** The game selected what the drag covered on the machine of the maker: its hero again, so that right clicks order it */
    private selectHeroBack = () => {
        if (this.maker && GetLocalPlayer() === this.makerOwner) {
            ClearSelection()
            SelectUnit(this.maker, true)
        }
    }

    /** The monster near x, y picked alone: false when there is none */
    protected selectNear = (x: number, y: number) => {
        const monster = this.escaper.getMakingLevel().monsters.getMonsterNear(x, y, this.pickedClassNames)
        if (!monster) {
            Text.erP(
                this.makerOwner,
                'no ' + this.pickedNoun + ' found near click location (max range: ' + MONSTER_NEAR_DIFF_MAX + ')'
            )
            return false
        }
        this.onMonstersSelected([monster])
        return true
    }

    /** The monsters in the rectangle picked: a subclass picking something else replaces it, as selectNear */
    protected selectInRect = (x1: number, y1: number, x2: number, y2: number) => {
        const classNames = this.pickedClassNames
        const monsters = this.escaper
            .getMakingLevel()
            .monsters.getMonstersInRect(x1, y1, x2, y2)
            .filter(monster => !classNames || classNames.includes(monster.constructor.name))
        if (monsters.length === 0) {
            Text.erP(this.makerOwner, 'no ' + this.pickedNoun + ' found in this rectangle')
            return
        }
        this.onMonstersSelected(monsters)
    }

    private removeLandmark = () => {
        this.landmark?.destroy()
        this.landmark = null
    }

    /** -cancel after the first corner: it is taken back */
    protected cancelCorner = () => {
        if (!this.landmark) {
            return false
        }
        this.removeLandmark()
        Text.mkP(this.makerOwner, 'first corner cancelled')
        return true
    }

    cancelLastAction = () => this.cancelCorner()

    destroy() {
        super.destroy()
        this.removeLandmark()
        this.tLeftDown && DestroyTrigger(this.tLeftDown)
        this.tLeftUp && DestroyTrigger(this.tLeftUp)
        this.tLeftDown = null
        this.tLeftUp = null
    }
}
