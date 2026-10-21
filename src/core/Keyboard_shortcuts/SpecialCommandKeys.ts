import { string2AcceptedOsKey } from './OsKeys'

/**
 * The keys a player holds for the special commands, the ones a key held does rather than a command typed: speeding
 * up and slowing down the slide (SlideSpeedControl). Chosen with -assignSpecialCommand, a mouse button ("lmb",
 * "rmb") or a key of OsKeys without modifier.
 *
 * Set by the command on every machine, but read only by the machine of the player, BlzIsKeyPressed and
 * BlzIsMouseButtonPressed answering there alone: never feed what they read to anything the game plays out.
 */

export const SPECIAL_COMMANDS = ['accelerate', 'brake'] as const
export type SpecialCommand = (typeof SPECIAL_COMMANDS)[number]

const MOUSE_BUTTON_KEYS = ['lmb', 'rmb']

const DEFAULT_KEYS: { [command in SpecialCommand]: string } = {
    accelerate: 'rmb',
    brake: 'lmb',
}

/** The keys a player chose, by player id: the default where nothing was chosen */
const chosenKeys: { [command in SpecialCommand]?: string }[] = []

export const isSpecialCommand = (command: string): command is SpecialCommand =>
    SPECIAL_COMMANDS.includes(command as SpecialCommand)

/** A key a special command accepts, lower case, or undefined */
export const toSpecialCommandKey = (key: string) => {
    const lowerKey = key.toLowerCase()

    return MOUSE_BUTTON_KEYS.includes(lowerKey) || string2AcceptedOsKey[lowerKey] !== undefined ? lowerKey : undefined
}

export const getSpecialCommandKey = (playerId: number, command: SpecialCommand) =>
    chosenKeys[playerId]?.[command] ?? DEFAULT_KEYS[command]

export const setSpecialCommandKey = (playerId: number, command: SpecialCommand, key: string) => {
    if (!chosenKeys[playerId]) {
        chosenKeys[playerId] = {}
    }

    chosenKeys[playerId][command] = key
}

/** Back to the default keys */
export const resetSpecialCommandKeys = (playerId: number) => {
    chosenKeys[playerId] = {}
}

export const isSpecialCommandKeyAMouseButton = (playerId: number, command: SpecialCommand) =>
    MOUSE_BUTTON_KEYS.includes(getSpecialCommandKey(playerId, command))

/** On the machine of that player only: whether the key of that command is held there */
export const isSpecialCommandKeyPressed = (playerId: number, command: SpecialCommand) => {
    const key = getSpecialCommandKey(playerId, command)

    if (key === 'lmb') {
        return BlzIsMouseButtonPressed(MOUSE_BUTTON_TYPE_LEFT)
    }

    if (key === 'rmb') {
        return BlzIsMouseButtonPressed(MOUSE_BUTTON_TYPE_RIGHT)
    }

    return BlzIsKeyPressed(string2AcceptedOsKey[key])
}
