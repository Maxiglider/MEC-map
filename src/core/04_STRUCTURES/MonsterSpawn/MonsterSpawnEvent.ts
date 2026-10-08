import { MemoryHandler } from 'Utils/MemoryHandler'
import { ToggleEvent, ToggleEventCondition, ToggleEventPeriodicInterval } from '../Events/ToggleEvent'
import type { MonsterSpawn } from './MonsterSpawn'

export type MonsterSpawnEventAction = 'resume' | 'pause'

/**
 * Pauses or resumes a monster spawn when its condition happens, as a terrain save event applies or unapplies its
 * terrain save - action delay, period, duration and reset delay alike. No onLvlEnd: a spawn stops when its level ends, and its events
 * with it (stop()), so a cycle never runs on into another level.
 */
export class MonsterSpawnEvent extends ToggleEvent {
    private static lastId = 0
    private static getNextId = (): number => ++MonsterSpawnEvent.lastId

    private id: number
    monsterSpawn: MonsterSpawn
    action: MonsterSpawnEventAction

    constructor(
        monsterSpawn: MonsterSpawn,
        condition: ToggleEventCondition,
        action: MonsterSpawnEventAction,
        actionDelay?: number,
        periodicInterval?: ToggleEventPeriodicInterval,
        duration?: number,
        resetDelay?: number,
        enabled = true
    ) {
        super(condition, actionDelay, periodicInterval, duration, resetDelay, enabled)
        this.id = MonsterSpawnEvent.getNextId()
        this.monsterSpawn = monsterSpawn
        this.action = action
    }

    getId(): number {
        return this.id
    }

    protected performAction(): void {
        this.action === 'pause' ? this.monsterSpawn.pause() : this.monsterSpawn.resume()
    }

    protected performOppositeAction(): void {
        this.action === 'pause' ? this.monsterSpawn.resume() : this.monsterSpawn.pause()
    }

    protected toggle(): void {
        this.monsterSpawn.isPaused() ? this.monsterSpawn.resume() : this.monsterSpawn.pause()
    }

    // Pausing or resuming it again does nothing: the touched monster stays used until the spawn's level ends, or
    // until duration reverts the action (and resetDelay is waited)
    protected isTouchableAgainAfterFiring(): boolean {
        return false
    }

    // Only while its spawn runs: a levelEnd of its own level comes once it stopped, and would start a cycle nothing
    // stops. A spawn kept alive for the next level (keepAliveForNextLevel) still runs at its level's end.
    protected canFire(): boolean {
        return this.monsterSpawn.isActive()
    }

    toJson = () => {
        const output = MemoryHandler.getEmptyObject<any>()

        output.id = this.id
        output.condition = this.condition
        output.action = this.action
        output.actionDelay = this.actionDelay
        output.periodicInterval = this.periodicInterval
        output.duration = this.duration
        output.resetDelay = this.resetDelay
        output.enabled = this.isEnabled()

        return output
    }
}
