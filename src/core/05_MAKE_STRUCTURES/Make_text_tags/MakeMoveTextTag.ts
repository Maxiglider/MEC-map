import { createEvent } from '../../../Utils/mapUtils'
import { Text } from '../../01_libraries/Text'
import { LevelTextTag } from '../../04_STRUCTURES/TextTag/LevelTextTag'
import { Make } from '../Make/Make'
import { MakeTextTagChangeAction } from '../MakeLastActions/MakeTextTagAction'

/**
 * -setTextTagPosition: a first click picks a text tag, a second one moves it there; then the next one, until -stop.
 * -cancel between the two clicks puts it back.
 *
 * Between the two clicks, the text tag follows the mouse of the maker, seen by everybody: it is moved on every machine
 * alike, by the mouse of the maker as the game carries it to all of them while this event is listened to.
 */
export class MakeMoveTextTag extends Make {
    private target: LevelTextTag | null = null
    private tMouseMove: trigger | null = null

    constructor(maker: unit) {
        super(maker, 'textTagMove')
    }

    doActions = () => {
        if (super.doBaseActions()) {
            const level = this.escaper.getMakingLevel()

            if (!this.target) {
                this.target = level.textTags.getClicked(this.orderX, this.orderY)
                if (!this.target) {
                    Text.erP(this.makerOwner, 'no text tag clicked for your making level')
                    return
                }
                this.escaper.destroyCancelledActions()
                this.tMouseMove = createEvent({
                    events: [t => TriggerRegisterPlayerEvent(t, this.makerOwner, EVENT_PLAYER_MOUSE_MOVE)],
                    actions: [() => this.followMouse()],
                })
                Text.mkP(this.makerOwner, 'click where the text tag goes, -cancel to put it back')
                return
            }

            const target = this.target
            this.release()

            const before = target.getProps()
            const after = { ...before, x: this.orderX, y: this.orderY }
            target.setProps(after)
            this.escaper.newAction(new MakeTextTagChangeAction(level, target, before, after))
            Text.mkP(this.makerOwner, 'text tag moved: click the next text tag')
        }
    }

    private followMouse = () => {
        const x = BlzGetTriggerPlayerMouseX()
        const y = BlzGetTriggerPlayerMouseY()

        // the cursor is not over the terrain (UI, minimap...)
        if (this.target && (x !== 0 || y !== 0)) {
            this.target.showAt(x, y)
        }
    }

    /** The mouse let go of, and the text tag drawn back at its own point */
    private release = () => {
        this.tMouseMove && DestroyTrigger(this.tMouseMove)
        this.tMouseMove = null
        this.target?.refresh()
        this.target = null
    }

    cancelLastAction = () => {
        if (!this.target) {
            return false
        }
        this.release()
        Text.mkP(this.makerOwner, 'text tag unselected')
        return true
    }

    /** Stopped between the two clicks: the text tag stays where it was */
    destroy() {
        super.destroy()
        this.release()
    }
}
