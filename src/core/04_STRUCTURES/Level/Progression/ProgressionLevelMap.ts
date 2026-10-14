import { Constants } from 'core/01_libraries/Constants'
import { getUdgLevels } from '../../../../../globals'
import type { Monster } from '../../Monster/Monster'
import { tilesOfRect } from '../../TerrainType/TerrainBurn/BurnZone'
import { tileIndexOf, tileIndexTx, tileIndexTy, worldToTile } from '../../Visibility/TileCoordinates'
import type { Level } from '../Level'
import type { SlideAreaBox, StaticSlide } from '../StaticSlide'
import { computeProgressionJumps } from './ProgressionJumps'
import { createNaturalJumps } from './ProgressionNaturalJumps'
import { createProgressionTerrain, isPracticableKind } from './ProgressionTerrain'

/**
 * The progression of a level: a score from 0 to 1 on every practicable tile a hero can reach from its start, 0 in
 * the start zone and 1 in the end zone, growing along the shortest way from one to the other, and along the longer ways
 * the level has too. A tile off the ways has the score of where it leaves them: going to fetch a meteor or to kill a
 * monster neither raises nor lowers it.
 *
 * Found again at every start of the level (Level.activate), from the most open terrain the level can have (see
 * createProgressionTerrain). Every machine computes it the same way at the same moment: the tiles are only ever
 * walked through arrays, in an order coming from the tile indexes and the ids of the level's objects.
 */
export type ProgressionLevelMap = {
    levelId: number
    scores: { [tileIndex: number]: number | undefined }
    /** The tiles having a score, in the order they got it */
    tiles: number[]
    /** The length of the shortest way, in tiles. 0 when none reaches the end */
    shortestLength: number
    endReached: boolean
    /** The tiles of the end zone: of its rects, or the start of the next level */
    endTiles: number[]
    /** By static slide id: what a hero it carries goes from and to, along the line from the middle of its entry */
    staticSlides: {
        [staticSlideId: number]:
            | { entryScore: number; exitScore: number; x: number; y: number; dx: number; dy: number; length2: number }
            | undefined
    }
}

const SQRT2 = SquareRoot(2)

const NEIGHBOUR_DX = [1, -1, 0, 0, 1, 1, -1, -1]
const NEIGHBOUR_DY = [0, 0, 1, -1, 1, -1, 1, -1]
const NEIGHBOUR_COST = [1, 1, 1, 1, SQRT2, SQRT2, SQRT2, SQRT2]

/** The ways of a level looked for, the shortest one included */
const MAX_WAYS = 4
/** How far from a way found, in tiles, the ground is counted near it: the other side of a wide way is no other way */
const WAY_BAND_LENGTH = 6
/** How many times longer the ground near the ways found is counted, looking for another one */
const WAY_BAND_COST = 4
/** Under this many tiles away from the ways found, a way found again is none of its own: no other is left */
const MIN_NEW_WAY_TILES = 3
/** Under this rise of score from where it leaves the ways found to where it comes back, a way is a loop */
const MIN_WAY_SCORE_GAIN = 0.01

/** A binary heap of tiles by distance, the smaller tile index first on a tie: the same order on every machine */
const createHeap = () => {
    const distances: number[] = []
    const tiles: number[] = []

    const isBefore = (i: number, j: number) =>
        distances[i] < distances[j] || (distances[i] === distances[j] && tiles[i] < tiles[j])

    const swap = (i: number, j: number) => {
        const d = distances[i]
        distances[i] = distances[j]
        distances[j] = d
        const t = tiles[i]
        tiles[i] = tiles[j]
        tiles[j] = t
    }

    const push = (distance: number, tile: number) => {
        let i = distances.length
        distances[i] = distance
        tiles[i] = tile

        while (i > 0) {
            const parent = Math.floor((i - 1) / 2)

            if (!isBefore(i, parent)) {
                break
            }

            swap(i, parent)
            i = parent
        }
    }

    /** The closest tile taken out, with its distance */
    const pop = (out: { distance: number; tile: number }) => {
        out.distance = distances[0]
        out.tile = tiles[0]

        const last = distances.length - 1
        distances[0] = distances[last]
        tiles[0] = tiles[last]
        distances.length = last
        tiles.length = last

        let i = 0

        while (true) {
            const left = 2 * i + 1
            const right = left + 1
            let smallest = i

            if (left < last && isBefore(left, smallest)) smallest = left
            if (right < last && isBefore(right, smallest)) smallest = right

            if (smallest === i) {
                break
            }

            swap(i, smallest)
            i = smallest
        }
    }

    return { push, pop, size: () => distances.length }
}

