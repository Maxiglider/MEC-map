import { createEvent, createTimer, forRange } from 'Utils/mapUtils'
import { getUdgEscapers } from '../../../../globals'
import { Constants } from '../../01_libraries/Constants'
import { getAsyncMousePosition } from '../../Async_slide/AsyncMouse'
import { screen2World } from '../../Async_slide/Screen2World'
import { Natives } from '../../wc3_natives_unsecured/Natives'
import { MakeMassMoveMonsters } from './MakeMassMoveMonsters'
import { MakeMoveMonster } from './MakeMoveMonster'

/**
 * The mouse and keys of -moveMonster beyond its right clicks (see MakeMoveMonster; shift held to turn the monster is
 * read there, as the mouse moves):
 * - a click of the mouse wheel picks a monster of the making level without -moveMonster, and places the one held
 *   (-unassign mouseWheelClick turns it off for whoever does not want it, -assign mouseWheelClick back on);
 * - End makes it a half-turn as in a mirror: it faces the other way, its patrol mirrored. It mirrors the group held by
 *   -massMoveMonsters as well.
 *
 * The game tells no mouse event of the wheel button: it keeps it to drag the camera. So the machine of each maker
 * watches it as the async slide watches its buttons (BlzIsMouseButtonPressed, a native of Warcraft III 3.0 answering
 * on that machine alone), reads where the cursor points as the async slide does (AsyncMouse, Screen2World), and tells
 * every machine through the network, which all play it alike.
 */

const MIDDLE_CLICK_PREFIX = 'MEC_MVM'
const MIDDLE_CLICK_POLL_PERIOD = 0.03

/** none, shift, ctrl, ctrl + shift: a monster can be mirrored while turning it or pasting it */
const META_KEYS = [0, 1, 2, 3]

const canMoveMonsters = (escaper: { canCheat(): boolean; cmdAccessMap: { [cmd: string]: boolean } }) =>
    escaper.canCheat() || !!escaper.cmdAccessMap['moveMonster']

const getMoveMonsterMake = (playerId: number) => {
    const make = getUdgEscapers().get(playerId)?.getMake()
    return make instanceof MakeMoveMonster || make instanceof MakeMassMoveMonsters ? make : null
}

/** Told by the machine of the maker: where its cursor pointed on the ground when it clicked the wheel button */
const onMiddleClick = () => {
    const escaper = getUdgEscapers().get(GetPlayerId(Natives.UGetTriggerPlayer()))
    const [xStr, yStr] = Natives.UBlzGetTriggerSyncData().split(' ')
    if (!escaper || !canMoveMonsters(escaper) || !escaper.isMouseWheelClickOn() || yStr === undefined) {
        return
    }

    const x = S2R(xStr)
    const y = S2R(yStr)
    const make = escaper.getMake()

    if (make instanceof MakeMoveMonster) {
        make.middleClickAt(x, y)
        return
    }

    // another making goes on: the wheel button is not its business
    if (make) {
        return
    }

    const oneShot = escaper.makeMoveMonster(true)
    oneShot instanceof MakeMoveMonster && oneShot.middleClickAt(x, y)
}

/** Made on every machine alike: only what it reads, the mouse and camera of this machine, differs */
const watchMiddleButton = (() => {
    let wasPressed = false

    return () => {
        const isPressed = BlzIsMouseButtonPressed(MOUSE_BUTTON_TYPE_MIDDLE)
        const isNewPress = isPressed && !wasPressed
        wasPressed = isPressed

        if (!isNewPress) {
            return
        }

        const escaper = getUdgEscapers()?.get(GetPlayerId(GetLocalPlayer()))
        const make = escaper?.getMake()
        if (
            !escaper ||
            !canMoveMonsters(escaper) ||
            !escaper.isMouseWheelClickOn() ||
            (make && !(make instanceof MakeMoveMonster))
        ) {
            return
        }

        const mouse = getAsyncMousePosition()
        const world = screen2World(mouse.x, mouse.y)
        if (!world) {
            return
        }

        BlzSendSyncData(MIDDLE_CLICK_PREFIX, `${R2I(world.x)} ${R2I(world.y)}`)
    }
})()

export const initMoveMonsterInputs = () => {
    createEvent({
        events: [
            t =>
                forRange(Constants.NB_PLAYERS_MAX, i =>
                    BlzTriggerRegisterPlayerSyncEvent(t, Natives.UPlayer(i), MIDDLE_CLICK_PREFIX, false)
                ),
        ],
        actions: [onMiddleClick],
    })

    createTimer(MIDDLE_CLICK_POLL_PERIOD, true, watchMiddleButton)

    createEvent({
        events: [
            t =>
                forRange(Constants.NB_PLAYERS_MAX, i => {
                    for (const metaKey of META_KEYS) {
                        BlzTriggerRegisterPlayerKeyEvent(t, Natives.UPlayer(i), OSKEY_END, metaKey, true)
                    }
                }),
        ],
        actions: [() => getMoveMonsterMake(GetPlayerId(Natives.UGetTriggerPlayer()))?.mirror()],
    })
}
