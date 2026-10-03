import { Text } from '../../01_libraries/Text'
import { LevelTextTag } from '../../04_STRUCTURES/TextTag/LevelTextTag'
import { Make } from '../Make/Make'
import { MakeTextTagChangeAction } from '../MakeLastActions/MakeTextTagAction'

/** -setTextTagPosition: a first click picks a text tag, a second one moves it there; then the next one, until -stop */
export class MakeMoveTextTag extends Make {
    private target: LevelTextTag | null = null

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
                Text.mkP(this.makerOwner, 'click where the text tag goes')
                return
            }

            const before = this.target.getProps()
            const after = { ...before, x: this.orderX, y: this.orderY }
            this.target.setProps(after)
            this.escaper.newAction(new MakeTextTagChangeAction(level, this.target, before, after))
            this.target = null
            Text.mkP(this.makerOwner, 'text tag moved: click the next text tag')
        }
    }
}
