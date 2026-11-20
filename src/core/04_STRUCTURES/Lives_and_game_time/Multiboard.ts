import { ServiceManager } from 'Services'
import { literalArray } from 'Utils/ArrayUtils'
import { IDestroyable, MemoryHandler } from 'Utils/MemoryHandler'
import { progressionUtils } from 'Utils/ProgressionUtils'
import { createTimer, forRange } from 'Utils/mapUtils'
import { arrayPush, ucfirst } from 'core/01_libraries/Basic_functions'
import { Constants } from 'core/01_libraries/Constants'
import { udg_colorCode } from 'core/01_libraries/Init_colorCodes'
import { AfkMode } from 'core/08_GAME/Afk_mode/Afk_mode'
import { getUdgEscapers, getUdgLevels, globals } from '../../../../globals'
import { playerId2colorId } from '../../06_COMMANDS/Helpers/Command_functions'
import { Natives } from '../../wc3_natives_unsecured/Natives'
import { Escaper } from '../Escaper/Escaper'
import { sameLevelProgression } from '../Level/LevelProgression'
import { raceMode } from '../RaceMode/RaceMode'
import { TerrainTypeSlide } from '../TerrainType/TerrainTypeSlide'
import { LIVES_PLAYER } from './Lives_and_game_time'
import { GameTime } from './Time_of_game_trigger'

// Column and row start at index 1

const PLAYER_NAME_HEADER = 'Player name'
/** The widths are in percent of the screen width: about what a character takes, and the gap after a column */
const CHAR_WIDTH = 0.55
const COLUMN_GAP_WIDTH = 1
const STAT_COLUMN_WIDTH = 4
/** Level: a short header, and a level number under it */
const SHORT_COLUMN_WIDTH = 3.5
/** Prog: up to 100.0% */
const PROGRESSION_COLUMN_WIDTH = 4.5
/** The lives and the game time, written in the first column of the two top rows */
const TOP_ROWS_MIN_WIDTH = 15

/**
 * From the names shown, the battle tag left out (getDisplayName), of the players in the game only: the names of every
 * slot with their tags made the column far wider than any name in it
 */
const getLongestNameWidth = () => {
    let nameLength = PLAYER_NAME_HEADER.length

    getUdgEscapers().forMainEscapers(escaper => {
        if (escaper.getDisplayName().length > nameLength) {
            nameLength = escaper.getDisplayName().length
        }
    })

    return nameLength * CHAR_WIDTH + COLUMN_GAP_WIDTH
}

type IBoardMode = 'multiboard' | 'leaderboard'

type IStatsMode = (typeof statsModes)[0]
const statsModes = literalArray(['global', 'current', 'speedrun'])

export type IMultiboard = ReturnType<typeof initMultiboard>