type Edges = { [fromTile: number]: number[] | undefined }

/** to, cost, to, cost… : no table per edge */
const addEdge = (edges: Edges, from: number, to: number, cost: number) => {
    let list = edges[from]

    if (!list) {
        list = []
        edges[from] = list
    }

    list.push(to, cost)
}

/**
 * Every tile a rect reaches into, however little: a hero crossing a thin end rect, with no tile centre inside, has
 * ended the level all along it
 */
const tilesTouchedByRect = (rect: { minX: number; minY: number; maxX: number; maxY: number }) => {
    const tiles: number[] = []

    for (let ty = worldToTile(rect.minY); ty <= worldToTile(rect.maxY); ty++) {
        for (let tx = worldToTile(rect.minX); tx <= worldToTile(rect.maxX); tx++) {
            tiles.push(tileIndexOf(tx, ty))
        }
    }

    return tiles
}

const tilesOfBoxes = (boxes: SlideAreaBox[]) => {
    const tiles: number[] = []
    const has: { [tileIndex: number]: boolean | undefined } = {}

    for (const box of boxes) {
        // a box only touching a tile by its border does not count it
        for (let ty = worldToTile(box.y1 + 1); ty <= worldToTile(box.y2 - 1); ty++) {
            for (let tx = worldToTile(box.x1 + 1); tx <= worldToTile(box.x2 - 1); tx++) {
                const tileIndex = tileIndexOf(tx, ty)

                if (!has[tileIndex]) {
                    has[tileIndex] = true
                    tiles.push(tileIndex)
                }
            }
        }
    }

    return tiles
}

/** The tiles under every place a monster can be at, and the ones around them: a hero meets it from there */
const tilesAroundMonster = (monster: Monster) => {
    const tiles: number[] = []
    const has: { [tileIndex: number]: boolean | undefined } = {}

    monster.forEachPossiblePosition((x, y) => {
        const tx = worldToTile(x)
        const ty = worldToTile(y)

        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                const tileIndex = tileIndexOf(tx + dx, ty + dy)

                if (!has[tileIndex]) {
                    has[tileIndex] = true
                    tiles.push(tileIndex)
                }
            }
        }
    })

    return tiles
}

const tilesUnderMonster = (monster: Monster) => {
    const tiles: number[] = []
    const has: { [tileIndex: number]: boolean | undefined } = {}

    monster.forEachPossiblePosition((x, y) => {
        const tileIndex = tileIndexOf(worldToTile(x), worldToTile(y))

        if (!has[tileIndex]) {
            has[tileIndex] = true
            tiles.push(tileIndex)
        }
    })

    return tiles
}

const sortedIds = (data: { [id: number]: unknown }) => {
    const ids: number[] = []

    for (const [id] of pairs(data)) {
        ids.push(id)
    }

    ids.sort((a, b) => a - b)

    return ids
}

/**
 * One way of a portal mob: a hero touching one of its mobs comes out of the other one. `around` is the ground around
 * the arrival, which tells whether anything else reaches it.
 */
type PortalWay = { from: number[]; to: number[]; around: number[] }

const getPortalWays = (level: Level): PortalWay[] => {
    const ways: PortalWay[] = []
    const portalMobs = level.portalMobs.getAll()

    for (const id of sortedIds(portalMobs)) {
        const portalMob = portalMobs[id]
        const triggerMob = portalMob.getTriggerMob()
        const targetMob = portalMob.getTargetMob()

        if (!triggerMob || !targetMob || triggerMob.isDeleted() || targetMob.isDeleted()) {
            continue
        }

        const aroundTrigger = tilesAroundMonster(triggerMob)
        const aroundTarget = tilesAroundMonster(targetMob)

        ways.push({ from: aroundTrigger, to: tilesUnderMonster(targetMob), around: aroundTarget })

        if (!portalMob.isOneWay()) {
            ways.push({ from: aroundTarget, to: tilesUnderMonster(triggerMob), around: aroundTrigger })
        }
    }

    return ways
}

