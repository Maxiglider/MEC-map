import { getUdgLevels } from '../../../../globals'
import { ServiceManager } from '../../../Services'
import { Constants } from '../../01_libraries/Constants'
import { IsPositiveInteger } from '../../01_libraries/Functions_on_numbers'
import { Text } from '../../01_libraries/Text'
import type { ToggleEventCondition, ToggleEventPeriodicInterval } from '../../04_STRUCTURES/Events/ToggleEvent'
import type { Level } from '../../04_STRUCTURES/Level/Level'
import type { MonsterSpawn } from '../../04_STRUCTURES/MonsterSpawn/MonsterSpawn'
import type { MonsterSpawnEvent } from '../../04_STRUCTURES/MonsterSpawn/MonsterSpawnEvent'
import { parseKeyValueParam, USAGE } from '../Helpers/Command_functions'
import {
    compareMonsterSpawnEventsForDisplay,
    displayMonsterSpawnEventDetail,
    formatMonsterSpawnEventSummaryLine,
    parseMonsterSpawnEventAction,
} from '../Helpers/Command_functions-monsterSpawnEvents'
import { parsePeriodicIntervalValue, RESET_DELAY_REQUIREMENT } from '../Helpers/Command_functions-terrainSaves'
import { handlePagination } from '../Helpers/Pagination'

/**
 * Events pausing or resuming a monster spawn, as terrain save events apply or unapply a terrain save - without
 * onLvlEnd: a spawn stops when its level ends, and its events' cycles with it.
 */
