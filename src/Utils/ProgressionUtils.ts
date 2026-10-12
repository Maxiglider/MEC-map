import { ServiceManager } from 'Services'
import { IDestroyable, MemoryHandler } from 'Utils/MemoryHandler'
import { String2Ascii } from 'core/01_libraries/Ascii'
import { arrayPush } from 'core/01_libraries/Basic_functions'
import { Constants } from 'core/01_libraries/Constants'
import { udg_colorCode } from 'core/01_libraries/Init_colorCodes'
import { Escaper } from 'core/04_STRUCTURES/Escaper/Escaper'
import {
    getPlayerCurrentLevelMaxProgression,
    getPlayerCurrentLevelProgression,
    resetPlayerCurrentLevelProgression,
} from 'core/04_STRUCTURES/Level/Progression/PlayerLevelProgression'
import {
    calculateProgressionLevelMap,
    recalculateProgressionOfActiveLevels,
} from 'core/04_STRUCTURES/Level/Progression/ProgressionLevelMap'
import { MonsterMultiplePatrols } from 'core/04_STRUCTURES/Monster/MonsterMultiplePatrols'
import { MonsterNoMove } from 'core/04_STRUCTURES/Monster/MonsterNoMove'
import { PROD } from 'env'
import { getUdgLevels, getUdgTerrainTypes, globals } from '../../globals'
import { MonsterSimplePatrol } from '../core/04_STRUCTURES/Monster/MonsterSimplePatrol'
import { playerId2colorId } from '../core/06_COMMANDS/Helpers/Command_functions'
import { Natives } from '../core/wc3_natives_unsecured/Natives'
import { pathingBlockerUtils } from './PathingBlockerUtils'
import { IPoint, createPoint } from './Point'

type Point = { x: number; y: number }
type ITileMap = { [x: number]: { [y: number]: number } }

