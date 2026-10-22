import { globals } from '../../../../globals'
import { Constants } from '../../01_libraries/Constants'
import { Text } from '../../01_libraries/Text'
import { MAX_HERO_STARTS } from '../../04_STRUCTURES/Level/LevelHeroStarts'
import { Make } from '../Make/Make'
import { MakeHeroStartsAction, snapshotHeroStarts } from '../MakeLastActions/MakeHeroStartsAction'
import { MonsterCreationGhost } from '../Make_create_monsters/MonsterCreationGhost'
import { ghostModelOfUnitType } from '../Make_move_monsters/MonsterGhost'
import { HeroStartMarkers } from './HeroStartMarkers'

/**
 * -placeHeroesForStart add: start positions for the making level, after the ones it has, as -createMonsterImmobile
 * makes monsters without an angle: a right click places a hero where the maker clicks, facing a way drawn at random -
 * drawn before the click, so that the ghost of the hero under the mouse faces it. With shift held, the ghost faces the
 * cursor: that way is the one of every hero placed next. Until -stop, which takes the fake heroes showing the positions
 * out of the game.
 */
export class MakeHeroStartsAdd extends Make {
    private markers: HeroStartMarkers
    /** -1: a way drawn at random for each position, until shift turns the ghost */
    private facingAngle = -1
    /** The way the next hero will face, on every machine alike */
    private nextFacing: number
    private ghost: MonsterCreationGhost

    constructor(maker: unit) {
        super(maker, 'heroStartsAdd')

        this.markers = new HeroStartMarkers(this.escaper.getMakingLevel())
        this.nextFacing = this.drawNextFacing()
        this.ghost = new MonsterCreationGhost(
            this.escaper,
            // as big as the heroes are
            ghostModelOfUnitType(Constants.HERO_TYPE_ID, globals.customHeroBaseScale),
            (x, y) => ({ x, y, facing: this.nextFacing }),
            facing => {
                this.facingAngle = facing
                this.nextFacing = facing
            }
        )
    }

    private drawNextFacing = () => (this.facingAngle === -1 ? GetRandomDirectionDeg() : this.facingAngle)

    /** The positions of the level changed (-placeHeroesForStart delAll...): shown again */
    refreshMarkers = () => this.markers.refresh()

    doActions = () => {
        if (!this.doBaseActions()) {
            return
        }

        // where its ghost stands, the cursor gone elsewhere if shift turned it
        const clickPoint = this.ghost.getClickPoint(this.orderX, this.orderY)
        this.orderX = clickPoint.x
        this.orderY = clickPoint.y

        const level = this.markers.getLevel()
        const heroStarts = level.heroStarts
        const before = snapshotHeroStarts(level)

        if (!heroStarts.add({ x: this.orderX, y: this.orderY, facing: this.nextFacing })) {
            Text.erP(this.makerOwner, 'this level has its ' + MAX_HERO_STARTS + ' start positions already')
            return
        }

        this.markers.refresh()
        this.escaper.newAction(
            new MakeHeroStartsAction([{ level, before, after: snapshotHeroStarts(level) }], 'start position placing')
        )
        Text.mkP(this.makerOwner, 'start position ' + heroStarts.count() + '/' + MAX_HERO_STARTS + ' placed')

        // the next one's, which its ghost faces at once
        this.nextFacing = this.drawNextFacing()
        this.ghost.setFacing(this.nextFacing)
    }

    destroy() {
        super.destroy()
        this.ghost.destroy()
        this.markers.destroy()
    }
}
