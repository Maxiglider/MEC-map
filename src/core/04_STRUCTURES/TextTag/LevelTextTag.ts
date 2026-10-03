import { MemoryHandler } from 'Utils/MemoryHandler'
import { udg_colorCode } from '../../01_libraries/Init_colorCodes'
import { Natives } from '../../wc3_natives_unsecured/Natives'
import type { Level } from '../Level/Level'

export const TEXT_TAG_DEFAULT_SIZE = 10
export const TEXT_TAG_MIN_SIZE = 1
export const TEXT_TAG_MAX_SIZE = 50

/** The estimated width of a character and height of a line per point of font size, in world units */
const CHAR_WIDTH_PER_SIZE = 1.1
const LINE_HEIGHT_PER_SIZE = 4.8
/** How far around its text a text tag can still be clicked */
const CLICK_MARGIN = 32

let lastInstanceId = -1

/** What can be changed of a text tag, kept by the actions to be cancelled and redone */
export type LevelTextTagProps = { x: number; y: number; text: string; colorId: number; size: number }

/**
 * A text written on the ground of a level (-createTextTag), seen by every player while the level is active.
 *
 * Its point is the middle of its text: a text tag being drawn from its bottom left end, the text is placed from an
 * estimate of its width and height, close enough to read as centered. The text tag is made the same on every machine.
 */
export class LevelTextTag {
    private id: number
    x: number
    y: number
    text: string
    /** A player color, or -1 for the default white */
    colorId: number
    size: number
    level?: Level
    private textTag?: texttag

    constructor(x: number, y: number, text: string, colorId = -1, size = TEXT_TAG_DEFAULT_SIZE) {
        this.x = x
        this.y = y
        this.text = text
        this.colorId = colorId
        this.size = size
        this.id = ++lastInstanceId
    }

    getId = () => this.id

    private halfWidth = () => (StringLength(this.text) * CHAR_WIDTH_PER_SIZE * this.size) / 2

    private halfHeight = () => (LINE_HEIGHT_PER_SIZE * this.size) / 2

    getProps = (): LevelTextTagProps => ({
        x: this.x,
        y: this.y,
        text: this.text,
        colorId: this.colorId,
        size: this.size,
    })

    setProps = (props: LevelTextTagProps) => {
        this.x = props.x
        this.y = props.y
        this.text = props.text
        this.colorId = props.colorId
        this.size = props.size
        this.refresh()
    }

    isOnMap = () => !!this.textTag

    create = () => {
        if (!this.textTag) {
            this.textTag = Natives.UCreateTextTag()
            SetTextTagPermanent(this.textTag, true)
            SetTextTagVisibility(this.textTag, true)
        }
        this.refresh()
    }

    /** Writes the text, its color and size where it stands, if it is on the map */
    refresh = () => {
        if (!this.textTag) {
            return
        }
        const text = this.colorId >= 0 ? udg_colorCode[this.colorId] + this.text + '|r' : this.text
        SetTextTagTextBJ(this.textTag, text, this.size)
        this.showAt(this.x, this.y)
    }

    /** Drawn with its middle at x, y for now, its own point left as it is (-setTextTagPosition, following the mouse) */
    showAt = (x: number, y: number) => {
        this.textTag && SetTextTagPos(this.textTag, x - this.halfWidth(), y - this.halfHeight(), 0)
    }

    remove = () => {
        if (this.textTag) {
            DestroyTextTag(this.textTag)
            this.textTag = undefined
        }
    }

    /** Off the map and its level, for good */
    destroy = () => {
        this.remove()
        this.level?.textTags.removeTextTag(this.id)
    }

    /** Whether a point is on the text, or close enough to it, to be the one clicked */
    isClickedAt = (x: number, y: number) =>
        RAbsBJ(x - this.x) <= this.halfWidth() + CLICK_MARGIN && RAbsBJ(y - this.y) <= this.halfHeight() + CLICK_MARGIN

    distanceTo = (x: number, y: number) => SquareRoot((x - this.x) * (x - this.x) + (y - this.y) * (y - this.y))

    toJson = () => {
        const output = MemoryHandler.getEmptyObject<any>()

        output['x'] = R2I(this.x)
        output['y'] = R2I(this.y)
        output['text'] = this.text
        if (this.colorId >= 0) {
            output['colorId'] = this.colorId
        }
        if (this.size !== TEXT_TAG_DEFAULT_SIZE) {
            output['size'] = this.size
        }

        return output
    }
}
