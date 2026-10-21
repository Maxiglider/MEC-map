import { ServiceManager } from '../../Services'
import { createEvent } from '../../Utils/mapUtils'
import { Escaper } from '../04_STRUCTURES/Escaper/Escaper'
import { findOsKeyNameAtEnd, string2AcceptedOsKey } from './OsKeys'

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

        let modifier: number = 0

        //the longest key name ending the string ("f12", "esc", "n1"), the modifiers before it
        const charKey = findOsKeyNameAtEnd(shortcutString)

        if (charKey === undefined) {
            throw shortcutKeyDefinitionErrorMsg
        }

        const modifiersStr = shortcutString.substring(0, len - charKey.length).split('')
        for (let modifierStr of modifiersStr) {
            //a modifier given twice ("ss") would add up to another one
            if (
                !string2AllowedKeyModifier[modifierStr] ||
                BlzBitAnd(modifier, string2AllowedKeyModifier[modifierStr]) !== 0
            ) {
                throw shortcutKeyDefinitionErrorMsg
            }

            modifier += string2AllowedKeyModifier[modifierStr]
        }

        if (keyModifier2String[modifier] === undefined) {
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
