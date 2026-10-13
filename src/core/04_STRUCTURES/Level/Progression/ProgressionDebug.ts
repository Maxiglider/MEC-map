import { createTimer } from 'Utils/mapUtils'
import { Constants } from 'core/01_libraries/Constants'
import { Timer } from 'w3ts'
import { getUdgEscapers, getUdgLevels } from '../../../../../globals'
import type { Escaper } from '../../Escaper/Escaper'
import { tileIndexTx, tileIndexTy, tileToWorldCenter } from '../../Visibility/TileCoordinates'
import { getProgressionLevelMap, onProgressionLevelMapChanged } from './ProgressionLevelMap'

/**
 * -debugProgression: the score of every practicable tile of the level, in percent to a tenth, written on it in the
 * color the player chose (dark grey by default), for the players who asked only.
 *
 * One text tag per scored tile of every level being played, made while at least one player asks: Warcraft III allows
 * 10 000 of them, of which these take at most MAX_DEBUG_TEXT_TAGS, leaving the rest to the map. A tile past that
 * stays without its score.
 *
 * The text tags are made and destroyed on every machine at once - by the command, by a level whose progression is
 * computed again or dropped - with the same text at the same place. Each machine then only shows the ones of the
 * level its own player is in, to that player if they asked, in their color: text tags are not agents, showing them or
 * coloring them on one machine only is safe (see CAUSES_OF_DESYNCS.md). Nothing here takes a table from the MemoryHandler pool.
 */
const MAX_DEBUG_TEXT_TAGS = 8000
const DEBUG_VISIBILITY_PERIOD = 0.25
/** The color of the scores when none is chosen: a color code, as udg_colorCode has them */
export const DEFAULT_PROGRESSION_DEBUG_COLOR = '|cff505050'
const DEBUG_FONT_SIZE = 7
/** About half the width of "100.0%" at that size, for the text to be centred on its tile */
const DEBUG_TEXT_HALF_WIDTH = 24

/** By player id: the color code the scores are written in for that player, none while they do not ask */
const debugPlayers: { [playerId: number]: string | undefined } = {}
/** By level id, made in the order of the level's scored tiles */
const textTagsByLevel: { [levelId: number]: texttag[] | undefined } = {}
let nbTextTags = 0
/** Local: the level whose text tags this machine shows, -1 for none, and the color they have */
let shownLevelId = -1
let shownColor = ''
let timer: Timer | undefined = undefined

const isAnyPlayerDebugging = () => {
    for (let playerId = 0; playerId < Constants.NB_PLAYERS_MAX; playerId++) {
        if (debugPlayers[playerId]) {
            return true
        }
    }

    return false
}

/** "|cffRRGGBB" read as the red, green and blue of SetTextTagColor */
const hexByte = (colorCode: string, start: number) => tonumber(SubString(colorCode, start, start + 2) ?? '', 16) ?? 0

const setLevelTextTagsColor = (levelId: number, colorCode: string) => {
    const textTags = textTagsByLevel[levelId]

    if (textTags) {
        const red = hexByte(colorCode, 4)
        const green = hexByte(colorCode, 6)
        const blue = hexByte(colorCode, 8)

        for (const textTag of textTags) {
            SetTextTagColor(textTag, red, green, blue, 255)
        }
    }
}

const setLevelTextTagsVisible = (levelId: number, visible: boolean) => {
    const textTags = textTagsByLevel[levelId]

    if (textTags) {
        for (const textTag of textTags) {
            SetTextTagVisibility(textTag, visible)
        }
    }
}

