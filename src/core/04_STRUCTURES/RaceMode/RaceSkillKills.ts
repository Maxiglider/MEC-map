/**
 * What happens to a unit of a race skill - a banana, a shell - once it has killed a hero: it goes, unless it pierces.
 * Keyed by handle id and only ever read by key, never walked. A module that imports nothing, so that the death of a
 * hero can tell it without pulling the race mode in.
 */
const onKillHandlers: { [handleId: number]: (() => void) | undefined } = {}

export const setOnKillHandler = (u: unit, onKill: () => void) => {
    onKillHandlers[GetHandleId(u)] = onKill
}

/** Before the unit goes: its handle id will be given to another unit */
export const clearOnKillHandler = (u: unit) => {
    onKillHandlers[GetHandleId(u)] = undefined
}

/** Called on every machine, as the death of a hero by contact is */
export const onUnitKilledHero = (u: unit) => {
    onKillHandlers[GetHandleId(u)]?.()
}
