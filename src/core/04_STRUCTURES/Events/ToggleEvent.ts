import { Timer } from 'w3ts'
import { getUdgLevels, globals, udg_monsters } from '../../../../globals'
import { createTimer } from '../../../Utils/mapUtils'
import { MecHook } from '../../API/MecHook'

export type ToggleEventCondition =
    | { kind: 'levelStart' | 'levelEnd'; levelNum: number }
    | { kind: 'monsterTouch' | 'monsterDeath'; monsterId: number }

// A plain number N is shorthand for { time1: N / 2, time2: N / 2 } (a symmetric toggle). time1 is how long the
// "opposite of action" state lasts (e.g. unapplied, if action === 'apply') before switching to the
// action-matching state, time2 is how long the action-matching state (e.g. applied) lasts before switching back.
export type ToggleEventPeriodicInterval = number | { time1: number; time2: number }

/**
 * An event switching something between two states - a terrain save applied or not (TerrainSaveEvent), a monster spawn
 * running or paused (MonsterSpawnEvent) - when its condition happens: after a delay, toggling it periodically, or
 * reverting it once a duration later, a touched monster usable again a reset delay after that. A subclass says what its action and the opposite one do.
 */
export abstract class ToggleEvent {
    condition: ToggleEventCondition
    // Seconds between the condition and the action
    actionDelay?: number
    periodicInterval?: ToggleEventPeriodicInterval
    // Seconds after the (first) fire to automatically perform the opposite action once, independently of period.
    duration?: number
    // Seconds a monsterTouch event stays locked, its monster transparent, after duration reverted its action: the
    // touched monster usable again only then. Only with monsterTouch and duration, the commands make sure.
    resetDelay?: number

    private hookId: number | null = null
    // Only used for the one-shot wait before fire()'s initial action (the `actionDelay` field).
    private timer: Timer | null = null
    // Separate from `timer`: duration's revert fires once, independently, alongside a periodic loop, so it
    // can't share the same slot as the delay/periodic timer without the two clobbering each other.
    private durationTimer: Timer | null = null
    // The wait of resetDelay, between duration's revert and the event released
    private resetTimer: Timer | null = null
    // The periodic toggle is two periodic timers sharing the same interval (time1 + time2), one delayed by
    // time1 relative to the other via a third one-shot timer - see startPeriodic(). Both timers just call
    // toggle() (state-flip, not a fixed direction), so their interleaved firings naturally produce
    // an alternating time1/time2 cadence without needing to track which state each one is "supposed" to reach.
    private periodicTimerA: Timer | null = null
    private periodicTimerB: Timer | null = null
    private periodicDelayTimer: Timer | null = null
    // True from fire() until the event's cycle has fully played out (the delayed action has fired and there's
    // no periodic loop or pending duration revert left) - a repeat trigger (e.g. touching the same monster
    // again) while true is ignored instead of restarting/interrupting the cycle. Cleared by performDurationRevert
    // and stop(), the two ways a periodic/pending cycle can conclusively end.
    private running = false
    // While false, fire() is a no-op - toggled via enable()/disable(), not persisted-optional
    // (defaults true so events saved before this field existed stay enabled).
    private enabled = true

    constructor(
        condition: ToggleEventCondition,
        actionDelay?: number,
        periodicInterval?: ToggleEventPeriodicInterval,
        duration?: number,
        resetDelay?: number,
        enabled = true
    ) {
        this.condition = condition
        this.actionDelay = actionDelay
        this.periodicInterval = periodicInterval
        this.duration = duration
        this.resetDelay = resetDelay
        this.enabled = enabled
    }

    abstract getId(): number

    /** What the event does when it fires */
    protected abstract performAction(): void

    /** What undoes it: the duration's revert */
    protected abstract performOppositeAction(): void

    /** Each beat of the period: the state flipped, whichever it is */
    protected abstract toggle(): void

    /**
     * Whether a monsterTouch event fired once, with no period nor duration left to wait on, can be touched again at
     * once rather than stay locked - its touched monster transparent - until stop()
     */
    protected abstract isTouchableAgainAfterFiring(): boolean

    /** Whether the condition happening does anything now */
    protected canFire(): boolean {
        return true
    }

    isEnabled(): boolean {
        return this.enabled
    }

    // Freezes the event in its current state: cancels any running delay/periodic/duration timer (and clears the
    // monsterTouch "running" transparency tint) without performing any action. Re-enabling just resumes
    // listening for the next trigger, nothing auto-fires.
    disable(): void {
        if (!this.enabled) {
            return
        }
        this.enabled = false
        this.stop()
    }

    enable(): void {
        this.enabled = true
    }

    // Also toggles the target monster's transparency for a monsterTouch event, as a visual cue that it's
    // currently triggered and won't react to another touch: globals.terrainSaveMobTransparency (60 by default, 100
    // for a switch that disappears once used, as an old map's circle of power did).
    private setRunning(running: boolean): void {
        this.running = running

        if (this.condition.kind === 'monsterTouch') {
            const monster = udg_monsters[this.condition.monsterId]
            // fully transparent is hidden: a unit's vertex alpha doesn't reach every material of every model - the
            // circle of power stayed whole under a transparency of 100 (Denmark Slide, user's report, 2026-09-25)
            const hidden = running && globals.terrainSaveMobTransparency >= 100
            monster?.u && ShowUnit(monster.u, !hidden)
            monster?.setUnitTransparency(running && !hidden ? globals.terrainSaveMobTransparency : 0)
        }
    }

