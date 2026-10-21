import { Constants } from 'core/01_libraries/Constants'
import { getUdgEscapers } from '../../../../globals'

/** How many start positions a level may have: one per player at most */
export const MAX_HERO_STARTS = 24

export type HeroStart = { x: number; y: number; facing: number }

/**
 * The start positions of a level placed with -placeHeroesForStart: where a hero appears and the way it faces when it
 * is taken to the start of the level, instead of a random point of its start rect.
 *
 * Only at the game start (the first level) and at a level transition, not at a revival: the positions are drawn there,
 * each one given to a player drawn at random, as many players as there are positions, the others starting as usual.
 * Drawn with the random generator every machine shares, from synced state only: the same on all of them.
 */
export class LevelHeroStarts {
    private starts: HeroStart[] = []
    /** The position drawn for each escaper id, or false: the start rect */
    private drawn: (HeroStart | false)[] = []
    private isDrawn = false

    getAll = () => this.starts

    count = () => this.starts.length

    /** False when the level has its MAX_HERO_STARTS already */
    add = (start: HeroStart) => {
        if (this.starts.length >= MAX_HERO_STARTS) {
            return false
        }

        this.starts.push(start)
        this.isDrawn = false
        return true
    }

    /** The positions of these indexes go, the following ones taking their place */
    removeIndexes = (indexes: number[]) => {
        const isRemoved: { [index: number]: boolean | undefined } = {}

        for (const index of indexes) {
            isRemoved[index] = true
        }

        this.starts = this.starts.filter((_, index) => !isRemoved[index])
        this.isDrawn = false
    }

    /** These positions instead of the ones it has, copied: -cancel and -redo of -placeHeroesForStart */
    setAll = (starts: HeroStart[]) => {
        this.starts = [...starts]
        this.isDrawn = false
    }

    removeAll = () => {
        this.starts = []
        this.isDrawn = false
    }

    /**
     * Each position given to a player drawn at random, the others to the start rect. Not to the secondary heroes of the
     * double heroes, which start as usual.
     */
    draw = () => {
        const escaperIds: number[] = []

        for (let i = 0; i < Constants.NB_ESCAPERS; i++) {
            this.drawn[i] = false
            i < Constants.NB_PLAYERS_MAX && getUdgEscapers().get(i) && escaperIds.push(i)
        }

        const starts = [...this.starts]
        shuffle(escaperIds)
        shuffle(starts)

        for (let k = 0; k < escaperIds.length && k < starts.length; k++) {
            this.drawn[escaperIds[k]] = starts[k]
        }

        this.isDrawn = true
    }

    /** Where the escaper starts in this level, undefined for its start rect: drawn first if it was not since a change */
    getOf = (escaperId: number): HeroStart | undefined => {
        if (this.starts.length === 0) {
            return undefined
        }

        if (!this.isDrawn) {
            this.draw()
        }

        return this.drawn[escaperId] || undefined
    }

    /** [x, y, facing] for each position, undefined for none */
    toJson = () => (this.starts.length > 0 ? this.starts.map(start => [start.x, start.y, start.facing]) : undefined)

    newFromJson = (json: number[][]) => {
        this.starts = []

        for (const start of json) {
            this.starts.length < MAX_HERO_STARTS && this.starts.push({ x: start[0], y: start[1], facing: start[2] })
        }

        this.isDrawn = false
    }
}

/** In place, with the random generator every machine shares */
const shuffle = <T>(array: T[]) => {
    for (let i = array.length - 1; i > 0; i--) {
        const j = GetRandomInt(0, i)
        const tmp = array[i]
        array[i] = array[j]
        array[j] = tmp
    }
}
