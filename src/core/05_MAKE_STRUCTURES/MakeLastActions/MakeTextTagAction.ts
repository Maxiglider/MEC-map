import { Text } from '../../01_libraries/Text'
import { Level } from '../../04_STRUCTURES/Level/Level'
import { LevelTextTag, LevelTextTagProps } from '../../04_STRUCTURES/TextTag/LevelTextTag'
import { MakeAction } from './MakeAction'

/** Off its level and the map, kept to be put back */
export const takeOffTextTag = (level: Level, textTag: LevelTextTag) => {
    textTag.remove()
    level.textTags.removeTextTag(textTag.getId())
}

export const putBackTextTag = (level: Level, textTag: LevelTextTag) => {
    level.textTags.new(textTag, level.isActivated())
}

/** The creation (-createTextTag) or the deletion (-deleteTextTag) of a text tag, for -cancel and -redo */
export class MakeTextTagAction extends MakeAction {
    private textTag: LevelTextTag
    private kind: 'creation' | 'deleting'

    constructor(level: Level, textTag: LevelTextTag, kind: 'creation' | 'deleting') {
        super(level)
        this.textTag = textTag
        this.kind = kind
    }

    /** Forgotten while the text tag is off its level: it is gone for good */
    destroy = () => {
        if (this.isActionMadeB === (this.kind === 'deleting')) {
            this.textTag.destroy()
        }
    }

    private apply = (made: boolean) => {
        if (!this.level) {
            return
        }
        made === (this.kind === 'creation')
            ? putBackTextTag(this.level, this.textTag)
            : takeOffTextTag(this.level, this.textTag)
    }

    cancel = (): boolean => {
        if (!this.isActionMadeB || !this.level) {
            return false
        }
        this.apply(false)
        this.isActionMadeB = false
        this.owner && Text.mkP(this.owner.getPlayer(), `text tag ${this.kind} cancelled`)
        return true
    }

    redo = (): boolean => {
        if (this.isActionMadeB || !this.level) {
            return false
        }
        this.apply(true)
        this.isActionMadeB = true
        this.owner && Text.mkP(this.owner.getPlayer(), `text tag ${this.kind} redone`)
        return true
    }
}

/** A change of a text tag's text, color, size or position, for -cancel and -redo */
export class MakeTextTagChangeAction extends MakeAction {
    private textTag: LevelTextTag
    private before: LevelTextTagProps
    private after: LevelTextTagProps

    constructor(level: Level, textTag: LevelTextTag, before: LevelTextTagProps, after: LevelTextTagProps) {
        super(level)
        this.textTag = textTag
        this.before = before
        this.after = after
    }

    destroy = () => {}

    cancel = (): boolean => {
        if (!this.isActionMadeB) {
            return false
        }
        this.textTag.setProps(this.before)
        this.isActionMadeB = false
        this.owner && Text.mkP(this.owner.getPlayer(), 'text tag change cancelled')
        return true
    }

    redo = (): boolean => {
        if (this.isActionMadeB) {
            return false
        }
        this.textTag.setProps(this.after)
        this.isActionMadeB = true
        this.owner && Text.mkP(this.owner.getPlayer(), 'text tag change redone')
        return true
    }
}
