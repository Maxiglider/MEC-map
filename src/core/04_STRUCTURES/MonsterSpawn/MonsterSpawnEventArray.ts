import { BaseArray } from '../BaseArray'
import type { ToggleEventCondition, ToggleEventPeriodicInterval } from '../Events/ToggleEvent'
import type { MonsterSpawn } from './MonsterSpawn'
import { MonsterSpawnEvent, MonsterSpawnEventAction } from './MonsterSpawnEvent'

/**
 * The events loaded and not registered yet: a levelStart or levelEnd one can be of a level loaded after its spawn's,
 * so they are hooked once every level is (registerLoadedMonsterSpawnEvents)
 */
const loadedEventsToRegister: MonsterSpawnEvent[] = []

export const registerLoadedMonsterSpawnEvents = () => {
    for (const event of loadedEventsToRegister) {
        event.register()
    }
    loadedEventsToRegister.length = 0
}

// One instance per MonsterSpawn. manageIds=false since each MonsterSpawnEvent already owns a globally-unique id.
export class MonsterSpawnEventArray extends BaseArray<MonsterSpawnEvent> {
    constructor() {
        super(false)
    }

    new = (
        monsterSpawn: MonsterSpawn,
        condition: ToggleEventCondition,
        action: MonsterSpawnEventAction,
        actionDelay?: number,
        periodicInterval?: ToggleEventPeriodicInterval,
        duration?: number,
        resetDelay?: number,
        enabled = true,
        register = true
    ): MonsterSpawnEvent => {
        const event = new MonsterSpawnEvent(
            monsterSpawn,
            condition,
            action,
            actionDelay,
            periodicInterval,
            duration,
            resetDelay,
            enabled
        )
        this._new(event)
        register ? event.register() : loadedEventsToRegister.push(event)

        return event
    }

    newFromJson = (monsterSpawn: MonsterSpawn, eventsJson: { [x: string]: any }[]) => {
        for (const eventJson of eventsJson) {
            this.new(
                monsterSpawn,
                eventJson.condition,
                eventJson.action,
                eventJson.actionDelay ?? eventJson.delay,
                eventJson.periodicInterval,
                eventJson.duration,
                eventJson.resetDelay,
                eventJson.enabled,
                false
            )
        }
    }

    // Used by changeEventMonsterSpawn to move an event to a different spawn without unregistering it
    removeWithoutDestroy = (eventId: number): MonsterSpawnEvent | null => {
        const event = this.data[eventId]
        if (!event) {
            return null
        }

        delete this.data[eventId]
        return event
    }

    adopt = (event: MonsterSpawnEvent) => {
        this.data[event.getId()] = event
    }

    /** Every cycle running cancelled, the spawn left as it is: its spawn stopped with its level */
    stopAll = () => {
        this.forAll(event => event.stop())
    }
}
