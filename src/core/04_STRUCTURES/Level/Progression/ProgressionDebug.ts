import { createTimer } from 'Utils/mapUtils'
import { Constants } from 'core/01_libraries/Constants'
import { Text } from 'core/01_libraries/Text'
import { Natives } from 'core/wc3_natives_unsecured/Natives'
import { Timer } from 'w3ts'
import { getUdgEscapers, getUdgLevels } from '../../../../../globals'
import type { Escaper } from '../../Escaper/Escaper'
import { tileIndexOf, tileIndexTx, tileIndexTy, tileToWorldCenter } from '../../Visibility/TileCoordinates'
import { getProgressionLevelMap, getProgressionTiming, onProgressionLevelMapChanged } from './ProgressionLevelMap'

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
/** Closer than this many tiles to the end zone, the scores of 100% are written too: where the level ends shows */
const NEAR_END_TILES = 5
/**
 * Past this many tiles written the same score, the next ones go without: a way going back through other levels
 * spreads into their dead ends, tiles by the thousand stagnating at a score, which would take the text tags of the
 * tiles worth reading. The tiles get theirs closest to the way first
 */
const MAX_TEXT_TAGS_PER_SCORE = 200
/**
 * Around the camera target, the half width and half height of the area whose text tags are set again the first time
 * they are in it: the game seems to leave blank some of the permanent text tags made away from the camera.
 */
const CAMERA_REFRESH_HALF_WIDTH = 2048
const CAMERA_REFRESH_HALF_HEIGHT = 1536

type LevelTextTags = {
    /** Made in the order of the level's scored tiles, with their text and place */
    textTags: texttag[]
    texts: string[]
    xs: number[]
    ys: number[]
    /** Local: by index, the text tags this machine has set again near its camera since the level was shown */
    refreshed: { [index: number]: boolean | undefined }
}

/** By player id: the color code the scores are written in for that player, none while they do not ask */
const debugPlayers: { [playerId: number]: string | undefined } = {}
/** By level id */
const textTagsByLevel: { [levelId: number]: LevelTextTags | undefined } = {}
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
    const textTags = textTagsByLevel[levelId]?.textTags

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
    const textTags = textTagsByLevel[levelId]?.textTags

    if (textTags) {
        for (const textTag of textTags) {
            SetTextTagVisibility(textTag, visible)
        }
    }
}

/** Local: the text tags of the shown level near the camera of this machine, set again the first time they are */
const refreshTextTagsNearCamera = () => {
    const level = shownLevelId !== -1 ? textTagsByLevel[shownLevelId] : undefined

    if (!level) {
        return
    }

    const cameraX = GetCameraTargetPositionX()
    const cameraY = GetCameraTargetPositionY()

    for (let i = 0; i < level.textTags.length; i++) {
        if (
            !level.refreshed[i] &&
            RAbsBJ(level.xs[i] - cameraX) <= CAMERA_REFRESH_HALF_WIDTH &&
            RAbsBJ(level.ys[i] - cameraY) <= CAMERA_REFRESH_HALF_HEIGHT
        ) {
            level.refreshed[i] = true
            SetTextTagTextBJ(level.textTags[i], level.texts[i], DEBUG_FONT_SIZE)
            SetTextTagPos(level.textTags[i], level.xs[i], level.ys[i], 16)
            SetTextTagVisibility(level.textTags[i], true)
        }
    }
}

/** Local: the text tags of the level the player of this machine is in, if they asked, and none else */
const refreshLocalVisibility = () => {
    const localPlayerId = GetPlayerId(GetLocalPlayer())
    const color = debugPlayers[localPlayerId] ?? ''
    const escaper = color !== '' ? getUdgEscapers().get(localPlayerId) : undefined
    const levelId = escaper ? getUdgLevels().getCurrentLevel(escaper).getId() : -1

    if (levelId !== shownLevelId || color !== shownColor) {
        shownLevelId !== -1 && levelId !== shownLevelId && setLevelTextTagsVisible(shownLevelId, false)

        const level = levelId !== -1 ? textTagsByLevel[levelId] : undefined

        if (level) {
            setLevelTextTagsColor(levelId, color)
            setLevelTextTagsVisible(levelId, true)
            level.refreshed = {}
        }

        shownLevelId = levelId
        shownColor = color
    }

    refreshTextTagsNearCamera()
}

