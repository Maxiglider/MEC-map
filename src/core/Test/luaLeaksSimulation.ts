import { Timer } from 'w3ts'
import { createTimer } from '../../Utils/mapUtils'
import { Text } from '../01_libraries/Text'

/**
 * -simulateLuaLeaks: the garbage MemoryHandler is there to spare, made on purpose and in bulk, to see what Warcraft III
 * does with it today.
 *
 * Every tick, tables are made and let go at once, as code not using the pool does in its hot paths: objects with a few
 * fields, small arrays, closures, and strings made by concatenation. Nothing keeps them, so they are garbage the moment
 * the next one is made: what grows is what the garbage collector has not freed yet.
 *
 * `collectgarbage` cannot be called since patch 1.32, so the memory of the Lua state is not told from here: it is
 * read on the Warcraft III process. What is told is the time making them takes, read from os.clock - the collector
 * working in steps as tables are made, it is in that time too: a collector falling behind shows as making them taking
 * longer, or as ticks much longer than the others. Made the same on every machine, and never walked: nothing synced
 * depends on it, the collector running at its own pace on each machine whatever is done.
 */

const TICK_PERIOD = 0.05
const REPORT_PERIOD = 5
export const DEFAULT_LEAKED_TABLES_PER_SECOND = 100000

let tickTimer: Timer | null = null
let reportTimer: Timer | null = null

let madeSinceReport = 0
let secondsSinceReport = 0
let longestTickSeconds = 0

export const stopLuaLeaksSimulation = () => {
    tickTimer?.destroy()
    tickTimer = null
    reportTimer?.destroy()
    reportTimer = null
}

/** What each round leaves to the collector: an object, an array, a closure and a string */
const TABLES_PER_ROUND = 4

/** Counted on from round to round: a string already made is found again rather than made, Lua interning them */
let round = 0

const makeGarbage = (rounds: number) => {
    for (let i = 0; i < rounds; i++) {
        round++
        const n = round
        const lastObject = { x: n, y: n * 2, label: 'leak' }
        const lastArray = [n, n + 1, n + 2, n + 3]
        const lastClosure = () => n + lastArray!.length
        const lastString = 'leak ' + n + ' ' + lastClosure()
    }
}

export const startLuaLeaksSimulation = (tablesPerSecond: number) => {
    stopLuaLeaksSimulation()

    const roundsPerTick = Math.max(1, Math.floor((tablesPerSecond * TICK_PERIOD) / TABLES_PER_ROUND))

    madeSinceReport = 0
    secondsSinceReport = 0
    longestTickSeconds = 0

    tickTimer = createTimer(TICK_PERIOD, true, () => {
        const start = os.clock()

        makeGarbage(roundsPerTick)

        const seconds = os.clock() - start
        secondsSinceReport += seconds
        longestTickSeconds = Math.max(longestTickSeconds, seconds)
        madeSinceReport += roundsPerTick * TABLES_PER_ROUND
    })

    reportTimer = createTimer(REPORT_PERIOD, true, () => {
        Text.mkA(
            `Lua leaks: ${R2I(madeSinceReport / REPORT_PERIOD)} tables made and let go per second (strings counted), ` +
                `taking ${string.format('%.1f', (secondsSinceReport * 1000) / REPORT_PERIOD)} ms of every second, ` +
                `the longest tick ${string.format('%.1f', longestTickSeconds * 1000)} ms`
        )

        madeSinceReport = 0
        secondsSinceReport = 0
        longestTickSeconds = 0
    })
}
