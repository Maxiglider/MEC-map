import { ServiceManager } from '../../Services'
import { createEvent } from '../../Utils/mapUtils'
import { Escaper } from '../04_STRUCTURES/Escaper/Escaper'
import { string2AcceptedOsKey } from './OsKeys'

export const GetStringAssignedFromCommand = (command: string) => {
    let outputStr: string
    let spaceFound = false
    let cmdLength = StringLength(command)
    let charId = 3
    while (true) {
        if (charId >= cmdLength) break
        if (SubStringBJ(command, charId, charId) === ' ') {
            if (!spaceFound) {
                spaceFound = true
            } else {
                outputStr = SubStringBJ(command, charId + 1, cmdLength) ?? ''
                if (
                    SubStringBJ(outputStr, 1, 1) === '(' &&
                    SubStringBJ(outputStr, StringLength(outputStr), StringLength(outputStr)) === ')'
                ) {
                    outputStr = SubStringBJ(outputStr, 2, StringLength(outputStr) - 1) ?? ''
                }
                return outputStr
            }
        }
        charId = charId + 1
    }
    return null
}

/** The keys named with more than one character, after their modifiers: "n0" to "n9", "esc" */
const MULTI_CHAR_KEYS = ['esc']

const string2AllowedKeyModifier: { [x: string]: number } = {
    c: 2, //ctrl
    s: 1, //shift
}

const keyModifier2String: { [x: number]: string } = {
    0: '',
    1: 'S',
    2: 'C',
    3: 'CS',
}

const shortcutKeyDefinitionErrorMsg = 'wrong shortcut key'

export class KeyboardShortcut {
    private escaper: Escaper
    private shortcutString: string
    private command: string

    private shortcutKey: oskeytype
    private shortcutKeyStr: string
    private shortcutKeyModifier: number

    private event: trigger | null = null

    constructor(escaper: Escaper, shortcutString: string, command: string) {
        //find the key and modifier according to shortcut string
        shortcutString = shortcutString.toLowerCase()
        const len = shortcutString.length

        let charKey: string = ''
        let modifier: number = 0

        //first find the charKey
        if (len >= 1) {
            let lastModifierCharPos = len - 2
            charKey = shortcutString[len - 1]
            if (len >= 2) {
                const prevChar = shortcutString[len - 2]
                if (prevChar == 'n') {
                    charKey = prevChar + charKey
                    lastModifierCharPos = len - 3
                }
            }

            for (const key of MULTI_CHAR_KEYS) {
                if (len >= key.length && shortcutString.substring(len - key.length) === key) {
                    charKey = key
                    lastModifierCharPos = len - key.length - 1
                }
            }

            if (lastModifierCharPos >= 0) {
                const modifiersStr = shortcutString.substring(0, lastModifierCharPos + 1).split('')
                for (let modifierStr of modifiersStr) {
                    if (!string2AllowedKeyModifier[modifierStr]) {
                        throw shortcutKeyDefinitionErrorMsg
                    }

                    modifier += string2AllowedKeyModifier[modifierStr]
                }
            }
        }

        if (!string2AcceptedOsKey[charKey] || !keyModifier2String[modifier]) {
            throw shortcutKeyDefinitionErrorMsg
        }

        if (command.length == 0) {
            throw 'you need a command for your shortcut'
        }

        this.escaper = escaper
        this.shortcutString = shortcutString
        this.shortcutKeyStr = charKey
        this.command = (command.substring(0, 1) == '-' ? '' : '-') + command
        this.shortcutKey = string2AcceptedOsKey[charKey]
        this.shortcutKeyModifier = modifier
    }

    enableEvent = () => {
        this.event && DestroyTrigger(this.event)

        this.event = createEvent({
            events: [
                t => {
                    BlzTriggerRegisterPlayerKeyEvent(
                        t,
                        this.escaper.getPlayer(),
                        this.shortcutKey,
                        this.shortcutKeyModifier,
                        false
                    )
                },
            ],
            actions: [
                () => {
                    const { ExecuteCommand } = ServiceManager.getService('Cmd')
                    ExecuteCommand(this.escaper, this.command)
                },
            ],
        })
    }

    disableEvent = () => {
        this.event && DestroyTrigger(this.event)
    }

    destroy = () => {
        this.disableEvent()
    }

    toDisplayString = () => {
        return keyModifier2String[this.shortcutKeyModifier] + this.shortcutKeyStr + ' : ' + this.command
    }

    getShortcutString = () => {
        return this.shortcutString
    }

    toJson = () => ({
        //useless but mandatory due to BaseArray implementation
    })
}
