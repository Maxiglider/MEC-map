import { Text } from '../../01_libraries/Text'
import { LevelTextTag } from '../../04_STRUCTURES/TextTag/LevelTextTag'
import { Make } from '../Make/Make'
import { MakeTextTagAction } from '../MakeLastActions/MakeTextTagAction'

/** -createTextTag: each click writes the text there, until -stop */
export class MakeTextTag extends Make {
    private text: string

    constructor(maker: unit, text: string) {
        super(maker, 'textTagCreate')
        this.text = text
    }

    doActions = () => {
        if (super.doBaseActions()) {
            const level = this.escaper.getMakingLevel()
            const textTag = new LevelTextTag(this.orderX, this.orderY, this.text)
            level.textTags.new(textTag, level.isActivated())
            this.escaper.newAction(new MakeTextTagAction(level, textTag, 'creation'))
            Text.mkP(this.makerOwner, 'text tag created')
        }
    }
}
