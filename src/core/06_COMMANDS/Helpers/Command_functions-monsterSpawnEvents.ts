import { udg_monsters } from '../../../../globals'
import { Constants } from '../../01_libraries/Constants'
import { udg_colorCode } from '../../01_libraries/Init_colorCodes'
import { Text } from '../../01_libraries/Text'
import type { MonsterSpawnEvent, MonsterSpawnEventAction } from '../../04_STRUCTURES/MonsterSpawn/MonsterSpawnEvent'
import { formatPeriodicIntervalValue, formatTerrainSaveEventConditionText } from './Command_functions-terrainSaves'

// For createMonsterSpawnEvent/editMonsterSpawnEvent's action: resume|r or pause|p, any case - null on invalid input
export const parseMonsterSpawnEventAction = (value: string): MonsterSpawnEventAction | null => {
    const lower = value.toLowerCase()
    if (lower === 'resume' || lower === 'r') {
        return 'resume'
    }
    if (lower === 'pause' || lower === 'p') {
        return 'pause'
    }
    return null
}

const formatMonsterSpawnEventTimingText = (event: MonsterSpawnEvent): string => {
    let text = ''
    if (event.actionDelay !== undefined) {
        text += `, actionDelay ${event.actionDelay}s`
    }
    if (event.periodicInterval !== undefined) {
        text += `, period ${formatPeriodicIntervalValue(event.periodicInterval)}`
    }
    if (event.duration !== undefined) {
        text += `, duration ${event.duration}s`
    }
    if (event.resetDelay !== undefined) {
        text += `, resetDelay ${event.resetDelay}s`
    }
    return text
}

const formatMonsterSpawnLabel = (event: MonsterSpawnEvent): string => {
    const level = event.monsterSpawn.level
    const levelPrefix = level ? udg_colorCode[Constants.PINK] + `${level.id}-` : ''
    return levelPrefix + udg_colorCode[Constants.RED] + event.monsterSpawn.getLabel()
}

// By level, then spawn label, then event id descending (newest first) - displayMonsterSpawnEvent's list view
export const compareMonsterSpawnEventsForDisplay = (a: MonsterSpawnEvent, b: MonsterSpawnEvent): number => {
    const levelA = a.monsterSpawn.level?.id ?? -1
    const levelB = b.monsterSpawn.level?.id ?? -1
    if (levelA !== levelB) {
        return levelA - levelB
    }

    const labelA = a.monsterSpawn.getLabel()
    const labelB = b.monsterSpawn.getLabel()
    if (labelA !== labelB) {
        return labelA < labelB ? -1 : 1
    }

    return b.getId() - a.getId()
}

// withOwnerLabel: a list of several spawns' events prefixes each line with its spawn's label
export const formatMonsterSpawnEventSummaryLine = (event: MonsterSpawnEvent, withOwnerLabel: boolean): string => {
    let text = event.isEnabled() ? '' : udg_colorCode[Constants.RED] + 'dis|r '
    text += udg_colorCode[Constants.GREY] + `#${event.getId()}|r `

    if (withOwnerLabel) {
        text += formatMonsterSpawnLabel(event) + udg_colorCode[Constants.GREY] + ' - |r'
    }

    text += `${event.action} on ${formatTerrainSaveEventConditionText(event.condition)}${formatMonsterSpawnEventTimingText(event)}`

    return text
}

export const displayMonsterSpawnEventDetail = (event: MonsterSpawnEvent, p: player) => {
    const grey = udg_colorCode[Constants.GREY]
    const makeColor = Text.MAKE_TEXT_COLORCODE

    const disabledPrefix = event.isEnabled() ? '' : udg_colorCode[Constants.RED] + 'dis|r '
    let text = `${disabledPrefix}Event #${makeColor}${event.getId()}|r\n`
    text += `${grey}    monster spawn: |r${formatMonsterSpawnLabel(event)}|r\n`
    text += `${grey}    condition: |r${makeColor}${formatTerrainSaveEventConditionText(event.condition)}|r\n`
    text += `${grey}    action: |r${makeColor}${event.action}|r\n`
    text += `${grey}    actionDelay: |r${makeColor}${event.actionDelay !== undefined ? event.actionDelay + 's' : 'none'}|r\n`
    text += `${grey}    period: |r${makeColor}${event.periodicInterval !== undefined ? formatPeriodicIntervalValue(event.periodicInterval) : 'none'}|r\n`
    text += `${grey}    duration: |r${makeColor}${event.duration !== undefined ? event.duration + 's' : 'none'}|r\n`
    text += `${grey}    resetDelay: |r${makeColor}${event.resetDelay !== undefined ? event.resetDelay + 's' : 'none'}|r`

    Text.P_timed(p, Constants.TERRAIN_DATA_DISPLAY_TIME, text)

    if (event.condition.kind === 'monsterTouch' || event.condition.kind === 'monsterDeath') {
        const widget = udg_monsters[event.condition.monsterId]?.getWidget()
        if (widget) {
            SetCameraPositionForPlayer(p, GetWidgetX(widget), GetWidgetY(widget))
        }
    }
}
