import { Text } from '../../01_libraries/Text'
import { LevelTextTag } from '../../04_STRUCTURES/TextTag/LevelTextTag'
import { Make } from '../Make/Make'
import { MakeTextTagAction } from '../MakeLastActions/MakeTextTagAction'

/** -copyPasteTextTag: a first click picks a text tag, a second one writes a copy of it there; then the next one, until -stop */
export class MakeCopyPasteTextTag extends Make {
    private source: LevelTextTag | null = null

    constructor(maker: unit) {
        super(maker, 'textTagCopyPaste')
    }

    doActions = () => {
        if (super.doBaseActions()) {
            const level = this.escaper.getMakingLevel()

            if (!this.source) {
                this.source = level.textTags.getClicked(this.orderX, this.orderY)
                if (!this.source) {
                    Text.erP(this.makerOwner, 'no text tag clicked for your making level')
                    return
                }
                Text.mkP(this.makerOwner, 'click where the copy goes')
                return
            }

            const copy = new LevelTextTag(
                this.orderX,
                this.orderY,
                this.source.text,
                this.source.colorId,
                this.source.size
            )
            level.textTags.new(copy, level.isActivated())
            this.escaper.newAction(new MakeTextTagAction(level, copy, 'creation'))
            this.source = null
            Text.mkP(this.makerOwner, 'text tag copied: click the next text tag to copy')
        }
    }
}
