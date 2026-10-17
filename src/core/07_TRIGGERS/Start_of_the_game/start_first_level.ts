import { getUdgLevels } from '../../../../globals'
import { createTimer } from '../../../Utils/mapUtils'
import { showMinimap } from '../../04_STRUCTURES/TerrainSave/TerrainSaveMinimaps'
import { applyDefaultAutoTurnMode } from '../../06_COMMANDS/Helpers/commands-helpers'
import { refreshStartZoneHints } from '../../08_GAME/Init_game/Start_zone_hints'

export const init_startFirstLevel = () => {
    createTimer(0, false, () => {
        getUdgLevels().get(0)?.activate(true)
        // the race start's death tiles before the heroes appear: its countdown waits for the last of them
        getUdgLevels().get(0)?.raceStart.prepare()
        getUdgLevels().refreshVisibilities()
        refreshStartZoneHints()
        // the favourite minimap (-favouriteMinimap), or the one of a terrain save the first level applied
        showMinimap()

        // on every machine at once, as the command would: every player starts steering with the mouse
        applyDefaultAutoTurnMode()
    })
}
