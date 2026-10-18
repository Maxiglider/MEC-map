/**
 * What happens to a unit of a race skill - a banana, a shell - once it has killed a hero: it goes, unless it pierces.
 * Keyed by handle id and only ever read by key, never walked. A module that imports nothing, so that the death of a
 * hero can tell it without pulling the race mode in.
 */
const onKillHandlers: { [handleId: number]: (() => void) | undefined } = {}

/** The escaper id of the hero that threw a unit of a race skill, for the kills of the multiboard */
const throwers: { [handleId: number]: number | undefined } = {}

export const setOnKillHandler = (u: unit, onKill: () => void) => {
    onKillHandlers[GetHandleId(u)] = onKill
}

export const setSkillThrower = (u: unit, escaperId: number) => {
    throwers[GetHandleId(u)] = escaperId
}

/** Before the unit goes, or once it is dead and kills no more: its handle id will be given to another unit */
export const clearOnKillHandler = (u: unit) => {
    onKillHandlers[GetHandleId(u)] = undefined
    throwers[GetHandleId(u)] = undefined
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

/** Whether that unit is a banana, a shell or an improved shell still able to kill */
export const isRaceSkillUnit = (u: widget) => throwers[GetHandleId(u)] !== undefined

/**
 * The shield of the race mode: 'reflect', cast, pushes the bananas and shells away; 'passive', raised by touching
 * one of them, destroys them
 */
export type RaceShieldKind = 'reflect' | 'passive'

/**
 * The heroes under a shield, by escaper id: no banana nor shell kills them. Set and cleared on every machine on the
 * same turn, by the cast or the touch raising it and the end of the shield (see RaceSkills).
 */
const shieldedEscapers: { [escaperId: number]: RaceShieldKind | undefined } = {}

export const setRaceShielded = (escaperId: number, kind: RaceShieldKind | undefined) => {
    shieldedEscapers[escaperId] = kind
}

export const isRaceShielded = (escaperId: number) => shieldedEscapers[escaperId] !== undefined

export const getRaceShieldKind = (escaperId: number) => shieldedEscapers[escaperId]

/** A banana or a shell destroyed by a shield: it dies as when it kills, counting as no kill of its thrower */
export const hitRaceSkillUnit = (u: widget) => {
    onKillHandlers[GetHandleId(u)]?.()
}

/**
 * The passive shield, told by RaceSkills, which this module cannot import: whether touching a banana or a shell would
 * raise it now, and raising it. Asked from synced state only.
 */
let passiveShield:
    | { isReady: (this: void, escaperId: number) => boolean; raise: (this: void, escaperId: number) => void }
    | undefined

export const setRacePassiveShield = (handlers: typeof passiveShield) => {
    passiveShield = handlers
}

export const isRacePassiveShieldReady = (escaperId: number) => !!passiveShield?.isReady(escaperId)

export const raiseRacePassiveShield = (escaperId: number) => {
    passiveShield?.raise(escaperId)
}

/**
 * Called on every machine, as the death of a hero by contact is. Tells the escaper id of the thrower of that unit,
 * read before the unit forgets it: undefined for any other unit.
 */
export const onUnitKilledHero = (u: unit): number | undefined => {
    const throwerId = throwers[GetHandleId(u)]
    onKillHandlers[GetHandleId(u)]?.()
    return throwerId
}