type StaticSlideTiles = { staticSlide: StaticSlide; entryTiles: number[]; exitTiles: number[] }

/**
 * Computes the progression of a level from its start zone to its end zone, and keeps it for the level, replacing the
 * one it had. Undefined, and none kept, for a level without a start or without anything to reach.
 *
 * - The start zone is the tiles whose centre is in the start rect, the end zone every tile the end rect and the rect
 *   teleporting to the end reach into. Without an end, the start of the next level is the end.
 * - A hero goes from a practicable tile to the 8 around it, through the corner for a diagonal step: only pathing
 *   blockers walling both tiles it cuts between stop it.
 * - A static slide takes it from any tile of its entry to any tile of its exit, for the length between their middles.
 *   Both areas count as practicable, but for their tiles of a death terrain (death, burn, teleport).
 * - A jump pad throws it over the tiles it could not be on otherwise (see computeProgressionJumps), and so does the
 *   ground it slides off (see createNaturalJumps).
 * - The end zone is where the level ends: nothing is reached through it, the next level often starting there.
 * - The other ways of the level are looked for too, each the shortest one again with the ground near the ways
 *   already found counted longer: away from them, one goes from the score of where it leaves them to the one of
 *   where it comes back, by its length. A way the heroes may take scores up along it, however much shorter another
 *   one is.
 * - Any other tile keeps the score of the closest tile of a way: going to fetch a meteor, into a dead end or back
 *   behind the start neither raises nor lowers it.
 * - A portal mob is only taken when nothing else reaches where it leads: its arrival then gets the score of its
 *   departure, every tile under any place its arrival mob can be at.
 */
export const calculateProgressionLevelMap = (level: Level): ProgressionLevelMap | undefined => {
    const startTime = os.clock()
    lastNaturalJumpsStats = { seconds: 0, nbSimulations: 0 }
    const map = computeProgressionLevelMap(level)

    progressionTimings[level.getId()] = {
        seconds: os.clock() - startTime,
        nbTiles: map ? map.tiles.length : 0,
        naturalJumpsSeconds: lastNaturalJumpsStats.seconds,
        nbNaturalJumpSimulations: lastNaturalJumpsStats.nbSimulations,
    }

    notifyProgressionLevelMapChanged(level.getId())

    return map
}

