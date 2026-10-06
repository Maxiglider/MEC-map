import { Timer } from 'w3ts'
import { createTimer } from '../../../Utils/mapUtils'
import { SaveMapInCache } from './SaveMapInCache'

/**
 * -autosmic: a -smic made every period for the player who asked, into the files of a name suffixed "-autosave-1" up
 * to "-autosave-<savesToKeep>", then from 1 again, over the oldest. Each export tells only that it is done.
 *
 * The timer is made by the command, on every machine on the same turn; the export runs on the player's machine alone,
 * as -smic does.
 */

/** The shortest period accepted, in seconds: an export takes the best part of a second on a big map */
export const AUTO_SMIC_MIN_PERIOD = 10

type AutoSmic = { timer?: Timer; name: string; savesToKeep: number; nextSave: number }

/** By player id: looked up, never walked */
const autoSmics: { [playerId: number]: AutoSmic } = {}

/** The file of an autosave, read back by -loadMapFromCache <name>-autosave-<n> */
export const autoSmicFileName = (name: string, n: number) => `MEC/mec-smic-data-custom_${name}-autosave-${n}.txt`

/** Saves every period seconds, from the first autosave on: any autosmic of that player is stopped first */
export const startAutoSmic = (p: player, name: string, period: number, savesToKeep: number) => {
    stopAutoSmic(p)

    const autoSmic: AutoSmic = { name, savesToKeep, nextSave: 1 }
    autoSmics[GetPlayerId(p)] = autoSmic

    autoSmic.timer = createTimer(period, true, () => {
        SaveMapInCache.smic(p, true, autoSmicFileName(autoSmic.name, autoSmic.nextSave), true)
        autoSmic.nextSave = (autoSmic.nextSave % autoSmic.savesToKeep) + 1
    })
}

/** false if that player had no autosmic */
export const stopAutoSmic = (p: player): boolean => {
    const autoSmic = autoSmics[GetPlayerId(p)]
    if (!autoSmic) {
        return false
    }

    autoSmic.timer?.destroy()
    delete autoSmics[GetPlayerId(p)]
    return true
}
