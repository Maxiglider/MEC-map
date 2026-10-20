import { IsBoolString, S2B } from '../../01_libraries/Basic_functions'

/**
 * The constants of the game, set by -setGameConstant (setgc) and saved by -smic. Each undefined is the engine's own
 * default (GAME_CONSTANTS), which -smic saves nothing for: a map keeps following it.
 *
 * A new constant: a field here, its definition in GAME_CONSTANTS, its name in GAME_CONSTANT_NAMES.
 */
type GameConstants = {
    /** The hero who finishes a level is teleported to the start of the next one, as the other heroes are */
    teleportWinnerAtEndOfLevels?: boolean
}

export type GameConstantName = keyof GameConstants

export const gameConstants: GameConstants = {
    teleportWinnerAtEndOfLevels: undefined,
}

type GameConstantDefinition<T> = {
    defaultValue: T
    /** What the command line says, or undefined if it is not a value of that constant */
    parse: (this: void, value: string) => T | undefined
    toText: (this: void, value: T) => string
    /** The values it takes, as a command signature writes them */
    valueDescription: string
    /** What it does, told with its value when it is asked alone */
    description: string
}

const booleanConstant = (defaultValue: boolean, description: string): GameConstantDefinition<boolean> => ({
    defaultValue,
    parse: value => (IsBoolString(value) ? S2B(value) : undefined),
    toText: value => (value ? 'on' : 'off'),
    valueDescription: '<boolean>',
    description,
})

export const GAME_CONSTANTS: {
    [name in GameConstantName]-?: GameConstantDefinition<NonNullable<GameConstants[name]>>
} = {
    teleportWinnerAtEndOfLevels: booleanConstant(
        false,
        'the hero who finishes a level is teleported to the start of the next one, as the other heroes are, instead of going on from the end'
    ),
}

/** In the order they are told: a walk over GAME_CONSTANTS would follow pairs, whose order Lua does not fix */
export const GAME_CONSTANT_NAMES: GameConstantName[] = ['teleportWinnerAtEndOfLevels']

/** The constant a name typed stands for, any case, or undefined */
export const findGameConstantName = (typed: string): GameConstantName | undefined => {
    const lowerTyped = typed.toLowerCase()
    return GAME_CONSTANT_NAMES.find(name => name.toLowerCase() === lowerTyped)
}

export const getGameConstant = <N extends GameConstantName>(name: N): NonNullable<GameConstants[N]> =>
    gameConstants[name] ?? GAME_CONSTANTS[name].defaultValue

/** "default" gives the constant back to the engine's own. False, nothing changed, for a value it cannot take. */
export const setGameConstantFromText = (name: GameConstantName, value: string): boolean => {
    if (value === 'default') {
        gameConstants[name] = undefined
        return true
    }

    const parsed = GAME_CONSTANTS[name].parse(value)

    if (parsed === undefined) {
        return false
    }

    gameConstants[name] = parsed
    return true
}

/** "name: value", or "name: default (value)" when not set */
export const gameConstantText = (name: GameConstantName) => {
    const definition = GAME_CONSTANTS[name]
    const value = gameConstants[name]

    return (
        name +
        ': ' +
        (value !== undefined
            ? definition.toText(value)
            : 'default (' + definition.toText(definition.defaultValue) + ')')
    )
}

/** "name <values>: what it does" */
export const gameConstantDescriptionText = (name: GameConstantName) =>
    name + ' ' + GAME_CONSTANTS[name].valueDescription + ': ' + GAME_CONSTANTS[name].description

type GameConstantsJson = { [name: string]: unknown }

export const gameConstantsToJson = () => {
    // a constant not set is not saved: a map keeps following the engine's own default
    const json: GameConstantsJson = {}

    for (const name of GAME_CONSTANT_NAMES) {
        json[name] = gameConstants[name]
    }

    return json
}

/** From a -smic. A value of another type than its constant's is ignored, as one that was never saved. */
export const gameConstantsFromJson = (json: GameConstantsJson | undefined) => {
    if (!json) {
        return
    }

    for (const name of GAME_CONSTANT_NAMES) {
        const value = json[name]

        if (typeof value === typeof GAME_CONSTANTS[name].defaultValue) {
            ;(gameConstants as { [name: string]: unknown })[name] = value
        }
    }
}