const computeProgressionLevelMap = (level: Level): ProgressionLevelMap | undefined => {
    delete progressionLevelMaps[level.getId()]

    const start = level.getStart()

    if (!start) {
        return undefined
    }

    const terrain = createProgressionTerrain(level)

    const startTiles = tilesOfRect(start)
    const endCandidates: number[] = []
    const isEndCandidate: { [tileIndex: number]: boolean | undefined } = {}

    const addEndTiles = (tiles: number[]) => {
        for (const tileIndex of tiles) {
            if (!isEndCandidate[tileIndex]) {
                isEndCandidate[tileIndex] = true
                endCandidates.push(tileIndex)
            }
        }
    }

    const end = level.getEnd()
    const tpForEnd = level.getTpForEnd()

    end && addEndTiles(tilesTouchedByRect(end))
    tpForEnd && addEndTiles(tilesTouchedByRect(tpForEnd))

    if (!end && !tpForEnd) {
        const nextStart = getUdgLevels()
            .get(level.getId() + 1)
            ?.getStart()
        nextStart && addEndTiles(tilesOfRect(nextStart))
    }

    // a tile of the end zone no hero can be on (a death terrain the end rect reaches into) is not part of it, unless
    // none of the zone is practicable: the end is then where the map puts it
    const endTiles: number[] = []
    const isEndTile: { [tileIndex: number]: boolean | undefined } = {}

    for (const tileIndex of endCandidates) {
        if (terrain.isPracticable(tileIndex)) {
            isEndTile[tileIndex] = true
            endTiles.push(tileIndex)
        }
    }

    if (endTiles.length === 0) {
        for (const tileIndex of endCandidates) {
            isEndTile[tileIndex] = true
            endTiles.push(tileIndex)
        }
    }

    for (const tileIndex of startTiles) terrain.force(tileIndex)
    for (const tileIndex of endTiles) terrain.force(tileIndex)

    // the edges every way of the level gives besides the steps: static slides and jumps
    const edges: Edges = {}

    const staticSlideTiles: StaticSlideTiles[] = []

    /** A tile of a static slide area, forced practicable unless its terrain kills: one MEC knows no terrain type of is kept */
    const isStaticSlideAreaTile = (tileIndex: number) => {
        const kind = terrain.kindAt(tileIndex)

        return kind === undefined || isPracticableKind(kind)
    }
    const staticSlides = level.staticSlides.getAll()

    for (const id of sortedIds(staticSlides)) {
        const staticSlide = staticSlides[id]
        // an area reaching over a death terrain does not save the hero there
        const entryTiles = tilesOfBoxes(staticSlide.getEntryBoxes()).filter(tile => isStaticSlideAreaTile(tile))
        const exitTiles = tilesOfBoxes(staticSlide.getExitBoxes()).filter(tile => isStaticSlideAreaTile(tile))

        if (entryTiles.length === 0 || exitTiles.length === 0) {
            continue
        }

        for (const tileIndex of entryTiles) terrain.force(tileIndex)
        for (const tileIndex of exitTiles) terrain.force(tileIndex)

        const dx = (staticSlide.getX3() + staticSlide.getX4() - staticSlide.getX1() - staticSlide.getX2()) / 2
        const dy = (staticSlide.getY3() + staticSlide.getY4() - staticSlide.getY1() - staticSlide.getY2()) / 2
        const cost = SquareRoot(dx * dx + dy * dy) / Constants.LARGEUR_CASE

        for (const from of entryTiles) {
            for (const to of exitTiles) {
                addEdge(edges, from, to, cost)
            }
        }

        staticSlideTiles.push({ staticSlide, entryTiles, exitTiles })
    }

    // after the static slides forced their areas: a jump may land on one
    const jumps = computeProgressionJumps(level, terrain)

    for (const jump of jumps) {
        addEdge(edges, jump.from, jump.to, jump.cost)
    }

    // the jumps the ground gives, read from a tile the first time a hero is counted on it
    const naturalJumps = createNaturalJumps(terrain)
    const hasNaturalJumps: { [tileIndex: number]: boolean | undefined } = {}

    // the portal mobs taken, added as they are: the second pass follows them too
    const portalEdges: Edges = {}

    const forEachEdge = (tile: number, edgeCb: (to: number, cost: number) => void) => {
        const tx = tileIndexTx(tile)
        const ty = tileIndexTy(tile)

        // a hero in the end zone is done with the level: from there it only goes to the rest of the zone, the next
        // level often starting right there
        const cb = isEndTile[tile]
            ? (to: number, cost: number) => {
                  isEndTile[to] && edgeCb(to, cost)
              }
            : edgeCb

        if (!hasNaturalJumps[tile]) {
            hasNaturalJumps[tile] = true

            for (const jump of naturalJumps.jumpsFrom(tile)) {
                addEdge(edges, jump.from, jump.to, jump.cost)
                jumps.push(jump)
            }
        }

        for (let i = 0; i < 8; i++) {
            const to = tileIndexOf(tx + NEIGHBOUR_DX[i], ty + NEIGHBOUR_DY[i])

            if (!terrain.isPracticable(to)) {
                continue
            }

            // a diagonal step goes through the corner, the terrain of a place being the one of the closest tile: the
            // two tiles it cuts between only stop it when pathing blockers wall both, as the slide does
            if (
                i >= 4 &&
                terrain.isWalledFor(tileIndexOf(tx + NEIGHBOUR_DX[i], ty), terrain.kindAt(tile)) &&
                terrain.isWalledFor(tileIndexOf(tx, ty + NEIGHBOUR_DY[i]), terrain.kindAt(tile))
            ) {
                continue
            }

            cb(to, NEIGHBOUR_COST[i])
        }

        const list = edges[tile]

        if (list) {
            for (let k = 0; k < list.length; k += 2) {
                cb(list[k], list[k + 1])
            }
        }

        const portalList = portalEdges[tile]

        if (portalList) {
            for (let k = 0; k < portalList.length; k += 2) {
                cb(portalList[k], portalList[k + 1])
            }
        }
    }

    // first pass: the distance of every tile from the start zone
    const distances: { [tileIndex: number]: number | undefined } = {}
    const previous: { [tileIndex: number]: number | undefined } = {}
    const reachedTiles: number[] = []
    const isReached: { [tileIndex: number]: boolean | undefined } = {}
    const heap = createHeap()
    const popped = { distance: 0, tile: 0 }

    const seed = (tileIndex: number, distance: number, from: number | undefined) => {
        const known = distances[tileIndex]

        if (known === undefined || distance < known) {
            distances[tileIndex] = distance
            previous[tileIndex] = from
            heap.push(distance, tileIndex)
        }
    }

    const runDistances = () => {
        while (heap.size() > 0) {
            heap.pop(popped)
            const distance = popped.distance
            const tile = popped.tile

            if (distance > (distances[tile] as number)) {
                continue
            }

            if (!isReached[tile]) {
                isReached[tile] = true
                reachedTiles.push(tile)
            }

            forEachEdge(tile, (to, cost) => seed(to, distance + cost, tile))
        }
    }

    for (const tileIndex of startTiles) {
        seed(tileIndex, 0, undefined)
    }

    runDistances()

    // a portal mob only where nothing else goes, which may change once another one is taken
    const portalWays = getPortalWays(level)
    const isPortalWayTaken: boolean[] = []
    let hasTakenPortal = true

    while (hasTakenPortal) {
        hasTakenPortal = false

        for (let w = 0; w < portalWays.length; w++) {
            const way = portalWays[w]

            if (isPortalWayTaken[w]) {
                continue
            }

            let departure: number | undefined = undefined

            for (const tileIndex of way.from) {
                const distance = distances[tileIndex]

                if (
                    distance !== undefined &&
                    (departure === undefined || distance < (distances[departure] as number))
                ) {
                    departure = tileIndex
                }
            }

            if (departure === undefined || way.around.some(tileIndex => distances[tileIndex] !== undefined)) {
                continue
            }

            isPortalWayTaken[w] = true
            hasTakenPortal = true

            for (const tileIndex of way.to) {
                addEdge(portalEdges, departure, tileIndex, 0)
                seed(tileIndex, distances[departure] as number, departure)
            }

            runDistances()
        }
    }

    if (reachedTiles.length === 0) {
        lastNaturalJumpsStats = naturalJumps.getStats()
        naturalJumps.destroy()
        return undefined
    }

    // the end of the shortest way: the closest end tile, or the farthest tile reached when no end is
    let wayEnd: number | undefined = undefined

    for (const tileIndex of endTiles) {
        const distance = distances[tileIndex]

        if (distance !== undefined && (wayEnd === undefined || distance < (distances[wayEnd] as number))) {
            wayEnd = tileIndex
        }
    }

    const endReached = wayEnd !== undefined

    if (wayEnd === undefined) {
        for (const tileIndex of reachedTiles) {
            if (wayEnd === undefined || (distances[tileIndex] as number) > (distances[wayEnd] as number)) {
                wayEnd = tileIndex
            }
        }
    }

    const shortestLength = distances[wayEnd as number] as number

    // second pass: the tiles of the shortest way scored by their distance
    const wayScores: { [tileIndex: number]: number | undefined } = {}
    /** The tiles of a way having a score, in the order they got it */
    const scoredWayTiles: number[] = []
    const wayTiles: number[] = []
    let wayTile: number | undefined = wayEnd

    while (wayTile !== undefined) {
        wayTiles.push(wayTile)
        wayTile = previous[wayTile]
    }

    wayTiles.reverse()

    for (const tileIndex of wayTiles) {
        wayScores[tileIndex] = shortestLength > 0 ? Math.min(1, (distances[tileIndex] as number) / shortestLength) : 1
        scoredWayTiles.push(tileIndex)
    }

    // the ground near the ways found: closer than WAY_BAND_LENGTH to one, with the score of the closest of its tiles
    const bandDistances: { [tileIndex: number]: number | undefined } = {}
    const bandScores: { [tileIndex: number]: number | undefined } = {}

    const extendBand = (tiles: number[], tileScores: number[]) => {
        for (let k = 0; k < tiles.length; k++) {
            const tileIndex = tiles[k]

            if (bandDistances[tileIndex] !== 0) {
                bandDistances[tileIndex] = 0
                bandScores[tileIndex] = tileScores[k]
                heap.push(0, tileIndex)
            }
        }

        while (heap.size() > 0) {
            heap.pop(popped)
            const distance = popped.distance
            const tile = popped.tile

            if (distance > (bandDistances[tile] as number)) {
                continue
            }

            forEachEdge(tile, (to, cost) => {
                const known = bandDistances[to]

                if (
                    isReached[to] &&
                    distance + cost <= WAY_BAND_LENGTH &&
                    (known === undefined || distance + cost < known)
                ) {
                    bandDistances[to] = distance + cost
                    bandScores[to] = bandScores[tile]
                    heap.push(distance + cost, to)
                }
            })
        }
    }

    extendBand(
        wayTiles,
        wayTiles.map(tileIndex => wayScores[tileIndex] as number)
    )

    // third pass, the end reached: the other ways of the level, each the shortest one again with the ground near the
    // ways already found made WAY_BAND_COST times longer. Where it goes away from them, it is scored from the score of
    // where it leaves them to the one of where it comes back, by its length: a longer way the heroes may well take
    // goes up as they go along it, however much shorter another one is. What comes back no further than where it
    // left is a loop, or the other side of a wide way, and stays without
    if (endReached && shortestLength > 0) {
        for (let w = 1; w < MAX_WAYS; w++) {
            const penalizedDistances: { [tileIndex: number]: number | undefined } = {}
            const lengths: { [tileIndex: number]: number | undefined } = {}
            const otherPrevious: { [tileIndex: number]: number | undefined } = {}

            for (const tileIndex of startTiles) {
                if (isReached[tileIndex]) {
                    penalizedDistances[tileIndex] = 0
                    lengths[tileIndex] = 0
                    heap.push(0, tileIndex)
                }
            }

            while (heap.size() > 0) {
                heap.pop(popped)
                const distance = popped.distance
                const tile = popped.tile

                if (distance > (penalizedDistances[tile] as number)) {
                    continue
                }

                forEachEdge(tile, (to, cost) => {
                    if (!isReached[to]) {
                        return
                    }

                    const penalized = distance + (bandDistances[to] !== undefined ? cost * WAY_BAND_COST : cost)
                    const known = penalizedDistances[to]

                    if (known === undefined || penalized < known) {
                        penalizedDistances[to] = penalized
                        lengths[to] = (lengths[tile] as number) + cost
                        otherPrevious[to] = tile
                        heap.push(penalized, to)
                    }
                })
            }

            let otherEnd: number | undefined = undefined

            for (const tileIndex of endTiles) {
                const distance = penalizedDistances[tileIndex]

                if (
                    distance !== undefined &&
                    (otherEnd === undefined || distance < (penalizedDistances[otherEnd] as number))
                ) {
                    otherEnd = tileIndex
                }
            }

            const otherWay: number[] = []
            let otherTile: number | undefined = otherEnd

            while (otherTile !== undefined) {
                otherWay.push(otherTile)
                otherTile = otherPrevious[otherTile]
            }

            otherWay.reverse()

            let nbNewTiles = 0

            for (const tileIndex of otherWay) {
                if (bandDistances[tileIndex] === undefined) {
                    nbNewTiles++
                }
            }

            // nothing new: no way is left
            if (nbNewTiles < MIN_NEW_WAY_TILES) {
                break
            }

            const newTiles: number[] = []
            const newScores: number[] = []
            let i = 0

            while (i < otherWay.length) {
                if (bandDistances[otherWay[i]] !== undefined) {
                    i++
                    continue
                }

                let j = i

                while (j < otherWay.length && bandDistances[otherWay[j]] === undefined) {
                    j++
                }

                // from the start or a way found, to the end or a way found
                const before = i > 0 ? otherWay[i - 1] : undefined
                const after = j < otherWay.length ? otherWay[j] : undefined
                const fromScore = before !== undefined ? (bandScores[before] as number) : 0
                const toScore = after !== undefined ? (bandScores[after] as number) : 1
                const fromLength = before !== undefined ? (lengths[before] as number) : 0
                const toLength = lengths[after !== undefined ? after : otherWay[otherWay.length - 1]] as number
                const isWay = toScore - fromScore >= MIN_WAY_SCORE_GAIN && toLength > fromLength

                for (let k = i; k < j; k++) {
                    const tileIndex = otherWay[k]
                    const score = isWay
                        ? fromScore +
                          ((toScore - fromScore) * ((lengths[tileIndex] as number) - fromLength)) /
                              (toLength - fromLength)
                        : fromScore

                    if (isWay) {
                        wayScores[tileIndex] = score
                        scoredWayTiles.push(tileIndex)
                    }

                    // a loop too, not to be found again
                    newTiles.push(tileIndex)
                    newScores.push(score)
                }

                i = j
            }

            extendBand(newTiles, newScores)
        }
    }

    // fourth pass: every other tile takes the score of the closest tile of a way it is reached from. Going to fetch a
    // meteor, into a dead end or back behind the start neither raises nor lowers it
    const scores: { [tileIndex: number]: number | undefined } = {}
    const scoredTiles: number[] = []
    const closeness: { [tileIndex: number]: number | undefined } = {}
    const inheritedScores: { [tileIndex: number]: number | undefined } = {}

    for (const tileIndex of scoredWayTiles) {
        closeness[tileIndex] = 0
        inheritedScores[tileIndex] = wayScores[tileIndex]
        heap.push(0, tileIndex)
    }

    while (heap.size() > 0) {
        heap.pop(popped)
        const distance = popped.distance
        const tile = popped.tile

        if (distance > (closeness[tile] as number)) {
            continue
        }

        if (scores[tile] === undefined) {
            scores[tile] = inheritedScores[tile]
            scoredTiles.push(tile)
        }

        forEachEdge(tile, (to, cost) => {
            if (!isReached[to]) {
                return
            }

            const known = closeness[to]

            if (known === undefined || distance + cost < known) {
                closeness[to] = distance + cost
                inheritedScores[to] = inheritedScores[tile]
                heap.push(distance + cost, to)
            }
        })
    }

    lastNaturalJumpsStats = naturalJumps.getStats()
    naturalJumps.destroy()

    for (const tileIndex of startTiles) {
        if (scores[tileIndex] !== undefined) scores[tileIndex] = 0
    }

    for (const tileIndex of endTiles) {
        if (scores[tileIndex] !== undefined) scores[tileIndex] = 1
    }

    // the tiles a jump flies over, between the score of its pad and the one of its landing: the lowest of the jumps
    // going forward, a hero in the air there being on any of them
    const flownScores: { [tileIndex: number]: number | undefined } = {}
    const flownTiles: number[] = []

    for (const jump of jumps) {
        const fromScore = scores[jump.from]
        const toScore = scores[jump.to]

        if (fromScore === undefined || toScore === undefined || toScore < fromScore) {
            continue
        }

        for (let k = 0; k < jump.flownTiles.length; k++) {
            const tileIndex = jump.flownTiles[k]

            if (scores[tileIndex] !== undefined) {
                continue
            }

            const score = fromScore + (toScore - fromScore) * jump.flownRatios[k]
            const known = flownScores[tileIndex]

            if (known === undefined) {
                flownTiles.push(tileIndex)
            }

            if (known === undefined || score < known) {
                flownScores[tileIndex] = score
            }
        }
    }

    for (const tileIndex of flownTiles) {
        scores[tileIndex] = flownScores[tileIndex]
        scoredTiles.push(tileIndex)
    }

    // a hero a static slide carries goes from the score of its entry to the one of its exit
    const staticSlideProgressions: ProgressionLevelMap['staticSlides'] = {}

    for (const { staticSlide, entryTiles, exitTiles } of staticSlideTiles) {
        const lowestScore = (tiles: number[]) => {
            let lowest: number | undefined = undefined

            for (const tileIndex of tiles) {
                const score = scores[tileIndex]

                if (score !== undefined && (lowest === undefined || score < lowest)) {
                    lowest = score
                }
            }

            return lowest
        }

        const entryScore = lowestScore(entryTiles)
        const exitScore = lowestScore(exitTiles)

        if (entryScore === undefined || exitScore === undefined || staticSlide.id === undefined) {
            continue
        }

        const x = (staticSlide.getX1() + staticSlide.getX2()) / 2
        const y = (staticSlide.getY1() + staticSlide.getY2()) / 2
        const dx = (staticSlide.getX3() + staticSlide.getX4()) / 2 - x
        const dy = (staticSlide.getY3() + staticSlide.getY4()) / 2 - y

        staticSlideProgressions[staticSlide.id] = {
            entryScore,
            exitScore: Math.max(entryScore, exitScore),
            x,
            y,
            dx,
            dy,
            length2: dx * dx + dy * dy,
        }
    }

    const map: ProgressionLevelMap = {
        levelId: level.getId(),
        scores,
        tiles: scoredTiles,
        shortestLength: endReached ? shortestLength : 0,
        endReached,
        endTiles,
        staticSlides: staticSlideProgressions,
    }

    progressionLevelMaps[level.getId()] = map

    return map
}

