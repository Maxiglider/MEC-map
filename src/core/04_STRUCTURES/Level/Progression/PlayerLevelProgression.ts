import { createTimer } from 'Utils/mapUtils'
import { Constants } from 'core/01_libraries/Constants'
import { getUdgEscapers, getUdgLevels } from '../../../../../globals'
import type { Escaper } from '../../Escaper/Escaper'
import { getProgressionLevelMap, getProgressionScoreAt } from './ProgressionLevelMap'

/** How often the progression of the heroes is read: often enough for the highest one not to miss a short peak */
const PROGRESSION_UPDATE_PERIOD = 0.1

type PlayerLevelProgression = { levelId: number; current: number; max: number }

/** By escaper id. Read from where every machine agrees the heroes are, on every machine: the same on all of them */
const playerProgressions: { [escaperId: number]: PlayerLevelProgression | undefined } = {}

let updateTimerStarted = false

/**
 * Reads where a hero is in the progression of its current level. A hero on a tile the level has no score for (off the
 * ground the heroes can reach, dead, gone) keeps the progression it had: a teleport, a fall or a revive elsewhere
 * waits for the hero to be on the level's ground again.
 */
export const updatePlayerLevelProgression = (escaper: Escaper) => {
    const levelId = getUdgLevels().getCurrentLevel(escaper).getId()
    let progression = playerProgressions[escaper.getId()]

    if (!progression || progression.levelId !== levelId) {
        progression = { levelId, current: 0, max: 0 }
        playerProgressions[escaper.getId()] = progression
    }

    const map = getProgressionLevelMap(levelId)

    if (!map || !escaper.getHero() || !escaper.isAlive()) {
        return
    }

    const score = getProgressionScoreAt(
        map,
        escaper.getSyncedHeroX(),
        escaper.getSyncedHeroY(),
        escaper.getSyncedStaticSlideId()
    )

    if (score === undefined) {
        return
    }

    progression.current = score

    if (score > progression.max) {
        progression.max = score
    }
}

/** Started with the first progression computed, rather than when the map loads */
export const startPlayerLevelProgressionUpdates = () => {
    if (updateTimerStarted) {
        return
    }

    updateTimerStarted = true

    createTimer(PROGRESSION_UPDATE_PERIOD, true, () => {
        // by id, the same order on every machine
        for (let escaperId = 0; escaperId < Constants.NB_ESCAPERS; escaperId++) {
            const escaper = getUdgEscapers().get(escaperId)
            escaper && updatePlayerLevelProgression(escaper)
        }
    })
}

const getProgressionOfCurrentLevel = (escaper: Escaper) => {
    const progression = playerProgressions[escaper.getId()]

    return progression && progression.levelId === getUdgLevels().getCurrentLevel(escaper).getId()
        ? progression
        : undefined
}

/** Where the hero is between the start (0) and the end (1) of its current level */
export const getPlayerCurrentLevelProgression = (escaper: Escaper) =>
    getProgressionOfCurrentLevel(escaper)?.current ?? 0

/** The farthest the hero went in its current level since it started it, or since the last checkpoint revive */
export const getPlayerCurrentLevelMaxProgression = (escaper: Escaper) => getProgressionOfCurrentLevel(escaper)?.max ?? 0

/** Back to the start of the level: the heroes revived there at the checkpoint */
export const resetPlayerCurrentLevelProgression = (escaper: Escaper) => {
    delete playerProgressions[escaper.getId()]
}
