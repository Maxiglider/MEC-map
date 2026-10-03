import { Text } from '../../01_libraries/Text'
import { Make } from '../Make/Make'
import { MakeTextTagAction, takeOffTextTag } from '../MakeLastActions/MakeTextTagAction'

/** -deleteTextTag: a click on a text tag deletes it, until -stop */
export class MakeDeleteTextTag extends Make {
    constructor(maker: unit) {
        super(maker, 'textTagDelete')
    }

    doActions = () => {
        if (super.doBaseActions()) {
            const level = this.escaper.getMakingLevel()
            const textTag = level.textTags.getClicked(this.orderX, this.orderY)
            if (!textTag) {
                Text.erP(this.makerOwner, 'no text tag clicked for your making level')
                return
            }
            takeOffTextTag(level, textTag)
            this.escaper.newAction(new MakeTextTagAction(level, textTag, 'deleting'))
            Text.mkP(this.makerOwner, 'text tag deleted')
        }
    }
}
