import { createEvent, forRange } from '../../Utils/mapUtils'
import { Constants } from '../01_libraries/Constants'
import { Natives } from '../wc3_natives_unsecured/Natives'

/**
 * Whether each player holds ctrl or shift down, as their key events tell every machine: a mouse click or move does not
 * say it. A key may come with its own meta key or without it, and with the other one held: every combination is
 * listened to.
 */
const ctrlKeysHeld: number[] = []
const shiftKeysHeld: number[] = []

/** none, shift, ctrl, ctrl + shift */
const META_KEYS = [0, 1, 2, 3]

export const isCtrlHeld = (p: player) => (ctrlKeysHeld[GetPlayerId(p)] ?? 0) > 0
export const isShiftHeld = (p: player) => (shiftKeysHeld[GetPlayerId(p)] ?? 0) > 0

const listenToKeys = (held: number[], left: oskeytype, right: oskeytype) => {
    for (const isDown of [true, false]) {
        createEvent({
            events: [
                t =>
                    forRange(Constants.NB_PLAYERS_MAX, i => {
                        for (const key of [left, right]) {
                            for (const metaKey of META_KEYS) {
                                BlzTriggerRegisterPlayerKeyEvent(t, Natives.UPlayer(i), key, metaKey, isDown)
                            }
                        }
                    }),
            ],
            actions: [
                () => {
                    const playerId = GetPlayerId(Natives.UGetTriggerPlayer())
                    // a key held down repeats its down event: one key is told once
                    const bit = BlzGetTriggerPlayerKey() === left ? 1 : 2
                    const keys = held[playerId] ?? 0
                    held[playerId] = isDown ? keys | bit : keys & ~bit
                },
            ],
        })
    }
}

export const initModifierKeys = () => {
    listenToKeys(ctrlKeysHeld, OSKEY_LCONTROL, OSKEY_RCONTROL)
    listenToKeys(shiftKeysHeld, OSKEY_LSHIFT, OSKEY_RSHIFT)
}
