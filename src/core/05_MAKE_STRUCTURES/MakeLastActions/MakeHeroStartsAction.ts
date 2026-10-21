import { getUdgEscapers } from '../../../../globals'
import { Text } from '../../01_libraries/Text'
import type { Level } from '../../04_STRUCTURES/Level/Level'
import type { HeroStart } from '../../04_STRUCTURES/Level/LevelHeroStarts'
import { MakeAction } from './MakeAction'

/** The start positions of a level before and after a change of -placeHeroesForStart */
export type HeroStartsChange = { level: Level; before: HeroStart[]; after: HeroStart[] }

/** The start positions of the level, as they are now: a copy, which later changes leave alone */
export const snapshotHeroStarts = (level: Level) => [...level.heroStarts.getAll()]

/** The fake heroes of -placeHeroesForStart shown again by whoever is placing or deleting start positions */
export const refreshAllHeroStartMarkers = () => {
    for (const [_, escaper] of pairs(getUdgEscapers().getAll())) {
        escaper.refreshHeroStartMarkers()
    }
}

/**
 * A change of -placeHeroesForStart - positions placed, deleted, all of a level's or of every level's deleted - undone
 * by giving each level touched its positions as they were before, redone by giving it them as they were after
 */
export class MakeHeroStartsAction extends MakeAction {
    private changes: HeroStartsChange[]
    /** What was done, for the messages: "start position placing"... */
    private label: string

    constructor(changes: HeroStartsChange[], label: string) {
        // a change of every level is not forgotten with one of them
        super(changes.length === 1 ? changes[0].level : undefined)
        this.changes = changes
        this.label = label
    }

    destroy = () => {}

    cancel = (): boolean => {
        if (!this.isActionMadeB) {
            return false
        }

        for (const change of this.changes) {
            change.level.heroStarts.setAll(change.before)
        }

        refreshAllHeroStartMarkers()
        this.isActionMadeB = false
        this.owner && Text.mkP(this.owner.getPlayer(), this.label + ' cancelled')

        return true
    }

    redo = (): boolean => {
        if (this.isActionMadeB) {
            return false
        }

        for (const change of this.changes) {
            change.level.heroStarts.setAll(change.after)
        }

        refreshAllHeroStartMarkers()
        this.isActionMadeB = true
        this.owner && Text.mkP(this.owner.getPlayer(), this.label + ' redone')

        return true
    }
}
