import { getUdgEscapers } from '../../../../globals'
import { createEvent, forRange } from '../../../Utils/mapUtils'
import { Constants } from '../../01_libraries/Constants'
import { MakeMoveMonster } from '../../05_MAKE_STRUCTURES/Make_move_monsters/MakeMoveMonster'
import { Natives } from '../../wc3_natives_unsecured/Natives'
import { PageRequest, showPaginatedPage } from './Pagination'

/**
 * The keys turning the pages of the last list a player was shown, as -page does: Home for the first, End for the last,
 * Page Up for the next, Page Down for the previous. Nothing while the player has run another command since. Key
 * events, carried to every machine: the pages are shown alike, to that player only.
 *
 * Page Up and Page Down tilt the camera as well (-cameraControls off keeps it still). End is left to -moveMonster while
 * the player makes with it, started by the command or a click of the mouse wheel: there it mirrors the monsters held.
 */
const PAGE_KEYS: [oskeytype, PageRequest][] = [
    [OSKEY_HOME, 1],
    [OSKEY_END, 'last'],
    [OSKEY_PAGEUP, 'next'],
    [OSKEY_PAGEDOWN, 'previous'],
]

export const initPaginationKeys = () => {
    for (const [key, request] of PAGE_KEYS) {
        createEvent({
            events: [
                t =>
                    forRange(Constants.NB_PLAYERS_MAX, i =>
                        BlzTriggerRegisterPlayerKeyEvent(t, Natives.UPlayer(i), key, 0, true)
                    ),
            ],
            actions: [
                () => {
                    const p = Natives.UGetTriggerPlayer()
                    if (
                        key === OSKEY_END &&
                        getUdgEscapers().get(GetPlayerId(p))?.getMake() instanceof MakeMoveMonster
                    ) {
                        return
                    }
                    showPaginatedPage(p, request)
                },
            ],
        })
    }
}