const destroyLevelTextTags = (levelId: number) => {
    const textTags = textTagsByLevel[levelId]?.textTags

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

    const level: LevelTextTags = { textTags: [], texts: [], xs: [], ys: [], refreshed: {} }
    textTagsByLevel[levelId] = level

    // the end zone and the tiles closer to it than NEAR_END_TILES, every way
    const isNearEnd: { [tileIndex: number]: boolean | undefined } = {}

    for (const endTile of map.endTiles) {
        const tx = tileIndexTx(endTile)
        const ty = tileIndexTy(endTile)

        for (let dx = 1 - NEAR_END_TILES; dx < NEAR_END_TILES; dx++) {
            for (let dy = 1 - NEAR_END_TILES; dy < NEAR_END_TILES; dy++) {
                isNearEnd[tileIndexOf(tx + dx, ty + dy)] = true
            }
        }
    }

    // by text: how many tiles are written it
    const nbTextTagsByText: { [text: string]: number | undefined } = {}

    for (const tileIndex of map.tiles) {
        const score = map.scores[tileIndex]

        // the start zone and what stagnates at it go without, and so does what stagnates at the end away from it:
        // nothing to read there
        if (score === undefined || score === 0 || (score === 1 && !isNearEnd[tileIndex])) {
            continue
        }

        const text = string.format('%.1f%%', score * 100)
        const nbSameText = nbTextTagsByText[text] ?? 0

        if (nbSameText >= MAX_TEXT_TAGS_PER_SCORE) {
            continue
        }

        // the 10 000 of the game taken, or the share of this debug: the tiles left go without
        const textTag = nbTextTags < MAX_DEBUG_TEXT_TAGS ? CreateTextTag() : undefined

        if (!textTag) {
            break
        }

        nbTextTags++
        nbTextTagsByText[text] = nbSameText + 1
        SetTextTagPermanent(textTag, true)
        SetTextTagVisibility(textTag, false)
        // the color is each player's: given by the machine showing them
        const x = tileToWorldCenter(tileIndexTx(tileIndex)) - DEBUG_TEXT_HALF_WIDTH
        const y = tileToWorldCenter(tileIndexTy(tileIndex))
        SetTextTagTextBJ(textTag, text, DEBUG_FONT_SIZE)
        SetTextTagPos(textTag, x, y, 16)
        level.textTags.push(textTag)
        level.texts.push(text)
        level.xs.push(x)
        level.ys.push(y)
    }

    // shown again by the next refresh if the player of this machine is there
    if (shownLevelId === levelId) {
        shownLevelId = -1
    }

    refreshLocalVisibility()
}

/** Local: how long the last computation of the level's progression took on this machine, told to that player */
const tellTiming = (playerId: number, levelId: number) => {
    const timing = getProgressionTiming(levelId)

    if (!timing) {
        return
    }

    Text.mkP(
        Natives.UPlayer(playerId),
        string.format(
            'Progression of level %d computed in %.0f ms: %d tiles, including %.0f ms of natural jumps (%d simulations)',
            levelId,
            timing.seconds * 1000,
            timing.nbTiles,
            timing.naturalJumpsSeconds * 1000,
            timing.nbNaturalJumpSimulations
        )
    )
}

onProgressionLevelMapChanged(levelId => {
    if (timer) {
        rebuildLevelTextTags(levelId)

        for (let playerId = 0; playerId < Constants.NB_PLAYERS_MAX; playerId++) {
            debugPlayers[playerId] && tellTiming(playerId, levelId)
        }
    }
})

/** Local: told to the player of the escaper, for the level it is in */
export const tellProgressionTiming = (escaper: Escaper) => {
    tellTiming(GetPlayerId(escaper.getPlayer()), getUdgLevels().getCurrentLevel(escaper).getId())
}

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