export const initMultiboard = () => {
    let mb: multiboard | null
    let lb: leaderboard | null

    const playerScores: {
        [x: number]: {
            stats: {
                [K in IStatsMode]: {
                    saves: number
                    /** The heroes of other players its bananas and shells killed, shown in the race mode */
                    kills: number
                    deaths: number
                    points: number
                }
            }
            mode: IBoardMode
            statsMode: IStatsMode
            visible: boolean
        }
    } = {}

    const playerLastRowIndex: { [x: number]: number } = {}

    let amountOfEscapers = 0
    let pointsEnabled = false
    let progressionEnabled = false
    /** Whether the Level column is shown: asked for by the level progression, or the players on several levels */
    let levelEnabled = false
    /** The level progression asks for it: each player playing levels of their own */
    let isLevelColumnAsked = false
    let pointsEarnedOnLevelCompletion = 0
    let pointsEarnedOnMeteorCompletion = 0
    let pointsEarnedOnMeteorCompletionMaxPerLevel = 0

    forRange(Constants.NB_ESCAPERS, i => {
        playerScores[i] = {
            stats: {
                global: { saves: 0, kills: 0, deaths: 0, points: 0 },
                current: { saves: 0, kills: 0, deaths: 0, points: 0 },
                speedrun: { saves: 0, kills: 0, deaths: 0, points: 0 },
            },
            mode: 'multiboard',
            statsMode: 'global',
            visible: true,
        }
    })

    const resetRoundScores = () => {
        forRange(Constants.NB_ESCAPERS, i => {
            playerScores[i].stats.current.saves = 0
            playerScores[i].stats.current.kills = 0
            playerScores[i].stats.current.deaths = 0
            playerScores[i].stats.current.points = 0
        })

        GameTime.current.resetGameTime()
        GameTime.speedrun.resetGameTime()

        reinitBoards()
        amountOfEscapers = getUdgEscapers().countMain()
    }

    // the race mode shows the kills of the bananas and shells where the saves stand: written again when it changes
    let isRaceModeShown = false
    const getSavesOrKillsHeader = () => (isRaceModeShown ? 'Kills' : 'Saves')

    /**
     * The saves less the deaths, the kills less the deaths in the race mode, where no hero is saved: worked out from
     * what the board shows, so that it follows the race mode turned on or off
     */
    const getScore = (stats: { saves: number; kills: number; deaths: number }) =>
        (isRaceModeShown ? stats.kills : stats.saves) - stats.deaths

    // the progression (see ProgressionLevelMap), then the level
    const getProgressionCol = () => (pointsEnabled ? 6 : 5)
    const getLevelCol = () => getProgressionCol() + (progressionEnabled ? 1 : 0)

    /** By id, the levels agreed on by every machine: the same answer on all of them, which make the board alike */
    const arePlayersOnSeveralLevels = () => {
        let levelId: number | undefined

        for (let escaperId = 0; escaperId < Constants.NB_ESCAPERS; escaperId++) {
            const escaper = getUdgEscapers().get(escaperId)

            if (!escaper || escaper.isEscaperSecondary()) {
                continue
            }

            const escaperLevelId = getUdgLevels().getCurrentLevel(escaper).getId()

            if (levelId === undefined) {
                levelId = escaperLevelId
            } else if (levelId !== escaperLevelId) {
                return true
            }
        }

        return false
    }

    /** Whether the Level column changed and the board was made again with or without it */
    const refreshLevelColumn = () => {
        const isShown = isLevelColumnAsked || arePlayersOnSeveralLevels()

        if (isShown === levelEnabled) {
            return false
        }

        levelEnabled = isShown
        reinitBoards()
        return true
    }

    /** The progression in the current level, in tenths of a percent, rounded to the nearest */
    const getProgressionTenths = (escaper: Escaper) =>
        R2I(progressionUtils.getPlayerCurrentLevelProgression(escaper) * 1000 + 0.5)

    /** To the tenth, but 0% and 100% as they are rather than 0.0% and 100.0% */
    const formatProgression = (escaper: Escaper) => {
        const tenths = getProgressionTenths(escaper)

        if (tenths === 0) {
            return '0%'
        }

        return tenths === 1000 ? '100%' : string.format('%.1f%%', tenths / 10)
    }

    const initMultiboard = () => {
        const cols = 4 + (pointsEnabled ? 1 : 0) + (progressionEnabled ? 1 : 0) + (levelEnabled ? 1 : 0)
        const rows = 3 + getUdgEscapers().countMain()

        const getColumnWidth = (col: number) =>
            progressionEnabled && col === getProgressionCol()
                ? PROGRESSION_COLUMN_WIDTH
                : levelEnabled && col === getLevelCol()
                  ? SHORT_COLUMN_WIDTH
                  : STAT_COLUMN_WIDTH

        let otherColumnsWidth = 0

        for (let col = 2; col <= cols; col++) {
            otherColumnsWidth += getColumnWidth(col)
        }

        // A row is as wide as its items, one after the other, and the board as its widest row: the two top rows, their
        // first item wider than a name, left the rows of the players short of the right side. They are given the width
        // of a player row in their first item alone, the name column taking what the lives and the game time need more.
        const nameWidth = RMaxBJ(getLongestNameWidth(), TOP_ROWS_MIN_WIDTH - otherColumnsWidth)
        const rowWidth = nameWidth + otherColumnsWidth

        mb = Natives.UCreateMultiboardBJ(cols, rows, `${globals.scoreboardLabel} - Global`)

        for (let col = 1; col <= cols; col++) {
            for (let row = 1; row <= rows; row++) {
                MultiboardSetItemStyleBJ(mb, col, row, true, false)

                if (row <= 2) {
                    // the lives and the game time
                    MultiboardSetItemWidthBJ(mb, col, row, col === 1 ? rowWidth : 0)
                } else {
                    MultiboardSetItemWidthBJ(mb, col, row, col === 1 ? nameWidth : getColumnWidth(col))
                }
            }
        }

        MultiboardSetItemValueBJ(mb, 1, 3, PLAYER_NAME_HEADER)
        MultiboardSetItemValueBJ(mb, 2, 3, 'Score')
        MultiboardSetItemValueBJ(mb, 3, 3, getSavesOrKillsHeader())
        MultiboardSetItemValueBJ(mb, 4, 3, 'Deaths')
        pointsEnabled && MultiboardSetItemValueBJ(mb, 5, 3, 'Points')
        progressionEnabled && MultiboardSetItemValueBJ(mb, getProgressionCol(), 3, 'Prog')
        levelEnabled && MultiboardSetItemValueBJ(mb, getLevelCol(), 3, 'Level')
    }

    const initLeaderboard = () => {
        // Disabled leaderboard for full -ui support; causes desyncs when used together since they're bound to the same frame and they're both overwriting eachother
        //
        // lb = CreateLeaderboardBJ(GetPlayersAll(), '')
        // LeaderboardAddItemBJ(Player(0), lb, 'Game time', 0)
        // LeaderboardSetPlayerItemStyleBJ(Player(0), lb, true, false, false)
        // LeaderboardAddItemBJ(LIVES_PLAYER, lb, 'Lives', 0)
    }

    const getOrCreateLeaderboard = () => {
        if (lb) return lb

        initLeaderboard()
        return lb!
    }

    const destroyBoards = () => {
        if (mb) {
            DestroyMultiboard(mb)
            mb = null
        }

        if (lb) {
            DestroyLeaderboard(lb)
            lb = null
        }
    }

    const reinitBoards = () => {
        // Hide boards to reset position
        getUdgEscapers().forMainEscapers(escaper => updateVisibility(escaper, false))

        destroyBoards()

        initMultiboard()
        initLeaderboard()

        // Toggle visibility to update board width
        getUdgEscapers().forMainEscapers(escaper => updateVisibility(escaper, true))

        // Restore player visibility state
        getUdgEscapers().forMainEscapers(escaper => {
            updateVisibility(escaper, playerScores[GetPlayerId(escaper.getPlayer())].visible)
        })

        updateBoards()
    }

    /** Whether the boards show the lives, which are off while the race mode is played */
    let areLivesShown = true

    const updateLives = (lives: number) => {
        areLivesShown = ServiceManager.getService('Lives').isEnabled()
        const shown = areLivesShown ? I2S(lives) : '-'
        mb && MultiboardSetItemValueBJ(mb, 1, 1, `${udg_colorCode[6]}Lives: ${shown}`)
        lb && LeaderboardSetPlayerItemValueBJ(LIVES_PLAYER, lb, areLivesShown ? lives : 0)
    }

    const updateGametime = (reinitCheck: boolean) => {
        if (reinitCheck) {
            const currentCount = getUdgEscapers().countMain()

            if (currentCount !== amountOfEscapers) {
                reinitBoards()
                amountOfEscapers = currentCount
            }
        }

        const globalGameTimeStr = GameTime.global.getGameTime()
        const currentGameTimeStr = GameTime.current.getGameTime()
        const speedrunGameTimeStr = GameTime.speedrun.getGameTime()

        for (let i = 0; i < Constants.NB_ESCAPERS; i++) {
            if (GetLocalPlayer() === Natives.UPlayer(i)) {
                const statsMode = playerScores[i].statsMode

                if (statsMode === 'current') {
                    mb && MultiboardSetItemValueBJ(mb, 1, 2, `|Cfffed312Game time: ${currentGameTimeStr}`)
                    lb &&
                        LeaderboardSetPlayerItemLabelBJ(
                            Natives.UPlayer(0),
                            lb,
                            `|Cfffed312Game time: ${currentGameTimeStr}`
                        )
                } else if (statsMode === 'global') {
                    mb && MultiboardSetItemValueBJ(mb, 1, 2, `|Cfffed312Game time: ${globalGameTimeStr}`)
                    lb &&
                        LeaderboardSetPlayerItemLabelBJ(
                            Natives.UPlayer(0),
                            lb,
                            `|Cfffed312Game time: ${globalGameTimeStr}`
                        )
                } else if (statsMode === 'speedrun') {
                    mb && MultiboardSetItemValueBJ(mb, 1, 2, `|Cfffed312Game time: ${speedrunGameTimeStr}`)
                    lb &&
                        LeaderboardSetPlayerItemLabelBJ(
                            Natives.UPlayer(0),
                            lb,
                            `|Cfffed312Game time: ${speedrunGameTimeStr}`
                        )
                }
            }

            if (progressionEnabled) {
                const escaper = getUdgEscapers().get(i)

                if (!escaper) {
                    continue
                }

                const rowIndex = playerLastRowIndex[escaper.getId()]

                if (!rowIndex) {
                    continue
                }

                const playerId = escaper.getEscaperId()
                const colorCode = udg_colorCode[playerId2colorId(playerId)]

                mb &&
                    MultiboardSetItemValueBJ(
                        mb,
                        getProgressionCol(),
                        4 + rowIndex,
                        colorCode + formatProgression(escaper)
                    )

                mb &&
                    levelEnabled &&
                    MultiboardSetItemValueBJ(
                        mb,
                        getLevelCol(),
                        4 + rowIndex,
                        colorCode + getUdgLevels().getCurrentLevel(escaper).getId()
                    )
            }
        }
    }

    /**
     * The rows in the stats mode of the board sorted: the level first and the progression in it (when they are
     * shown), then the score
     */
    let sortedStatsMode: IStatsMode = 'global'

    const playerSort = (a: Escaper, b: Escaper) => {
        if (levelEnabled) {
            const levelA = getUdgLevels().getCurrentLevel(a).getId()
            const levelB = getUdgLevels().getCurrentLevel(b).getId()

            if (levelA !== levelB) {
                return levelA > levelB
            }
        }

        if (progressionEnabled) {
            // as the column shows it, so that two players showing the same percentage are sorted by their score
            const progressionA = getProgressionTenths(a)
            const progressionB = getProgressionTenths(b)

            if (progressionA !== progressionB) {
                return progressionA > progressionB
            }
        }

        const scoreA = getScore(playerScores[GetPlayerId(a.getPlayer())].stats[sortedStatsMode])
        const scoreB = getScore(playerScores[GetPlayerId(b.getPlayer())].stats[sortedStatsMode])

        if (scoreA === scoreB) {
            return GetPlayerId(a.getPlayer()) < GetPlayerId(b.getPlayer())
        } else {
            return scoreA > scoreB
        }
    }

    const updatePlayers = () => {
        if (!mb) return

        let rowIndex = 0

        const sortedArray = MemoryHandler.getEmptyArray<Escaper>()

        for (const [_, escaper] of pairs(getUdgEscapers().getAll())) {
            sortedArray.push(escaper)
        }

        for (let i = 0; i < Constants.NB_ESCAPERS; i++) {
            if (GetLocalPlayer() === Natives.UPlayer(i)) {
                const statsMode = playerScores[i].statsMode

                sortedStatsMode = statsMode
                table.sort(sortedArray, playerSort)

                for (const escaper of sortedArray) {
                    if (escaper.isEscaperSecondary()) {
                        continue
                    }

                    const playerId = escaper.getEscaperId()
                    const playerName = escaper.getDisplayName()

                    const colorCode = udg_colorCode[playerId2colorId(playerId)]
                    const playerScore = playerScores[playerId].stats[statsMode]

                    MultiboardSetItemValueBJ(mb, 1, 4 + rowIndex, colorCode + playerName)
                    MultiboardSetItemValueBJ(mb, 2, 4 + rowIndex, colorCode + getScore(playerScore))
                    MultiboardSetItemValueBJ(
                        mb,
                        3,
                        4 + rowIndex,
                        colorCode + (isRaceModeShown ? playerScore.kills : playerScore.saves)
                    )
                    MultiboardSetItemValueBJ(mb, 4, 4 + rowIndex, colorCode + playerScore.deaths)
                    pointsEnabled && MultiboardSetItemValueBJ(mb, 5, 4 + rowIndex, colorCode + playerScore.points)

                    progressionEnabled &&
                        MultiboardSetItemValueBJ(
                            mb,
                            getProgressionCol(),
                            4 + rowIndex,
                            colorCode + formatProgression(escaper)
                        )

                    levelEnabled &&
                        MultiboardSetItemValueBJ(
                            mb,
                            getLevelCol(),
                            4 + rowIndex,
                            colorCode + getUdgLevels().getCurrentLevel(escaper).getId()
                        )

                    playerLastRowIndex[escaper.getId()] = rowIndex

                    rowIndex++
                }
            }
        }

        MemoryHandler.destroyArray(sortedArray)
    }

    const updateBoards = () => {
        updateGametime(false)
        updateLives(ServiceManager.getService('Lives').get())

        updatePlayers()
    }

    const setVisibility = (escaper: Escaper, visible: boolean) => {
        playerScores[GetPlayerId(escaper.getPlayer())].visible = visible
        updateVisibility(escaper, visible)
    }

    const updateVisibility = (escaper: Escaper, visible: boolean) => {
        const playerMode = playerScores[GetPlayerId(escaper.getPlayer())]

        if (GetLocalPlayer() === escaper.getPlayer()) {
            mb &&
                MultiboardSetTitleText(
                    mb,
                    `${globals.scoreboardLabel} - ${ucfirst(playerMode.statsMode)}` +
                        (getUdgLevels().isNoobEdit() ? ' - ' + udg_colorCode[Constants.RED] + 'Noobedit' + '|r' : '') +
                        (getUdgLevels().isSpeedEdit() ? ' - ' + udg_colorCode[Constants.PURPLE] + 'SPEED' + '|r' : '')
                )

            mb && MultiboardDisplay(mb, !escaper.hideLeaderboard && playerMode.mode === 'multiboard' && visible)
            lb && LeaderboardDisplay(lb, !escaper.hideLeaderboard && playerMode.mode === 'leaderboard' && visible)
        }
    }

    const setMode = (escaper: Escaper, mode: IBoardMode) => {
        playerScores[GetPlayerId(escaper.getPlayer())].mode = mode

        setVisibility(escaper, true)
    }

    const setStatsMode = (escaper: Escaper, statsMode: IStatsMode) => {
        playerScores[GetPlayerId(escaper.getPlayer())].statsMode = statsMode

        updatePlayers()

        setVisibility(escaper, true)
    }

    const increasePlayerScore = (playerId: number, score: 'saves' | 'kills' | 'deaths') => {
        for (const statsMode of statsModes) {
            playerScores[playerId].stats[statsMode][score]++
        }

        updatePlayers()
    }

    const setPointsEnabled = (enabled: boolean) => {
        if (pointsEnabled !== enabled) {
            pointsEnabled = enabled
            reinitBoards()
        }
    }

    const setProgressionEnabled = (enabled: boolean) => {
        if (progressionEnabled !== enabled) {
            progressionEnabled = enabled
            reinitBoards()
        }
    }

    /** Asked for by the level progression; shown anyway while the players are on several levels */
    const setLevelEnabled = (enabled: boolean) => {
        isLevelColumnAsked = enabled
        refreshLevelColumn()
    }

    const onPlayerLevelCompleted = (player: Escaper) => {
        if (pointsEnabled && pointsEarnedOnLevelCompletion > 0) {
            for (const [targetId] of pairs(playerScores)) {
                const targetEscaper = getUdgEscapers().get(targetId)

                if (targetEscaper && sameLevelProgression(player, targetEscaper)) {
                    adjustPlayerPoints(targetId, pointsEarnedOnLevelCompletion)
                }
            }
        }
    }

    const playerMeteorsInLvl: { [levelIdAndPlayerId: string]: number } = {}

    const onPlayerMeteorCompleted = (escaper: Escaper) => {
        if (pointsEnabled && pointsEarnedOnMeteorCompletion > 0) {
            for (const [targetId] of pairs(playerScores)) {
                const targetEscaper = getUdgEscapers().get(targetId)

                if (targetEscaper && sameLevelProgression(escaper, targetEscaper)) {
                    const currentLevel = getUdgLevels().getCurrentLevel(targetEscaper).id

                    if (!playerMeteorsInLvl[`${currentLevel}_${targetId}`]) {
                        playerMeteorsInLvl[`${currentLevel}_${targetId}`] = 0
                    }

                    let pointsToGive = pointsEarnedOnMeteorCompletion

                    if (
                        pointsEarnedOnMeteorCompletionMaxPerLevel > 0 &&
                        pointsToGive + playerMeteorsInLvl[`${currentLevel}_${targetId}`] >
                            pointsEarnedOnMeteorCompletionMaxPerLevel
                    ) {
                        pointsToGive =
                            pointsEarnedOnMeteorCompletionMaxPerLevel -
                            playerMeteorsInLvl[`${currentLevel}_${targetId}`]
                    }

                    // Shouldn't be possible
                    if (pointsToGive < 0) {
                        continue
                    }

                    playerMeteorsInLvl[`${currentLevel}_${targetId}`] += pointsToGive
                    adjustPlayerPoints(targetId, pointsToGive)
                }
            }
        }
    }

    const adjustPlayerPoints = (playerId: number, points: number) => {
        for (const statsMode of statsModes) {
            playerScores[playerId].stats[statsMode].points += points
        }

        updatePlayers()
    }

    const setPlayerPoints = (playerId: number, points: number) => {
        for (const statsMode of statsModes) {
            playerScores[playerId].stats[statsMode].points = points
        }

        updatePlayers()
    }

    const setPointsEarnedOnLevelCompletion = (points: number) => {
        pointsEarnedOnLevelCompletion = points
    }

    const setPointsEarnedOnMeteorCompletion = (points: number) => {
        pointsEarnedOnMeteorCompletion = points
    }

    const setPointsEarnedOnMeteorCompletionMaxPerLevel = (points: number) => {
        pointsEarnedOnMeteorCompletionMaxPerLevel = points
    }

    createTimer(1, true, () => {
        GameTime.global.updateGameTime()
        GameTime.current.updateGameTime()

        let isSliding = false

        for (const [_, escaper] of pairs(getUdgEscapers().getAll())) {
            if (escaper.isSliding()) {
                isSliding = true
                break
            }
        }

        if (isSliding) {
            GameTime.speedrun.updateGameTime()
        }

        // read again for the progression column, the ditch effect and the cameras following the first, each second
        progressionUtils.updateAllPlayerLevelProgressions()

        const hasRaceModeChanged = isRaceModeShown !== raceMode.enabled

        // the lives go and come back with the race mode, and with the level progression it is played in
        if (areLivesShown !== ServiceManager.getService('Lives').isEnabled()) {
            updateLives(ServiceManager.getService('Lives').get())
        }

        if (hasRaceModeChanged) {
            isRaceModeShown = raceMode.enabled
            mb && MultiboardSetItemValueBJ(mb, 3, 3, getSavesOrKillsHeader())
        }

        // the board made again with or without the Level column, which writes every row
        const hasLevelColumnChanged = refreshLevelColumn()

        // the rows sorted again by the progression and the levels just read, or the saves and the kills swapped
        if (!hasLevelColumnChanged && (progressionEnabled || levelEnabled || hasRaceModeChanged)) {
            updatePlayers()
        }
        updateGametime(true)
        handleDitchLogic()

        // by id, the same order on every machine
        for (let escaperId = 0; escaperId < Constants.NB_ESCAPERS; escaperId++) {
            getUdgEscapers().get(escaperId)?.calcProgressionLockCamTarget(true)
        }
    })

    type ITarget = { escaper: Escaper; progression: number }
    const progressionCompare = (a: ITarget, b: ITarget) => b.progression > a.progression

    const ditchEffects: { [escaperId: number]: effect } = {}

    /** The ditch effects of the players not in that set (all of them without one) taken away */
    const removeDitchEffectsExcept = (keep?: { [escaperId: string]: Escaper }) => {
        // by id, in the same order on every machine (not pairs: the handles freed in another order desync)
        for (let escaperId = 0; escaperId < Constants.NB_ESCAPERS; escaperId++) {
            const ditchEffect = ditchEffects[escaperId]
            if (ditchEffect && (!keep || !keep[escaperId])) {
                DestroyEffect(ditchEffect)
                delete ditchEffects[escaperId]
            }
        }
    }

    // Not really multiboard but w/e
    const handleDitchLogic = () => {
        // The "!" tells a hero to go back and save the dead behind it: only in coop, and not in the race mode, where
        // nobody is saved. Elsewhere, and in solo, the ones left from before go (they used to stay over the heroes
        // for good).
        if (!globals.coopModeActive || raceMode.enabled || getUdgLevels().getLevelProgression() === 'solo') {
            removeDitchEffectsExcept()
            return
        }

        const sortedTargets = MemoryHandler.getEmptyArray<ITarget & IDestroyable>()

        for (const [_, escaper] of pairs(getUdgEscapers().getAll())) {
            if (
                AfkMode.isAfk[escaper.getId()] ||
                escaper.hasAutorevive() ||
                // a hero sliding as an effect does slide: the terrain it was last on is read by its own
                // machine alone, and would keep it in or out of the ditch effect there only
                (!escaper.isHeroAsEffect() &&
                    escaper.getLastTerrainType() !== null &&
                    !(escaper.getLastTerrainType() instanceof TerrainTypeSlide)) ||
                !escaper.getHero()
            ) {
                continue
            }

            const target = MemoryHandler.getEmptyObject<ITarget>()
            target.escaper = escaper
            target.progression = progressionUtils.getPlayerCurrentLevelProgression(escaper)
            arrayPush(sortedTargets, target)
        }

        if (sortedTargets.length > 1) {
            table.sort(sortedTargets, progressionCompare)

            const groupedTargets = MemoryHandler.getEmptyArray<ITarget[] & IDestroyable>()

            // Group players with same level progression
            for (const target of sortedTargets) {
                let foundGroup = false

                for (const group of groupedTargets) {
                    if (sameLevelProgression(group[0].escaper, target.escaper)) {
                        arrayPush(group, target)
                        foundGroup = true
                        break
                    }
                }

                if (!foundGroup) {
                    const newGroup = MemoryHandler.getEmptyArray<ITarget>()
                    arrayPush(newGroup, target)
                    arrayPush(groupedTargets, newGroup)
                }
            }

            // Figure out which players should have the ditch effect
            const ditchEffectPlayers = MemoryHandler.getEmptyObject<{ [escaperId: string]: Escaper }>()

            for (const group of groupedTargets) {
                if (group.length < 2) {
                    continue
                }

                let deadPlayer: Escaper | undefined = undefined

                for (const target of group) {
                    const hero = target.escaper.getHero()

                    if (!hero) {
                        continue
                    }

                    if (!target.escaper.isAlive()) {
                        deadPlayer = target.escaper
                        continue
                    }

                    // Only enable when all players behind are dead
                    if (!deadPlayer && target.escaper.isAlive()) {
                        break
                    }

                    if (deadPlayer) {
                        ditchEffectPlayers[target.escaper.getId()] = target.escaper
                        break
                    }
                }
            }

            // Remove ditch effects that are no longer needed
            removeDitchEffectsExcept(ditchEffectPlayers)

            // Create ditch effects that are needed
            // by id, in the same order on every machine
            for (let escaperId = 0; escaperId < Constants.NB_ESCAPERS; escaperId++) {
                const escaper = ditchEffectPlayers[escaperId]
                if (escaper && !ditchEffects[escaper.getId()]) {
                    const hero = escaper.getHero()

                    if (hero) {
                        ditchEffects[escaper.getId()] = Natives.UAddSpecialEffectTargetUnitBJ(
                            'overhead',
                            hero,
                            'AbilitiesSpellsOtherTalkToMeTalkToMe.mdl'
                        )
                    }
                }
            }

            // Cleanup variables
            for (const group of groupedTargets) {
                group.__destroy()
            }

            groupedTargets.__destroy()
            ditchEffectPlayers.__destroy()
        } else {
            // fewer than two players to compare (the others walking, afk, auto-reviving, gone): no ditch effect left
            // standing, where it used to stay over the hero for good
            removeDitchEffectsExcept()
        }

        sortedTargets.__destroy(true)
    }

    return {
        setVisibility,
        setMode,
        setStatsMode,
        increasePlayerScore,
        updateLives,
        resetRoundScores,
        getOrCreateLeaderboard,
        reinitBoards,
        setPointsEnabled,
        setProgressionEnabled,
        setLevelEnabled,
        adjustPlayerPoints,
        setPlayerPoints,
        setPointsEarnedOnLevelCompletion,
        setPointsEarnedOnMeteorCompletion,
        setPointsEarnedOnMeteorCompletionMaxPerLevel,
        onPlayerLevelCompleted,
        onPlayerMeteorCompleted,
        arePointsEnabled: () => pointsEnabled,
        getPointsEarnedOnLevelCompletion: () => pointsEarnedOnLevelCompletion,
        getPointsEarnedOnMeteorCompletion: () => pointsEarnedOnMeteorCompletion,
        getPointsEarnedOnMeteorCompletionMaxPerLevel: () => pointsEarnedOnMeteorCompletionMaxPerLevel,
        // its global ones: setPlayerPoints sets them in every stats mode
        getPlayerPoints: (playerId: number) => playerScores[playerId]?.stats.global.points ?? 0,
    }
}
