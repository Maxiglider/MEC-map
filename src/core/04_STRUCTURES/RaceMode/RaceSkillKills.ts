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

/**
 * The hero a unit of a race skill cannot touch for now, by the escaper id of its thrower: a shell just thrown, which
 * the machine of an async hero places from a guess of where the hero will be, wrong as soon as it turns or speeds up
 * meanwhile (see RaceSkills.SHELL_THROWER_IMMUNITY). Set and cleared on every machine on the same turn.
 */
const immuneThrowers: { [handleId: number]: number | undefined } = {}

export const setThrowerImmunity = (u: unit, escaperId: number | undefined) => {
    immuneThrowers[GetHandleId(u)] = escaperId
}

/** Whether that unit cannot touch that hero yet, its own thrower */
export const isThrowerImmune = (u: widget, escaperId: number) => immuneThrowers[GetHandleId(u)] === escaperId

/** Called on every machine, as the death of a hero by contact is */
export const onUnitKilledHero = (u: unit) => {
    onKillHandlers[GetHandleId(u)]?.()
}