const progressionLevelMaps: { [levelId: number]: ProgressionLevelMap | undefined } = {}

/**
 * Local: how long the last computation of a level's progression took on this machine, its natural jumps included.
 * Told by the debug only, nothing synced may read it: the clock of each machine is its own
 */
export type ProgressionTiming = {
    seconds: number
    nbTiles: number
    naturalJumpsSeconds: number
    nbNaturalJumpSimulations: number
}

const progressionTimings: { [levelId: number]: ProgressionTiming | undefined } = {}
let lastNaturalJumpsStats = { seconds: 0, nbSimulations: 0 }

export const getProgressionTiming = (levelId: number) => progressionTimings[levelId]

/** Told the id of a level whose progression was computed again or dropped, on every machine at once */
const progressionLevelMapListeners: ((levelId: number) => void)[] = []

export const onProgressionLevelMapChanged = (listener: (levelId: number) => void) => {
    progressionLevelMapListeners.push(listener)
}

const notifyProgressionLevelMapChanged = (levelId: number) => {
    for (const listener of progressionLevelMapListeners) {
        listener(levelId)
    }
}

export const getProgressionLevelMap = (levelId: number) => progressionLevelMaps[levelId]

/** The level ended: its progression is computed again when it starts again */
export const clearProgressionLevelMap = (level: Level) => {
    delete progressionLevelMaps[level.getId()]
    notifyProgressionLevelMapChanged(level.getId())
}

