import { getUdgLevels, getUdgTerrainSaves } from '../../../../globals'
import { refreshStartZoneHints } from '../../08_GAME/Init_game/Start_zone_hints'
import type { ToggleEvent } from '../Events/ToggleEvent'
import { remapCarriedOverLevelIds } from '../MonsterSpawn/MonsterSpawnArray'
import { clearRaceSkillObjectsOfLevel } from '../RaceMode/RaceSkills'
import { refreshTerrainBurnsOfActiveLevels } from '../TerrainType/TerrainBurn/LevelTerrainBurns'
import type { Level } from './Level'
import { clearProgressionLevelMap, recalculateProgressionOfActiveLevels } from './Progression/ProgressionLevelMap'

export type MoveLevelMode = 'before' | 'after' | 'switch'

/** Every level, levelA put just before or after levelB, or the two switched */
const computeOrder = (levelA: Level, mode: MoveLevelMode, levelB: Level): Level[] => {
    const order: Level[] = []

    // built level by level: the splice of the build inserts nothing (see scripts/utils.ts)
    for (let levelId = 0; levelId <= getUdgLevels().getLastLevelId(); levelId++) {
        const level = getUdgLevels().get(levelId)

        if (!level) {
            continue
        }

        if (mode === 'switch') {
            order.push(level === levelA ? levelB : level === levelB ? levelA : level)
            continue
        }

        if (level === levelA) {
            continue
        }

        mode === 'before' && level === levelB && order.push(levelA)
        order.push(level)
        mode === 'after' && level === levelB && order.push(levelA)
    }

    return order
}

/**
 * Changes the order of the levels. Whatever belongs to a level goes with it, being held by the level itself: its
 * monsters, spawns, starts, regions, the terrain saves of the level. What knows a level by its id is given the new one:
 * the level start and end events of the terrain saves and of the spawns (their hooks are on the level already), the
 * end and tp for end triggers, the current level and the level of each player, the spawns carried over. What is
 * computed from the order of the levels is computed again: the visibilities, the fire, the progression.
 * false when nothing moves.
 */
export const moveLevel = (levelA: Level, mode: MoveLevelMode, levelB: Level): boolean => {
    const order = computeOrder(levelA, mode, levelB)
    const newIdOf: { [oldId: number]: number | undefined } = {}
    const moved: Level[] = []

    for (let newId = 0; newId < order.length; newId++) {
        const level = order[newId]
        newIdOf[level.getId()] = newId
        level.getId() !== newId && moved.push(level)
    }

    if (moved.length === 0) {
        return false
    }

    // kept by level id: forgotten under the old ones
    for (const level of moved) {
        clearRaceSkillObjectsOfLevel(level.getId())
        clearProgressionLevelMap(level)
    }

    getUdgLevels().reorder(order)
    remapCarriedOverLevelIds(oldId => newIdOf[oldId] ?? oldId)

    const remapEvent = (event: ToggleEvent) => {
        const condition = event.condition

        if (condition.kind === 'levelStart' || condition.kind === 'levelEnd') {
            condition.levelNum = newIdOf[condition.levelNum] ?? condition.levelNum
        }
    }

    for (const [_, terrainSave] of pairs(getUdgTerrainSaves().getAll())) {
        terrainSave.getEvents().forAll(remapEvent)
    }

    for (const level of order) {
        for (const [_, monsterSpawn] of pairs(level.monsterSpawns.getAll())) {
            monsterSpawn.getEvents().forAll(remapEvent)
        }
    }

    for (const level of moved) {
        level.refreshEndsLevelId()
    }

    getUdgLevels().refreshVisibilities()
    refreshTerrainBurnsOfActiveLevels()
    recalculateProgressionOfActiveLevels()
    refreshStartZoneHints()

    return true
}
