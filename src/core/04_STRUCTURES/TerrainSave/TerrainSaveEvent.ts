import { MemoryHandler } from 'Utils/MemoryHandler'
import { getUdgLevels, udg_monsters } from '../../../../globals'
import { MecHook } from '../../API/MecHook'
import { ToggleEvent, ToggleEventCondition, ToggleEventPeriodicInterval } from '../Events/ToggleEvent'
import type { Level } from '../Level/Level'
import type { TerrainSave } from './TerrainSave'

export type TerrainSaveEventCondition = ToggleEventCondition

export type TerrainSaveEventAction = 'apply' | 'unapply'

// What to do, if anything, when the owning terrainSave's own level ends. 'stop' cancels any running delay/periodic
// timer without applying or unapplying. Only valid (and only ever fires) when there's a level to hook into:
// the terrainSave's own level if it's level-scoped, otherwise the condition's own level for a levelStart/levelEnd
// event - see getOnLvlEndLevel().
export type TerrainSaveEventOnLvlEnd = 'apply' | 'unapply' | 'stop'

export type TerrainSaveEventPeriodicInterval = ToggleEventPeriodicInterval

export class TerrainSaveEvent extends ToggleEvent {
    private static lastId = 0
    private static getNextId = (): number => ++TerrainSaveEvent.lastId

    private id: number
    terrainSave: TerrainSave
    action: TerrainSaveEventAction
    onLvlEnd?: TerrainSaveEventOnLvlEnd

    // Only set when onLvlEnd is defined - hooks into getOnLvlEndLevel()'s hooks_onEnd.
    private onLvlEndHookId: number | null = null

    constructor(
        terrainSave: TerrainSave,
        condition: TerrainSaveEventCondition,
        action: TerrainSaveEventAction,
        actionDelay?: number,
        periodicInterval?: TerrainSaveEventPeriodicInterval,
        duration?: number,
        onLvlEnd?: TerrainSaveEventOnLvlEnd,
        enabled = true,
        resetDelay?: number
    ) {
        super(condition, actionDelay, periodicInterval, duration, resetDelay, enabled)
        this.id = TerrainSaveEvent.getNextId()
        this.terrainSave = terrainSave
        this.action = action
        this.onLvlEnd = onLvlEnd
    }

    getId(): number {
        return this.id
    }

    protected performAction(): void {
        if (this.action === 'apply') {
            this.terrainSave.apply()
        } else {
            this.terrainSave.unapply()
        }
    }

    // The duration's revert: a monsterDeath event also brings its dead monster back to life, to be killed again
    protected performOppositeAction(): void {
        if (this.action === 'apply') {
            this.terrainSave.unapply()
        } else {
            this.terrainSave.apply()
        }

        if (this.condition.kind === 'monsterDeath') {
            udg_monsters[this.condition.monsterId]?.reviveIfDead()
        }
    }

    protected toggle(): void {
        if (this.terrainSave.isApplied()) {
            this.terrainSave.unapply()
        } else {
            this.terrainSave.apply()
        }
    }

    // action === 'unapply' leaves nothing applied, so it's free to fire again right away. action === 'apply' with
    // onLvlEnd === 'unapply' will still be reverted later at level end (fireOnLvlEnd clears `running` then) - stays
    // locked until that happens. action === 'apply' with no such mechanism left would apply and never get unapplied
    // again - stays locked forever instead. (onLvlEnd === 'unapply' used to be released here too: the touched mob
    // was hidden and shown again at once - Denmark Slide's circles of power, user's report, 2026-09-25)
    protected isTouchableAgainAfterFiring(): boolean {
        return this.action === 'unapply'
    }

    // Independently of the condition, onLvlEnd (if set) hooks into whichever level getOnLvlEndLevel() resolves to.
    register(): void {
        super.register()

        if (this.onLvlEnd !== undefined) {
            this.onLvlEndHookId = this.getOnLvlEndLevel()?.hooks_onEnd.new(() => this.fireOnLvlEnd()) ?? null
        }
    }

    unregister(): void {
        if (this.onLvlEndHookId !== null) {
            MecHook.destroy(this.onLvlEndHookId)
            this.onLvlEndHookId = null
        }

        super.unregister()
    }

    // The level whose hooks_onEnd onLvlEnd hooks into: the terrainSave's own level if it's level-scoped,
    // otherwise the condition's own level for a levelStart/levelEnd event - so onLvlEnd also works on a global
    // terrainSave as long as the event itself is tied to a specific level.
    getOnLvlEndLevel(): Level | null {
        const terrainSaveLevel = this.terrainSave.getLevel()
        if (terrainSaveLevel !== null) {
            return terrainSaveLevel
        }

        if (this.condition.kind === 'levelStart' || this.condition.kind === 'levelEnd') {
            return getUdgLevels().get(this.condition.levelNum)
        }

        return null
    }

    // Fires once when getOnLvlEndLevel() ends. 'stop' just cancels any running delay/periodic timer;
    // 'apply'/'unapply' additionally force that action, regardless of the event's own delay/period/duration state.
    private fireOnLvlEnd(): void {
        if (!this.isEnabled()) {
            return
        }

        this.stop()

        if (this.onLvlEnd === 'apply') {
            this.terrainSave.apply()
        } else if (this.onLvlEnd === 'unapply') {
            this.terrainSave.unapply()
        }
    }

    // hookId/timer are runtime-only, never persisted - reconstruction calls register() again instead.
    toJson = () => {
        const output = MemoryHandler.getEmptyObject<any>()

        output.id = this.id
        output.condition = this.condition
        output.action = this.action
        output.actionDelay = this.actionDelay
        output.periodicInterval = this.periodicInterval
        output.duration = this.duration
        output.resetDelay = this.resetDelay
        output.onLvlEnd = this.onLvlEnd
        output.enabled = this.isEnabled()

        return output
    }
}