export const initExecuteCommandMake_spawn_events = () => {
    const { registerCommand } = ServiceManager.getService('Cmd')
    const group = 'make'

    const UNKNOWN_SPAWN = 'unknown monster spawn in this level'
    const UNKNOWN_EVENT = "this monster spawn event doesn't exist"

    //-createMonsterSpawnEvent(crmse) <monsterSpawnLabel> resume|r|pause|p lvlStart|lvlEnd|mobTouch|mobDeath [actionDelay=<seconds>] [period=<seconds>|<time1>-<time2>] [duration=<seconds>] [resetDelay=<seconds>]
    registerCommand({
        name: 'createMonsterSpawnEvent',
        alias: ['crmse'],
        group,
        argDescription:
            '<monsterSpawnLabel> resume|r|pause|p lvlStart|lvlEnd|mobTouch|mobDeath [actionDelay=<seconds>] [period=<seconds>|<time1>-<time2>] [duration=<seconds>] [resetDelay=<seconds>]',
        description:
            'Creates an event that automatically resumes/pauses a monster spawn of your level. For lvlStart/lvlEnd, the level used is the spawn\'s own level. For "mobTouch" (a hero touching it) and "mobDeath" (its unit dying, whatever kills it), click on a monster to target it. Period toggles resume/pause repeatedly: <time1>-<time2> toggles asymmetrically (period=N means "N/2-N/2"). Duration auto-reverts the action that many seconds after it fires. resetDelay (mobTouch with a duration only) keeps the touched monster unusable that many seconds after the revert. The event only acts while its spawn runs, and stops when the spawn stops with its level.',
        cb: ({ nbParam, param1, param2, param3, param4, param5, param6, param7 }, escaper) => {
            if (nbParam < 3 || nbParam > 7) {
                return USAGE
            }

            const monsterSpawn = escaper.getMakingLevel().monsterSpawns.getByLabel(param1)
            if (!monsterSpawn) {
                Text.erP(escaper.getPlayer(), UNKNOWN_SPAWN)
                return true
            }

            const action = parseMonsterSpawnEventAction(param2)
            if (action === null) {
                return USAGE
            }

            let kind: 'levelStart' | 'levelEnd' | 'monsterTouch' | 'monsterDeath'
            if (param3.toLowerCase() === 'lvlstart') {
                kind = 'levelStart'
            } else if (param3.toLowerCase() === 'lvlend') {
                kind = 'levelEnd'
            } else if (param3.toLowerCase() === 'mobtouch') {
                kind = 'monsterTouch'
            } else if (param3.toLowerCase() === 'mobdeath') {
                kind = 'monsterDeath'
            } else {
                return USAGE
            }

            let actionDelay: number | undefined
            let periodic: ToggleEventPeriodicInterval | undefined
            let duration: number | undefined
            let resetDelay: number | undefined
            for (const rawParam of [param4, param5, param6, param7]) {
                if (rawParam === '') {
                    continue
                }

                const parsed = parseKeyValueParam(rawParam)
                if (parsed === null) {
                    return USAGE
                }

                if (parsed.key === 'period') {
                    const parsedPeriod = parsePeriodicIntervalValue(parsed.value)
                    if (parsedPeriod === null) {
                        return USAGE
                    }
                    periodic = parsedPeriod
                    continue
                }

                const value = S2R(parsed.value)
                if (value <= 0) {
                    return USAGE
                }

                const key = parsed.key.toLowerCase()
                if (key === 'actiondelay') {
                    actionDelay = value
                } else if (key === 'duration') {
                    duration = value
                } else if (key === 'resetdelay') {
                    resetDelay = value
                } else {
                    return USAGE
                }
            }

            if (resetDelay !== undefined && (kind !== 'monsterTouch' || duration === undefined)) {
                Text.erP(escaper.getPlayer(), RESET_DELAY_REQUIREMENT)
                return true
            }

            if (kind === 'monsterTouch' || kind === 'monsterDeath') {
                const make = escaper.makeSelectMonsterForEvent(monsterId => {
                    const condition: ToggleEventCondition = { kind, monsterId }
                    const event = monsterSpawn.addEvent(condition, action, actionDelay, periodic, duration, resetDelay)
                    Text.mkP(escaper.getPlayer(), `monster spawn event #${event.getId()} created`)
                })

                if (make) {
                    Text.mkP(escaper.getPlayer(), make.getMakingMessage())
                } else {
                    Text.erP(escaper.getPlayer(), 'failed to initiate the creation of the monster spawn event')
                }
                return true
            }

            const levelNum = monsterSpawn.level?.id ?? escaper.getMakingLevel().id
            const condition: ToggleEventCondition = { kind, levelNum }

            const event = monsterSpawn.addEvent(condition, action, actionDelay, periodic, duration)
            Text.mkP(escaper.getPlayer(), `monster spawn event #${event.getId()} created`)
            return true
        },
    })

    //-removeMonsterSpawnEvent(remmse) <eventId>
    registerCommand({
        name: 'removeMonsterSpawnEvent',
        alias: ['remmse'],
        group,
        argDescription: '<eventId>',
        description: 'Removes a monster spawn event',
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam !== 1 || !IsPositiveInteger(param1)) {
                return USAGE
            }

            const event = getUdgLevels().findMonsterSpawnEventById(S2I(param1))
            if (event === null) {
                Text.erP(escaper.getPlayer(), UNKNOWN_EVENT)
                return true
            }

            event.monsterSpawn.removeEvent(event.getId())
            Text.mkP(escaper.getPlayer(), 'monster spawn event deleted')
            return true
        },
    })

    //-changeEventMonsterSpawn(chems) <eventId> <newMonsterSpawnLabel>
    registerCommand({
        name: 'changeEventMonsterSpawn',
        alias: ['chems'],
        group,
        argDescription: '<eventId> <newMonsterSpawnLabel>',
        description: 'Moves a monster spawn event to a different monster spawn of your level',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam !== 2 || !IsPositiveInteger(param1)) {
                return USAGE
            }

            const event = getUdgLevels().findMonsterSpawnEventById(S2I(param1))
            if (event === null) {
                Text.erP(escaper.getPlayer(), UNKNOWN_EVENT)
                return true
            }

            const newMonsterSpawn = escaper.getMakingLevel().monsterSpawns.getByLabel(param2)
            if (!newMonsterSpawn) {
                Text.erP(escaper.getPlayer(), UNKNOWN_SPAWN)
                return true
            }

            // its cycle was the old spawn's: cancelled rather than going on pausing the new one
            event.stop()
            event.monsterSpawn.getEvents().removeWithoutDestroy(event.getId())
            event.monsterSpawn = newMonsterSpawn
            newMonsterSpawn.getEvents().adopt(event)

            Text.mkP(
                escaper.getPlayer(),
                `monster spawn event #${event.getId()} moved to "${newMonsterSpawn.getLabel()}"`
            )
            return true
        },
    })

    //-editMonsterSpawnEvent(emse) <eventId> action|actionDelay|period|duration|resetDelay|lvl|mob|enable|disable [<value>]
    registerCommand({
        name: 'editMonsterSpawnEvent',
        alias: ['emse'],
        group,
        argDescription: '<eventId> action|actionDelay|period|duration|resetDelay|lvl|mob|enable|disable [<value>]',
        description:
            'Edits a monster spawn event. action: resume|r|pause|p. actionDelay/duration: <seconds>|none (removing the duration removes resetDelay). resetDelay: <seconds>|none, mobTouch events with a duration only. period: <seconds>|<time1>-<time2>|none (see createMonsterSpawnEvent for the asymmetric <time1>-<time2> semantics). lvl (levelStart/levelEnd events only): <levelNum>|current|c. mob (monsterTouch and monsterDeath events only): click on a hand-placed monster to retarget, no value typed. enable/disable: no value typed - disable freezes the event (cancels any running actionDelay/period/duration/resetDelay timer without resuming/pausing), enable just resumes listening for the next trigger',
        cb: ({ nbParam, param1, param2, param3 }, escaper) => {
            if (nbParam < 2 || nbParam > 3 || !IsPositiveInteger(param1)) {
                return USAGE
            }

            const event = getUdgLevels().findMonsterSpawnEventById(S2I(param1))
            if (event === null) {
                Text.erP(escaper.getPlayer(), UNKNOWN_EVENT)
                return true
            }

            const field = param2

            if (field === 'enable') {
                event.enable()
                Text.mkP(escaper.getPlayer(), `monster spawn event #${event.getId()} enabled`)
                return true
            }

            if (field === 'disable') {
                event.disable()
                Text.mkP(escaper.getPlayer(), `monster spawn event #${event.getId()} disabled`)
                return true
            }

            if (field === 'mob') {
                const condition = event.condition
                if (condition.kind !== 'monsterTouch' && condition.kind !== 'monsterDeath') {
                    Text.erP(
                        escaper.getPlayer(),
                        'the "mob" field only applies to monsterTouch and monsterDeath events'
                    )
                    return true
                }

                const make = escaper.makeSelectMonsterForEvent(monsterId => {
                    // the transparency of the monster it targeted is let go
                    event.stop()
                    event.condition = { kind: condition.kind, monsterId }
                    Text.mkP(escaper.getPlayer(), `monster spawn event #${event.getId()} retargeted`)
                })

                if (make) {
                    Text.mkP(escaper.getPlayer(), make.getMakingMessage())
                } else {
                    Text.erP(escaper.getPlayer(), 'failed to initiate the retargeting of the monster spawn event')
                }
                return true
            }

            if (nbParam !== 3) {
                return USAGE
            }

            if (field === 'action') {
                const action = parseMonsterSpawnEventAction(param3)
                if (action === null) {
                    return USAGE
                }
                event.action = action
            } else if (
                field.toLowerCase() === 'actiondelay' ||
                field === 'duration' ||
                field.toLowerCase() === 'resetdelay'
            ) {
                let value: number | undefined
                if (param3 !== 'none') {
                    value = S2R(param3)
                    if (value <= 0) {
                        return USAGE
                    }
                }

                if (
                    field.toLowerCase() === 'resetdelay' &&
                    value !== undefined &&
                    (event.condition.kind !== 'monsterTouch' || event.duration === undefined)
                ) {
                    Text.erP(escaper.getPlayer(), RESET_DELAY_REQUIREMENT)
                    return true
                }

                event.unregister()
                if (field.toLowerCase() === 'actiondelay') {
                    event.actionDelay = value
                } else if (field === 'duration') {
                    event.duration = value
                    // nothing to wait after any more
                    if (value === undefined && event.resetDelay !== undefined) {
                        event.resetDelay = undefined
                        Text.mkP(escaper.getPlayer(), 'resetDelay removed with the duration')
                    }
                } else {
                    event.resetDelay = value
                }
                event.register()
            } else if (field === 'period') {
                let value: ToggleEventPeriodicInterval | undefined
                if (param3 !== 'none') {
                    const parsedPeriod = parsePeriodicIntervalValue(param3)
                    if (parsedPeriod === null) {
                        return USAGE
                    }
                    value = parsedPeriod
                }

                event.unregister()
                event.periodicInterval = value
                event.register()
            } else if (field === 'lvl') {
                if (event.condition.kind !== 'levelStart' && event.condition.kind !== 'levelEnd') {
                    Text.erP(escaper.getPlayer(), 'the "lvl" field only applies to levelStart/levelEnd events')
                    return true
                }

                let levelNum: number
                if (param3 === 'current' || param3 === 'c') {
                    levelNum = escaper.getMakingLevel().id
                } else if (IsPositiveInteger(param3) && getUdgLevels().get(S2I(param3)) !== null) {
                    levelNum = S2I(param3)
                } else {
                    Text.erP(escaper.getPlayer(), 'unknown level')
                    return true
                }

                event.unregister()
                event.condition = { kind: event.condition.kind, levelNum }
                event.register()
            } else {
                return USAGE
            }

            Text.mkP(escaper.getPlayer(), `monster spawn event ${event.getId()} updated`)
            return true
        },
    })

    //-displayMonsterSpawnEvent(dmse) [<monsterSpawnLabel>|current|c|lvl<number>|<eventId>] [page]
    registerCommand({
        name: 'displayMonsterSpawnEvent',
        alias: ['dmse'],
        group,
        argDescription: '[<monsterSpawnLabel>|current|c|lvl<number>|<eventId>] [page]',
        description:
            "Displays monster spawn events - an eventId shows details, a label lists that spawn's events in your level, lvl<number> lists every event of that level's spawns, current/c is shorthand for your current making level, no param lists every event",
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam > 2) {
                return USAGE
            }

            if (nbParam >= 1 && IsPositiveInteger(param1)) {
                if (nbParam > 1) {
                    return USAGE
                }

                const event = getUdgLevels().findMonsterSpawnEventById(S2I(param1))
                if (event === null) {
                    Text.erP(escaper.getPlayer(), UNKNOWN_EVENT)
                    return true
                }

                displayMonsterSpawnEventDetail(event, escaper.getPlayer())
                return true
            }

            let monsterSpawn: MonsterSpawn | null = null
            let filterLevel: Level | null = null
            if (nbParam >= 1 && param1 !== '') {
                if (param1 === 'current' || param1 === 'c') {
                    filterLevel = escaper.getMakingLevel()
                } else if (param1.toLowerCase().startsWith('lvl') && IsPositiveInteger(param1.substring(3))) {
                    filterLevel = getUdgLevels().get(S2I(param1.substring(3)))
                    if (filterLevel === null) {
                        Text.erP(escaper.getPlayer(), 'unknown level')
                        return true
                    }
                } else {
                    monsterSpawn = escaper.getMakingLevel().monsterSpawns.getByLabel(param1)
                    if (!monsterSpawn) {
                        Text.erP(escaper.getPlayer(), UNKNOWN_SPAWN)
                        return true
                    }
                }
            }

            if (nbParam === 2 && !IsPositiveInteger(param2)) {
                return USAGE
            }
            const pageNum = nbParam === 2 ? S2I(param2) : 1

            const matchingEvents: MonsterSpawnEvent[] = []
            const addEventsOf = (ms: MonsterSpawn) => {
                ms.getEvents().forAll(event => {
                    matchingEvents.push(event)
                })
            }
            const withOwnerLabel = monsterSpawn === null
            if (monsterSpawn !== null) {
                addEventsOf(monsterSpawn)
            } else {
                getUdgLevels().forAll(level => {
                    if (filterLevel === null || level === filterLevel) {
                        for (const [_, ms] of pairs(level.monsterSpawns.getAll())) {
                            addEventsOf(ms)
                        }
                    }
                })
            }
            matchingEvents.sort((a, b) => compareMonsterSpawnEventsForDisplay(a, b))

            const lines = matchingEvents.map(event => formatMonsterSpawnEventSummaryLine(event, withOwnerLabel))

            const pag = handlePagination(lines, pageNum)

            if (pag.cmds.length === 0) {
                Text.erP(escaper.getPlayer(), 'no monster spawn event found')
            } else {
                Text.P_timed(
                    escaper.getPlayer(),
                    Constants.TERRAIN_DATA_DISPLAY_TIME,
                    `|cff00ff00Monster Spawn Events (page |cff00ccff${pageNum}|r|cff00ff00/|cff00ccff${pag.totalPages}|r|cff00ff00)|r`
                )
                for (const l of pag.cmds) {
                    Text.P_timed(escaper.getPlayer(), Constants.TERRAIN_DATA_DISPLAY_TIME, l)
                }
            }
            return true
        },
    })
}