/** The progression of every level being played computed again, by level id: the same order on every machine */
export const recalculateProgressionOfActiveLevels = () => {
    for (let levelId = 0; levelId <= getUdgLevels().getLastLevelId(); levelId++) {
        const level = getUdgLevels().get(levelId)

        if (level?.isActivated()) {
            calculateProgressionLevelMap(level)
        }
    }
}

/**
 * The score of a place in a level's progression: the one of its tile, or, for a hero a static slide carries, how
 * far along the lane it is between the scores of its entry and its exit. Undefined where the level has none.
 */
export const getProgressionScoreAt = (
    map: ProgressionLevelMap,
    x: number,
    y: number,
    staticSlideId: number
): number | undefined => {
    const staticSlide = staticSlideId >= 0 ? map.staticSlides[staticSlideId] : undefined

    if (staticSlide) {
        const along =
            staticSlide.length2 > 0
                ? ((x - staticSlide.x) * staticSlide.dx + (y - staticSlide.y) * staticSlide.dy) / staticSlide.length2
                : 1
        const ratio = along < 0 ? 0 : along > 1 ? 1 : along

        return staticSlide.entryScore + (staticSlide.exitScore - staticSlide.entryScore) * ratio
    }

    return map.scores[tileIndexOf(worldToTile(x), worldToTile(y))]
}
