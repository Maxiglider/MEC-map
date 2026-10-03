import { Text } from '../../01_libraries/Text'
import { LevelTextTagProps } from '../../04_STRUCTURES/TextTag/LevelTextTag'
import { Make } from '../Make/Make'
import { MakeTextTagChangeAction } from '../MakeLastActions/MakeTextTagAction'

/** -setTextTagText, -setTextTagColor, -setTextTagSize: a click on a text tag changes it, until -stop */
export class MakeChangeTextTag extends Make {
    private change: Partial<LevelTextTagProps>

    constructor(maker: unit, change: Partial<LevelTextTagProps>) {
        super(maker, 'textTagChange')
        this.change = change
    }

    doActions = () => {
        if (super.doBaseActions()) {
            const level = this.escaper.getMakingLevel()
            const textTag = level.textTags.getClicked(this.orderX, this.orderY)
            if (!textTag) {
                Text.erP(this.makerOwner, 'no text tag clicked for your making level')
                return
            }
            const before = textTag.getProps()
            const after: LevelTextTagProps = {
                x: before.x,
                y: before.y,
                text: this.change.text ?? before.text,
                colorId: this.change.colorId ?? before.colorId,
                size: this.change.size ?? before.size,
            }
            textTag.setProps(after)
            this.escaper.newAction(new MakeTextTagChangeAction(level, textTag, before, after))
            Text.mkP(this.makerOwner, 'text tag changed')
        }
    }
}
