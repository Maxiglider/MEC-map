import { Text } from '../../01_libraries/Text'
import { MONSTER_NEAR_DIFF_MAX } from '../../04_STRUCTURES/Monster/MonsterArray'
import { MakeSelectMonsters } from '../Make/MakeSelectMonsters'
import { MakeHeroStartsAction, snapshotHeroStarts } from '../MakeLastActions/MakeHeroStartsAction'
import { HeroStartMarkers } from './HeroStartMarkers'

/**
 * -placeHeroesForStart del: the start positions of the making level picked as -deleteMonster picks monsters - a left
 * click for one, a left drag or two right clicks for a rectangle - are deleted, the following ones renumbered. Until
 * -stop, which takes the fake heroes showing the positions out of the game.
 *
 * The picking of MakeSelectMonsters, given the positions rather than monsters.
 */
export class MakeHeroStartsDelete extends MakeSelectMonsters {
    private markers: HeroStartMarkers

    constructor(maker: unit) {
        super(maker, 'heroStartsDelete', undefined, 'start position')
        this.markers = new HeroStartMarkers(this.escaper.getMakingLevel())
    }

    /** The positions of the level changed (-placeHeroesForStart delAll...): shown again */
    refreshMarkers = () => this.markers.refresh()

    protected onMonstersSelected() {}

    /** The nearest position to x, y within MONSTER_NEAR_DIFF_MAX: false when there is none */
    protected selectNear = (x: number, y: number) => {
        const starts = this.markers.getLevel().heroStarts.getAll()
        let nearest = -1
        let nearestDistance = MONSTER_NEAR_DIFF_MAX * MONSTER_NEAR_DIFF_MAX

        for (let i = 0; i < starts.length; i++) {
            const dx = starts[i].x - x
            const dy = starts[i].y - y
            const distance = dx * dx + dy * dy

            if (distance <= nearestDistance) {
                nearest = i
                nearestDistance = distance
            }
        }

        if (nearest === -1) {
            Text.erP(
                this.makerOwner,
                'no start position found near click location (max range: ' + MONSTER_NEAR_DIFF_MAX + ')'
            )
            return false
        }

        this.deleteIndexes([nearest])
        return true
    }

    protected selectInRect = (x1: number, y1: number, x2: number, y2: number) => {
        const starts = this.markers.getLevel().heroStarts.getAll()
        const indexes: number[] = []

        for (let i = 0; i < starts.length; i++) {
            const start = starts[i]

            if (
                start.x >= RMinBJ(x1, x2) &&
                start.x <= RMaxBJ(x1, x2) &&
                start.y >= RMinBJ(y1, y2) &&
                start.y <= RMaxBJ(y1, y2)
            ) {
                indexes.push(i)
            }
        }

        if (indexes.length === 0) {
            Text.erP(this.makerOwner, 'no start position found in this rectangle')
            return
        }

        this.deleteIndexes(indexes)
    }

    private deleteIndexes = (indexes: number[]) => {
        const level = this.markers.getLevel()
        const heroStarts = level.heroStarts
        const before = snapshotHeroStarts(level)

        heroStarts.removeIndexes(indexes)
        this.markers.refresh()
        this.escaper.newAction(
            new MakeHeroStartsAction([{ level, before, after: snapshotHeroStarts(level) }], 'start position deleting')
        )
        Text.mkP(
            this.makerOwner,
            indexes.length +
                (indexes.length > 1 ? ' start positions removed, ' : ' start position removed, ') +
                heroStarts.count() +
                ' left'
        )
    }

    destroy() {
        super.destroy()
        this.markers.destroy()
    }
}
