import { ServiceManager } from 'Services'
import {
    getPlayerCurrentLevelMaxProgression,
    getPlayerCurrentLevelProgression,
    resetPlayerCurrentLevelProgression,
    updateAllPlayerLevelProgressions,
    updatePlayerLevelProgression,
} from 'core/04_STRUCTURES/Level/Progression/PlayerLevelProgression'
import { recalculateProgressionOfActiveLevels } from 'core/04_STRUCTURES/Level/Progression/ProgressionLevelMap'

const initProgressionUtils = () => {
    /**
     * The progression shown on the multiboard, and computed again for the levels being played: what calls it (the
     * game data loaded, the pathing blockers changed, -reinitProgressionMap) changes the ground a level's progression
     * goes over
     */
    const init = () => {
        ServiceManager.getService('Multiboard').setProgressionEnabled(true)
        recalculateProgressionOfActiveLevels()
    }

    return {
        init,
        getPlayerCurrentLevelProgression,
        getPlayerCurrentLevelMaxProgression,
        resetPlayerCurrentLevelProgression,
        updatePlayerLevelProgression,
        updateAllPlayerLevelProgressions,
    }
}

export const progressionUtils = initProgressionUtils()
