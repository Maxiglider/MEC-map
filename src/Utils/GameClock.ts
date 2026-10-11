/**
 * A game clock, the same on every machine at a given turn, unlike os.clock: a time read on the machine of a player,
 * sent in a packet, then read again where that packet comes back on every machine, tells how long it travelled - the
 * same on all of them. Imports nothing, so that anything can read it.
 *
 * Counted by a periodic timer rather than read from the elapsed time of one long timer, which loses precision as it
 * grows: an integer number of periods, exact for 2^31 of them (24 days of milliseconds).
 */
const PERIOD = 0.001

let clock: timer | undefined
let ticks = 0

/** On every machine at once, at the start: a handle made on one machine alone would desync the game */
export const initGameClock = () => {
    if (clock) {
        return
    }

    clock = CreateTimer()
    TimerStart(clock, PERIOD, true, () => {
        ticks++
    })
}

/** In seconds */
export const getGameClockTime = () => ticks * PERIOD
