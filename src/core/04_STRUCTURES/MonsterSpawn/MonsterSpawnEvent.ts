import { MemoryHandler } from 'Utils/MemoryHandler'
import { ToggleEvent, ToggleEventCondition, ToggleEventPeriodicInterval } from '../Events/ToggleEvent'
import type { MonsterSpawn } from './MonsterSpawn'

export type MonsterSpawnEventAction = 'resume' | 'pause'

/**
 * Pauses or resumes a monster spawn when its condition happens, as a terrain save event applies or unapplies its
 * terrain save - delay, period and duration alike. No onLvlEnd: a spawn stops when its level ends, and its events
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
        delay?: number,
        periodicInterval?: ToggleEventPeriodicInterval,
        duration?: number,
        enabled = true
    ) {
        super(condition, delay, periodicInterval, duration, enabled)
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

    // Pausing or resuming it again does nothing: the touched monster stays used until the spawn's level ends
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
        output.delay = this.delay
        output.periodicInterval = this.periodicInterval
        output.duration = this.duration
        output.enabled = this.isEnabled()

        return output
    }
}