/** Local: the text tags of the level the player of this machine is in, if they asked, and none else */
const refreshLocalVisibility = () => {
    const localPlayerId = GetPlayerId(GetLocalPlayer())
    const color = debugPlayers[localPlayerId] ?? ''
    const escaper = color !== '' ? getUdgEscapers().get(localPlayerId) : undefined
    const levelId = escaper ? getUdgLevels().getCurrentLevel(escaper).getId() : -1

    if (levelId === shownLevelId && color === shownColor) {
        return
    }

    shownLevelId !== -1 && levelId !== shownLevelId && setLevelTextTagsVisible(shownLevelId, false)

    if (levelId !== -1) {
        setLevelTextTagsColor(levelId, color)
        setLevelTextTagsVisible(levelId, true)
    }

    shownLevelId = levelId
    shownColor = color
}

const destroyLevelTextTags = (levelId: number) => {
    const textTags = textTagsByLevel[levelId]

    if (!textTags) {
        return
    }

    for (const textTag of textTags) {
        DestroyTextTag(textTag)
    }

    nbTextTags -= textTags.length
    delete textTagsByLevel[levelId]

    if (shownLevelId === levelId) {
        shownLevelId = -1
    }
}

/** Synced: the text tags of a level made again from its progression, none when it has none */
const rebuildLevelTextTags = (levelId: number) => {
    destroyLevelTextTags(levelId)

    const map = getProgressionLevelMap(levelId)

    if (!map || !isAnyPlayerDebugging()) {
        return
    }

    const textTags: texttag[] = []
    textTagsByLevel[levelId] = textTags

    for (const tileIndex of map.tiles) {
        const score = map.scores[tileIndex]

        // the start and end zones, and what stagnates at them, go without: nothing to read there
        if (score === undefined || score === 0 || score === 1) {
            continue
        }

        // the 10 000 of the game taken, or the share of this debug: the tiles left go without
        const textTag = nbTextTags < MAX_DEBUG_TEXT_TAGS ? CreateTextTag() : undefined

        if (!textTag) {
            break
        }

        nbTextTags++
        SetTextTagPermanent(textTag, true)
        SetTextTagVisibility(textTag, false)
        // the color is each player's: given by the machine showing them
        SetTextTagTextBJ(textTag, string.format('%.1f%%', score * 100), DEBUG_FONT_SIZE)
        SetTextTagPos(
            textTag,
            tileToWorldCenter(tileIndexTx(tileIndex)) - DEBUG_TEXT_HALF_WIDTH,
            tileToWorldCenter(tileIndexTy(tileIndex)),
            16
        )
        textTags.push(textTag)
    }

    // shown again by the next refresh if the player of this machine is there
    if (shownLevelId === levelId) {
        shownLevelId = -1
    }

    refreshLocalVisibility()
}

onProgressionLevelMapChanged(levelId => {
    if (timer) {
        rebuildLevelTextTags(levelId)
    }
})

/** How many text tags the debug holds, every level included */
export const getProgressionDebugTextTagCount = () => nbTextTags

export const isProgressionDebugEnabled = (escaper: Escaper) => !!debugPlayers[GetPlayerId(escaper.getPlayer())]

/** Synced: run on every machine by the command. colorCode: as udg_colorCode has them */
export const setProgressionDebugEnabled = (
    escaper: Escaper,
    enabled: boolean,
    colorCode = DEFAULT_PROGRESSION_DEBUG_COLOR
) => {
    debugPlayers[GetPlayerId(escaper.getPlayer())] = enabled ? colorCode : undefined

    if (isAnyPlayerDebugging()) {
        if (!timer) {
            timer = createTimer(DEBUG_VISIBILITY_PERIOD, true, refreshLocalVisibility)

            // by level id, the same order on every machine
            for (let levelId = 0; levelId <= getUdgLevels().getLastLevelId(); levelId++) {
                rebuildLevelTextTags(levelId)
            }
        }

        refreshLocalVisibility()
    } else if (timer) {
        timer.destroy()
        timer = undefined

        for (let levelId = 0; levelId <= getUdgLevels().getLastLevelId(); levelId++) {
            destroyLevelTextTags(levelId)
        }

        shownLevelId = -1
    }
}
