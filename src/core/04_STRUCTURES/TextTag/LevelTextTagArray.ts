import type { Level } from '../Level/Level'
import { LevelTextTag, TEXT_TAG_DEFAULT_SIZE } from './LevelTextTag'

/** The text tags of a level, by id */
export class LevelTextTagArray {
    private level: Level
    private data: { [id: number]: LevelTextTag } = {}

    constructor(level: Level) {
        this.level = level
    }

    /** In id order, the same on every machine */
    getAll = (): LevelTextTag[] => {
        const all: LevelTextTag[] = []
        for (const [_, textTag] of pairs(this.data)) {
            all.push(textTag)
        }
        return all.sort((a, b) => a.getId() - b.getId())
    }

    count = () => this.getAll().length

    new = (textTag: LevelTextTag, create: boolean) => {
        this.data[textTag.getId()] = textTag
        textTag.level = this.level
        create && textTag.create()
    }

    removeTextTag = (id: number) => {
        delete this.data[id]
    }

    /** The text tag clicked at a point: the nearest one whose text is there */
    getClicked = (x: number, y: number): LevelTextTag | null => {
        let nearest: LevelTextTag | null = null
        for (const textTag of this.getAll()) {
            if (textTag.isClickedAt(x, y) && (!nearest || textTag.distanceTo(x, y) < nearest.distanceTo(x, y))) {
                nearest = textTag
            }
        }
        return nearest
    }

    activate = (activ: boolean) => {
        for (const textTag of this.getAll()) {
            activ ? textTag.create() : textTag.remove()
        }
    }

    destroy = () => {
        for (const textTag of this.getAll()) {
            textTag.remove()
        }
        this.data = {}
    }

    toJson = () => this.getAll().map(textTag => textTag.toJson())

    newFromJson = (json: { [x: string]: any }[]) => {
        for (const t of json) {
            this.new(new LevelTextTag(t.x, t.y, t.text, t.colorId ?? -1, t.size ?? TEXT_TAG_DEFAULT_SIZE), false)
        }
    }
}