const initProgressionUtils = () => {
    // todo; use memory handler for all; also make const
    let segments: { [segmentIndex: number]: { x: number; y: number }[] } = {}

    let progressionMap: {
        [x: number]: { [y: number]: { levelIndex: number; progression: number } }
    } = {}

    let levelSegments: { [levelIndex: number]: { numSegments: number; segmentsMaxDistance: number } } = {}

    const debugVariables: {
        debug: boolean
        units: unit[]
        textTags: texttag[]
    } = {
        debug: false,
        units: [],
        textTags: [],
    }

    const init = (props?: { debug?: 'level' | 'distance' | 'bfs' | 'segment'; forcedLevelIndex?: number }) => {
        // clear previous data
        segments = {}
        progressionMap = {}
        levelSegments = {}

        if (debugVariables.debug) {
            for (const u of debugVariables.units) {
                RemoveUnit(u)
            }

            for (const t of debugVariables.textTags) {
                DestroyTextTag(t)
            }

            debugVariables.debug = false
            debugVariables.units = []
            debugVariables.textTags = []
        }

        if (props?.debug) {
            debugVariables.debug = true
        }

        // TODO; use memoryhandler for all
        const tileMap: ITileMap = {}
        const levelMap: ITileMap = {}
        const tts = getUdgTerrainTypes()

        let y = globals.MAP_MIN_Y
        let currentSegment = 0

        while (y <= globals.MAP_MAX_Y) {
            let x = globals.MAP_MIN_X

            while (x <= globals.MAP_MAX_X) {
                const tt = tts.getTerrainType(x, y)

                if (tt && tt.kind === 'slide') {
                    let isNotBlocked = true

                    if (!globals.canSlideOverPathingBlockers) {
                        if (
                            pathingBlockerUtils.isBlocked(x + 32, y + 32) &&
                            pathingBlockerUtils.isBlocked(x + 32 + 64, y + 32) &&
                            pathingBlockerUtils.isBlocked(x + 32, y + 32 + 64) &&
                            pathingBlockerUtils.isBlocked(x + 32 + 64, y + 32 + 64)
                        ) {
                            isNotBlocked = false
                        }
                    }

                    if (isNotBlocked) {
                        if (!tileMap[x]) tileMap[x] = {}

                        // Order matters, from 'oldest' to 'newest'
                        const a = tileMap[x - Constants.LARGEUR_CASE]?.[y - Constants.LARGEUR_CASE]
                        const b = tileMap[x]?.[y - Constants.LARGEUR_CASE]
                        const c = tileMap[x + Constants.LARGEUR_CASE]?.[y - Constants.LARGEUR_CASE]
                        const d = tileMap[x - Constants.LARGEUR_CASE]?.[y]

                        const newValue = a || b || c || d || ++currentSegment

                        tileMap[x][y] = newValue

                        if (!segments[newValue]) segments[newValue] = []
                        arrayPush(segments[newValue], { x, y })

                        const opts = MemoryHandler.getEmptyArray<number>()

                        arrayPush(opts, a)
                        arrayPush(opts, b)
                        arrayPush(opts, c)
                        arrayPush(opts, d)

                        for (const o of opts) {
                            if (o && newValue !== o) {
                                for (const s of segments[o]) {
                                    tileMap[s.x][s.y] = newValue
                                    arrayPush(segments[newValue], s)
                                }

                                // segments[o].__destroy()
                                delete segments[o]
                            }
                        }

                        opts.__destroy()
                    }
                }

                x = x + Constants.LARGEUR_CASE
            }

            y = y + Constants.LARGEUR_CASE
        }

        const addLevelMapPoint = (levelIndex: number, x: number, y: number) => {
            const nx = Math.floor(x / Constants.LARGEUR_CASE) * Constants.LARGEUR_CASE
            const ny = Math.floor(y / Constants.LARGEUR_CASE) * Constants.LARGEUR_CASE

            if (!levelMap[nx]) levelMap[nx] = {}
            levelMap[nx][ny] = levelIndex

            if (props?.debug === 'level') {
                debugVariables.units.push(
                    Natives.UCreateUnit(Natives.UPlayer(levelIndex), String2Ascii('hfoo'), nx, ny, 0)
                )
            }
        }

        const tunnels = MemoryHandler.getEmptyObject<{ [x1_y1: string]: IPoint }>()

        for (const [levelIndex, level] of pairs(getUdgLevels().getAll())) {
            for (const [_, monster] of pairs(level.monsters.getAll())) {
                if (monster instanceof MonsterSimplePatrol) {
                    addLevelMapPoint(levelIndex, (monster.x1 + monster.x2) / 2, (monster.y1 + monster.y2) / 2)
                } else if (monster instanceof MonsterNoMove) {
                    addLevelMapPoint(levelIndex, monster.x, monster.y)
                } else if (monster instanceof MonsterMultiplePatrols) {
                    let prevX = 0
                    let prevY = 0

                    for (let i = 0; i < monster.x.length; i++) {
                        const nextX = monster.x[i]
                        const nextY = monster.y[i]

                        if (i !== 0) {
                            addLevelMapPoint(levelIndex, (prevX + nextX) / 2, (prevY + nextY) / 2)
                        }

                        prevX = nextX
                        prevY = nextY
                    }
                }
            }

            for (const [_, portalMob] of pairs(level.portalMobs.getAll())) {
                const m1 = portalMob.getTriggerMob()
                const m2 = portalMob.getTargetMob()

                if (m1 && m2) {
                    let x1 = undefined
                    let y1 = undefined
                    let x2 = undefined
                    let y2 = undefined

                    // If we ever wanna add 'MonsterMultiplePatrols', we'll have to cross reference all the points
                    if (m1 instanceof MonsterSimplePatrol) {
                        x1 = (m1.x1 + m1.x2) / 2
                        y1 = (m1.y1 + m1.y2) / 2
                    } else if (m1 instanceof MonsterNoMove) {
                        x1 = m1.x
                        y1 = m1.y
                    }

                    if (m2 instanceof MonsterSimplePatrol) {
                        x2 = (m2.x1 + m2.x2) / 2
                        y2 = (m2.y1 + m2.y2) / 2
                    } else if (m2 instanceof MonsterNoMove) {
                        x2 = m2.x
                        y2 = m2.y
                    }

                    if (x1 && y1 && x2 && y2) {
                        const m1x = Math.floor(x1 / Constants.LARGEUR_CASE) * Constants.LARGEUR_CASE
                        const m1y = Math.floor(y1 / Constants.LARGEUR_CASE) * Constants.LARGEUR_CASE
                        const m2x = Math.floor(x2 / Constants.LARGEUR_CASE) * Constants.LARGEUR_CASE
                        const m2y = Math.floor(y2 / Constants.LARGEUR_CASE) * Constants.LARGEUR_CASE

                        tunnels[`${m1x}_${m1y}`] = createPoint(m2x, m2y)
                        tunnels[`${m2x}_${m2y}`] = createPoint(m1x, m1y)

                        addLevelMapPoint(levelIndex, m1x, m1y)
                        addLevelMapPoint(levelIndex, m2x, m2y)

                        if (props?.debug === 'bfs') {
                            debugVariables.units.push(
                                Natives.UCreateUnit(Natives.UPlayer(5), String2Ascii('hfoo'), m1x, m1y, 0)
                            )
                            debugVariables.units.push(
                                Natives.UCreateUnit(Natives.UPlayer(5), String2Ascii('hfoo'), m2x, m2y, 0)
                            )
                        }
                    }
                }
            }

            for (const [_, staticSlide] of pairs(level.staticSlides.getAll())) {
                const m1x =
                    Math.floor((staticSlide.getX1() + staticSlide.getX2()) / 2 / Constants.LARGEUR_CASE) *
                    Constants.LARGEUR_CASE
                const m1y =
                    Math.floor((staticSlide.getY1() + staticSlide.getY2()) / 2 / Constants.LARGEUR_CASE) *
                    Constants.LARGEUR_CASE
                const m2x =
                    Math.floor((staticSlide.getX3() + staticSlide.getX4()) / 2 / Constants.LARGEUR_CASE) *
                    Constants.LARGEUR_CASE
                const m2y =
                    Math.floor((staticSlide.getY3() + staticSlide.getY4()) / 2 / Constants.LARGEUR_CASE) *
                    Constants.LARGEUR_CASE

                tunnels[`${m1x}_${m1y}`] = createPoint(m2x, m2y)
                tunnels[`${m2x}_${m2y}`] = createPoint(m1x, m1y)

                addLevelMapPoint(levelIndex, m1x, m1y)
                addLevelMapPoint(levelIndex, m2x, m2y)

                if (props?.debug === 'bfs') {
                    debugVariables.units.push(
                        Natives.UCreateUnit(Natives.UPlayer(5), String2Ascii('hfoo'), m1x, m1y, 0)
                    )
                    debugVariables.units.push(
                        Natives.UCreateUnit(Natives.UPlayer(5), String2Ascii('hfoo'), m2x, m2y, 0)
                    )
                }
            }
        }

        const directions: (Point & { d: number })[] = [
            { x: -Constants.LARGEUR_CASE, y: 0, d: 1 },
            { x: Constants.LARGEUR_CASE, y: 0, d: 1 },
            { x: 0, y: -Constants.LARGEUR_CASE, d: 1 },
            { x: 0, y: Constants.LARGEUR_CASE, d: 1 },
            { x: -Constants.LARGEUR_CASE, y: -Constants.LARGEUR_CASE, d: 1.414 },
            { x: -Constants.LARGEUR_CASE, y: Constants.LARGEUR_CASE, d: 1.414 },
            { x: Constants.LARGEUR_CASE, y: -Constants.LARGEUR_CASE, d: 1.414 },
            { x: Constants.LARGEUR_CASE, y: Constants.LARGEUR_CASE, d: 1.414 },
        ]

        const BFS_far = (
            point: Point,
            distanceMap?: ITileMap,
            processedSegments?: { [segmentIndex: number]: boolean }
        ) => {
            const visited = MemoryHandler.getEmptyObject<{ [key: string]: boolean }>()
            const visitedTunnel = MemoryHandler.getEmptyObject<{ [key: string]: boolean }>()
            visited[`${point.x}_${point.y}`] = true

            if (distanceMap && props?.debug === 'distance') {
                const u = Natives.UCreateUnit(Natives.UPlayer(0), String2Ascii('hfoo'), point.x, point.y, 0)
                const t = Natives.UCreateTextTagUnitBJ(
                    udg_colorCode[playerId2colorId(0)] + `${0}`,
                    u,
                    -50,
                    8,
                    100,
                    100,
                    100,
                    0
                )

                debugVariables.units.push(u)
                debugVariables.textTags.push(t)
            }

            const queue = MemoryHandler.getEmptyArray<[Point, number]>()
            arrayPush(queue, [point, 0])

            let farthestPoint = point
            let maxDistance = 0

            while (queue.length > 0) {
                const [currentPoint, distance] = queue.shift() as [Point, number]

                if (distance > maxDistance) {
                    maxDistance = distance
                    farthestPoint = currentPoint
                }

                for (const dir of directions) {
                    const newPoint = { x: currentPoint.x + dir.x, y: currentPoint.y + dir.y }
                    const key = `${newPoint.x}_${newPoint.y}`
                    const segmentIndex = tileMap[newPoint.x]?.[newPoint.y]

                    if (segmentIndex && !visited[key]) {
                        visited[key] = true

                        if (processedSegments && !processedSegments[segmentIndex]) {
                            processedSegments[segmentIndex] = true
                        }

                        const newDistance = distance + dir.d

                        arrayPush(queue, [newPoint, newDistance])

                        if (distanceMap) {
                            if (!distanceMap[newPoint.x]) distanceMap[newPoint.x] = {}
                            distanceMap[newPoint.x][newPoint.y] = newDistance

                            if (props?.debug === 'distance') {
                                const u = Natives.UCreateUnit(
                                    Natives.UPlayer(0),
                                    String2Ascii('hfoo'),
                                    newPoint.x,
                                    newPoint.y,
                                    0
                                )
                                debugVariables.units.push(u)

                                // Amount of tags is limited
                                if (debugVariables.units.length % 64 === 0) {
                                    const t = Natives.UCreateTextTagUnitBJ(
                                        udg_colorCode[playerId2colorId(0)] + `${newDistance}`,
                                        u,
                                        -50,
                                        8,
                                        100,
                                        100,
                                        100,
                                        0
                                    )

                                    debugVariables.textTags.push(t)
                                }
                            }
                        }
                    }
                }

                const tunnel = tunnels[`${currentPoint.x}_${currentPoint.y}`]

                if (tunnel && !visitedTunnel[`${tunnel.x}_${tunnel.y}`]) {
                    visitedTunnel[`${tunnel.x}_${tunnel.y}`] = true
                    arrayPush(queue, [tunnel, distance])
                }
            }

            queue.__destroy()
            visited.__destroy()
            visitedTunnel.__destroy()

            return [farthestPoint, maxDistance] as const
        }

        const globalProcessedSegments: { [segmentIndex: number]: boolean } = {}

        for (const [segmentIndex, segment] of pairs(segments)) {
            if (globalProcessedSegments[segmentIndex]) {
                continue
            }

            const distanceMap: ITileMap = {}
            const processedSegments: { [segmentIndex: number]: boolean } = {}

            const [farthestPoint, _] = BFS_far(segment[0])
            const [_2, longestDistance] = BFS_far(farthestPoint, distanceMap, processedSegments)

            if (props?.debug === 'bfs') {
                debugVariables.units.push(
                    Natives.UCreateUnit(Natives.UPlayer(0), String2Ascii('hfoo'), segment[0].x, segment[0].y, 0)
                )
                debugVariables.units.push(
                    Natives.UCreateUnit(Natives.UPlayer(1), String2Ascii('hfoo'), farthestPoint.x, farthestPoint.y, 0)
                )
                debugVariables.units.push(Natives.UCreateUnit(Natives.UPlayer(2), String2Ascii('hfoo'), _2.x, _2.y, 0))
            }

            const mergedSegment = MemoryHandler.getEmptyArray<Point>()

            // Current segment is also added in processedSegments
            for (const [segmentIndex] of pairs(processedSegments)) {
                globalProcessedSegments[segmentIndex] = true

                for (const p of segments[segmentIndex]) {
                    arrayPush(mergedSegment, p)
                }
            }

            let foundLevelIndex = PROD ? -1 : 0

            for (const tile of mergedSegment) {
                const levelIndex = levelMap[tile.x]?.[tile.y]

                if (levelIndex !== undefined) {
                    foundLevelIndex = levelIndex
                    break
                }
            }

            // When reusing segments for multiple levels it only counts for the last level, it was too complicated to make it work for all levels so I allow it to be forced through the API
            if (props?.forcedLevelIndex !== undefined) {
                foundLevelIndex = props.forcedLevelIndex
            }

            if (foundLevelIndex !== -1) {
                if (!levelSegments[foundLevelIndex]) {
                    levelSegments[foundLevelIndex] = { numSegments: 0, segmentsMaxDistance: 0 }
                }

                levelSegments[foundLevelIndex].numSegments++
                levelSegments[foundLevelIndex].segmentsMaxDistance += longestDistance

                for (const tile of mergedSegment) {
                    const progression = distanceMap[tile.x]?.[tile.y]

                    if (!progression) {
                        continue
                    }

                    if (!progressionMap[tile.x]) progressionMap[tile.x] = {}
                    progressionMap[tile.x][tile.y] = {
                        levelIndex: foundLevelIndex,
                        progression,
                    }

                    if (props?.debug === 'segment') {
                        const u = Natives.UCreateUnit(
                            Natives.UPlayer(foundLevelIndex),
                            String2Ascii('hfoo'),
                            tile.x,
                            tile.y,
                            0
                        )
                        debugVariables.units.push(u)

                        // Amount of tags is limited
                        if (debugVariables.units.length % 64 === 0) {
                            const t = Natives.UCreateTextTagUnitBJ(
                                udg_colorCode[playerId2colorId(0)] + `${progression}`,
                                u,
                                -50,
                                8,
                                100,
                                100,
                                100,
                                0
                            )

                            debugVariables.textTags.push(t)
                        }
                    }
                }
            }

            mergedSegment.__destroy()

            // print(`Segment: ${_} distance: ${longestDistance}`)
        }

        tunnels.__destroy(true)

        ServiceManager.getService('Multiboard').setProgressionEnabled(true)

        // the new progression, kept alongside: what made this one be computed again (the game data loaded, the
        // pathing blockers changed, -reinitProgressionMap) applies to it too
        recalculateProgressionOfActiveLevels()
    }

    // Might be in reversed order since we don't know the slide direction at this point
    // From where every machine agrees the hero is: the progression decides who gets the ditch effect, an
    // agent every machine has to make and destroy on the same turn. A hero sliding as an effect is seen
    // at a place of its own by each machine, and crosses another hero at a different moment on each.
    const calculatePlayerProgression = (escaper: Escaper) => {
        if (escaper.isSyncedStaticSliding()) {
            return -1
        }

        const hero = escaper.getHero()

        if (!hero) {
            return -1
        }

        const xHero = Math.floor(escaper.getSyncedHeroX() / Constants.LARGEUR_CASE) * Constants.LARGEUR_CASE
        const yHero = Math.floor(escaper.getSyncedHeroY() / Constants.LARGEUR_CASE) * Constants.LARGEUR_CASE

        const heroProgression = progressionMap[xHero]?.[yHero]

        if (!heroProgression) {
            return -1
        }

        if (heroProgression.levelIndex !== getUdgLevels().getCurrentLevel(escaper).id) {
            return -1
        }

        return Math.round(
            (heroProgression.progression / levelSegments[heroProgression.levelIndex].segmentsMaxDistance) * 100
        )
    }

    const progressionState: { [player: number]: { reverse: boolean; progression: number } & IDestroyable } = {}
    const progressionStateLvl: { [player: number]: { progressionLvl: number } & IDestroyable } = {}

    const resetPlayerProgressionState = (escaper: Escaper, resetLvl?: boolean) => {
        if (progressionState[escaper.getId()]) {
            progressionState[escaper.getId()].__destroy()
            delete progressionState[escaper.getId()]
        }

        if (resetLvl && progressionStateLvl[escaper.getId()]) {
            progressionStateLvl[escaper.getId()].__destroy()
            delete progressionStateLvl[escaper.getId()]
        }
    }

    const calcDisplayedPlayerProgression = (escaper: Escaper) => {
        const nextProgression = calculatePlayerProgression(escaper)

        if (!progressionState[escaper.getId()]) {
            progressionState[escaper.getId()] = MemoryHandler.getEmptyObject()
            progressionState[escaper.getId()].reverse = false
            progressionState[escaper.getId()].progression = -1
        }

        if (nextProgression !== -1) {
            if (progressionState[escaper.getId()].progression === -1) {
                progressionState[escaper.getId()].reverse = nextProgression > 50
            }

            progressionState[escaper.getId()].progression = nextProgression
        }

        // Level
        const nextProgression2 = getLegacyPlayerProgression(escaper)

        if (!progressionStateLvl[escaper.getId()]) {
            progressionStateLvl[escaper.getId()] = MemoryHandler.getEmptyObject()
            progressionStateLvl[escaper.getId()].progressionLvl = -1
        }

        if (nextProgression2 > progressionStateLvl[escaper.getId()].progressionLvl) {
            progressionStateLvl[escaper.getId()].progressionLvl = nextProgression2
        }
    }

    // Doesn't take teleports into consideration (cheat: -t). We don't want this either because its far more likely for a portal at the end of the level which is a valid teleport and you don't want to reverse progression there
    const getLegacyPlayerProgression = (escaper: Escaper) => {
        if (!progressionState[escaper.getId()]) {
            return 0
        }

        if (progressionState[escaper.getId()].progression === -1) {
            return 0
        }

        if (progressionState[escaper.getId()].reverse) {
            return 100 - progressionState[escaper.getId()].progression
        } else {
            return progressionState[escaper.getId()].progression
        }
    }

    const getLegacyPlayerProgressionLvl = (escaper: Escaper) => {
        if (!progressionStateLvl[escaper.getId()]) {
            return 0
        }

        if (progressionStateLvl[escaper.getId()].progressionLvl === -1) {
            return 0
        }

        return progressionStateLvl[escaper.getId()].progressionLvl
    }

    return {
        init,
        calcDisplayedPlayerProgression,
        getLegacyPlayerProgression,
        getLegacyPlayerProgressionLvl,
        resetPlayerProgressionState,
        calculateProgressionLevelMap,
        getPlayerCurrentLevelProgression,
        getPlayerCurrentLevelMaxProgression,
        resetPlayerCurrentLevelProgression,
    }
}

export const progressionUtils = initProgressionUtils()