    // Level conditions hook directly into Level.hooks_onStart/onEnd. monsterTouch and monsterDeath need no
    // registration here - they're detected by a dedicated branch in onEscaperTouchingMonster, and by the trigger
    // of Terrain_save_monster_death.
    register(): void {
        if (this.condition.kind === 'levelStart' || this.condition.kind === 'levelEnd') {
            const level = getUdgLevels().get(this.condition.levelNum)
            if (level) {
                const hooks = this.condition.kind === 'levelStart' ? level.hooks_onStart : level.hooks_onEnd
                this.hookId = hooks.new(() => this.fire())
            }
        }
    }

    unregister(): void {
        if (this.hookId !== null) {
            MecHook.destroy(this.hookId)
        }
        this.hookId = null

        this.stop()
    }

    /** Cancels any running delay/periodic/duration timer, leaving the state as it is, and lets it fire again */
    stop(): void {
        this.destroyTimer()
        this.destroyDurationTimer()
        this.resetTimer?.destroy()
        this.resetTimer = null
        this.setRunning(false)
    }

    // Destroys any timer already running for this event before starting a new one - the delay timer and all
    // three periodic-toggle timers. Without this, calling fire() again while a previous delay/periodic timer is
    // still active (very possible for monsterTouch, which can be re-triggered on every touch) would silently
    // orphan the old handle(s) - they'd keep running forever, since unregister() can then only ever see the
    // newest ones.
    private destroyTimer(): void {
        this.timer?.destroy()
        this.timer = null
        this.periodicTimerA?.destroy()
        this.periodicTimerA = null
        this.periodicTimerB?.destroy()
        this.periodicTimerB = null
        this.periodicDelayTimer?.destroy()
        this.periodicDelayTimer = null
    }

    private destroyDurationTimer(): void {
        this.durationTimer?.destroy()
        this.durationTimer = null
    }

    // Ignored while disabled, already running (e.g. a repeat monsterTouch mid-delay/periodic/duration), or when
    // canFire() says it does nothing now.
    fire(): void {
        if (!this.enabled || this.running || !this.canFire()) {
            return
        }
        this.setRunning(true)

        this.destroyTimer()

        const onFired = () => {
            this.performAction()
            this.scheduleDurationRevert()
            if (this.periodicInterval !== undefined) {
                this.startPeriodic()
            }
            // No periodic loop and no pending duration revert left to wait on - the cycle has, or hasn't,
            // conclusively ended:
            // - a levelStart/levelEnd condition must always be free to fire again the next time that level
            //   genuinely starts/ends (e.g. the level is replayed) - only monsterTouch's repeat-trigger case
            //   below can stay locked.
            // - a monsterTouch event stays locked unless its subclass says otherwise
            //   (isTouchableAgainAfterFiring), so a repeat touch can't just keep performing it for nothing.
            if (this.periodicInterval === undefined && this.duration === undefined) {
                if (this.condition.kind !== 'monsterTouch' || this.isTouchableAgainAfterFiring()) {
                    this.setRunning(false)
                }
            }
        }

        if (this.actionDelay !== undefined) {
            this.timer = createTimer(this.actionDelay, false, onFired)
        } else {
            onFired()
        }
    }

    private performDurationRevert(): void {
        this.destroyTimer()
        this.performOppositeAction()

        if (this.resetDelay === undefined || this.condition.kind !== 'monsterTouch') {
            this.setRunning(false)
            return
        }

        this.resetTimer = createTimer(this.resetDelay, false, () => {
            this.resetTimer = null
            this.setRunning(false)
        })
    }

    // Independent of delay/period: once the (possibly delayed) main action has fired, automatically perform
    // the opposite action once - e.g. apply, then auto-unapply - `duration` seconds later.
    private scheduleDurationRevert(): void {
        this.destroyDurationTimer()

        if (this.duration === undefined) {
            return
        }

        this.durationTimer = createTimer(this.duration, false, () => this.performDurationRevert())
    }

    // Two periodic timers, both with interval (time1 + time2), timer B's start offset by a one-shot time1
    // delay relative to timer A - so their firings interleave as A, B, A, B, ... spaced time1 then time2 apart.
    // Both just toggle (state-flip), so no per-timer direction bookkeeping is needed. The one-shot delay also
    // re-affirms the action-matching state (performAction()) right as it hands off to timer B, matching what
    // fire()'s own initial performAction() already set. Note the very first toggle (timer A, at
    // t = time1 + time2) always arrives later than a plain time1 or time2 wait would - only the steady-state
    // cadence after that is a clean time1/time2 alternation.
    private startPeriodic(): void {
        const periodicInterval = this.periodicInterval
        if (periodicInterval === undefined) {
            return
        }

        this.destroyTimer()

        const { time1, time2 } =
            typeof periodicInterval === 'number'
                ? { time1: periodicInterval / 2, time2: periodicInterval / 2 }
                : periodicInterval
        const cycleLength = time1 + time2

        this.periodicTimerA = createTimer(cycleLength, true, () => this.toggle())
        this.periodicDelayTimer = createTimer(time1, false, () => {
            this.toggle()
            this.periodicDelayTimer = null
            this.periodicTimerB = createTimer(cycleLength, true, () => this.toggle())
        })
    }

    destroy(): void {
        this.unregister()
    }
}
