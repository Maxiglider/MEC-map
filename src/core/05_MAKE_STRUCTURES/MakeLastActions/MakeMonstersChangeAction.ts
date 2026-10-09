import { Text } from '../../01_libraries/Text'
import { Level } from '../../04_STRUCTURES/Level/Level'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { MakeAction } from './MakeAction'

/** A monster changed, and what it had before and after: its type, its period... */
export type MonsterChange<T> = { monster: Monster; before: T; after: T }

/**
 * Monsters changed together (-setUnitMonsterType, -setUnitTeleportPeriod...), for -cancel and -redo: apply gives each
 * one back what it had before, or again what it was given. what names the change in the messages.
 */
export class MakeMonstersChangeAction<T> extends MakeAction {
    private changes: MonsterChange<T>[]
    private apply: (this: void, monster: Monster, value: T) => void
    private what: string

    constructor(
        level: Level,
        changes: MonsterChange<T>[],
        apply: (this: void, monster: Monster, value: T) => void,
        what: string
    ) {
        super(level)
        this.changes = changes
        this.apply = apply
        this.what = what
    }

    destroy = () => {}

    private applyAll = (before: boolean) => {
        for (const change of this.changes) {
            !change.monster.isDeleted() && this.apply(change.monster, before ? change.before : change.after)
        }
    }

    cancel = (): boolean => {
        if (!this.isActionMadeB) {
            return false
        }
        this.applyAll(true)
        this.isActionMadeB = false
        this.owner && Text.mkP(this.owner.getPlayer(), this.what + ' cancelled')
        return true
    }

    redo = (): boolean => {
        if (this.isActionMadeB) {
            return false
        }
        this.applyAll(false)
        this.isActionMadeB = true
        this.owner && Text.mkP(this.owner.getPlayer(), this.what + ' redone')
        return true
    }
}
