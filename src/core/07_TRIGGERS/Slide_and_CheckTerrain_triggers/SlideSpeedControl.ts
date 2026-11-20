import { Constants } from 'core/01_libraries/Constants'
import type { Escaper } from 'core/04_STRUCTURES/Escaper/Escaper'
import { globals } from '../../../../globals'
import { setLocalDragSelectEnabled } from '../../08_GAME/Init_game/Drag_select'
import { AutoTurnMode, getAutoTurnMode } from '../../Async_slide/AutoTurn'
import {
    getSpecialCommandKey,
    isSpecialCommandKeyAMouseButton,
    isSpecialCommandKeyPressed,
    SpecialCommand,
} from '../../Keyboard_shortcuts/SpecialCommandKeys'

/**
 * The slide speed control: a hero sliding async speeds up while its player holds the key of "accelerate", the right
 * click unless -assignSpecialCommand chose another, and slows down while they hold the one of "brake", the left click
 * by default, within bounds and at rates the game constants give as ratios of the base slide
 * speed - the one of the slide terrain under the hero, or the one -setSlideSpeed gave it.
 *
 * Async only, on purpose: the keys are read by BlzIsMouseButtonPressed or BlzIsKeyPressed on the machine of the
 * player, at once,
 * and the speed they give travels to the others in the movement packets like any speed of an async hero. The
 * synchronized mouse events a sync hero would need cost too much of the network and raise the ping of everybody.
 */

/**
 * How long a mouse button has to be held before it acts, so that a click turning the hero does not also speed it up:
 * only in the slide modes where a click turns it (CLICK_TURN_MODES). A key of the keyboard turns nothing, and acts at
 * once.
 */
export const SLIDE_SPEED_CONTROL_HOLD_TIME = 0.2

/** What the player is doing with the slide speed, which the effect of the hero shows */
export const SLIDE_SPEED_CONTROL = { braking: -1, none: 0, accelerating: 1 }

/** How long each key of the player of this machine has been held while sliding, in seconds */
const held = { accelerate: 0, brake: 0 }

/**
 * A hero sped up past its base speed and held up by an obstacle (-setMonsterObstacle) is given back its base speed,
 * at once, once it has gone on for this long, in seconds, covering less than OBSTACLE_BLOCKED_STEP_RATIO of the step
 * of each slide period: what is left of it as it glides along the obstacle.
 */
const OBSTACLE_BLOCKED_TIME = 0.15
const OBSTACLE_BLOCKED_STEP_RATIO = 0.25

/** How long the hero of the player of this machine has been held up so by obstacles, in seconds */
let obstacleBlockedTime = 0

/**
 * Whether the speed of that hero answers the buttons: the control is on, the hero slides as an effect, no static
 * slide carries it, no speed was forced on it but the one of -setSlideSpeed, which counts as a base speed, and no
 * monster alters it (-setMonsterAlterSlideSpeed), which holds it at a share of its base meanwhile.
 */
export const isSlideSpeedControlled = (escaper: Escaper) =>
    globals.slideSpeedControl &&
    escaper.isHeroAsEffect() &&
    !escaper.isStaticSliding() &&
    escaper.isSlideSpeedModulable() &&
    !escaper.isSlideSpeedAltered()

/**
 * A speed within the bounds the base speed gives, keeping the sign of that base: a reverse slide is bounded by the
 * value of its speed, and going faster on it is going faster backwards.
 */
export const clampSlideSpeedToControlBounds = (speed: number, baseSpeed: number) => {
    const baseValue = RAbsBJ(baseSpeed)
    const value = RMinBJ(
        RMaxBJ(RAbsBJ(speed), baseValue * globals.slideSpeedControlMin),
        baseValue * globals.slideSpeedControlMax
    )

    return baseSpeed < 0 ? -value : value
}

const isLeftMouseButtonKey = (playerId: number, command: SpecialCommand) =>
    getSpecialCommandKey(playerId, command) === 'lmb'

/** The slide modes where a click turns the hero: asyncClicks, and legacy ("off") */
const CLICK_TURN_MODES: AutoTurnMode[] = ['asyncClicks', 'off']

const isHeldLongEnough = (playerId: number, command: SpecialCommand) =>
    held[command] > 0 &&
    (!isSpecialCommandKeyAMouseButton(playerId, command) ||
        !CLICK_TURN_MODES.includes(getAutoTurnMode(playerId)) ||
        held[command] >= SLIDE_SPEED_CONTROL_HOLD_TIME)

/**
 * Run at every slide period for the hero of this machine's player only, while it slides as an effect. It changes
 * nothing but that hero's own speed and the animation of its effect, which this machine alone decides while the
 * hero is async: no handle is made, and the speed reaches the others through the packets.
 */
export const updateLocalSlideSpeedControl = (escaper: Escaper) => {
    if (!isSlideSpeedControlled(escaper)) {
        held.accelerate = 0
        held.brake = 0
        obstacleBlockedTime = 0
        escaper.setSlideSpeedControlState(SLIDE_SPEED_CONTROL.none, 1)
        setLocalDragSelectEnabled(true)

        return
    }

    const playerId = GetPlayerId(escaper.getPlayer())

    // a left click held for a special command must not draw the selection box too
    setLocalDragSelectEnabled(!isLeftMouseButtonKey(playerId, 'accelerate') && !isLeftMouseButtonKey(playerId, 'brake'))

    held.accelerate = isSpecialCommandKeyPressed(playerId, 'accelerate') ? held.accelerate + Constants.SLIDE_PERIOD : 0
    held.brake = isSpecialCommandKeyPressed(playerId, 'brake') ? held.brake + Constants.SLIDE_PERIOD : 0

    const isAccelerating = isHeldLongEnough(playerId, 'accelerate')
    const isBraking = isHeldLongEnough(playerId, 'brake')

    // both held: neither wins
    const state =
        isAccelerating && !isBraking
            ? SLIDE_SPEED_CONTROL.accelerating
            : isBraking && !isAccelerating
              ? SLIDE_SPEED_CONTROL.braking
              : SLIDE_SPEED_CONTROL.none

    const baseSpeed = escaper.getSlideSpeedBase()
    const baseValue = RAbsBJ(baseSpeed)

    if (state !== SLIDE_SPEED_CONTROL.none && baseValue > 0) {
        const rate =
            state === SLIDE_SPEED_CONTROL.accelerating
                ? globals.slideSpeedControlAcceleration
                : -globals.slideSpeedControlBraking
        const value = RAbsBJ(escaper.getSlideSpeed()) + rate * baseValue * Constants.SLIDE_PERIOD

        escaper.setSlideSpeed(clampSlideSpeedToControlBounds(baseSpeed < 0 ? -value : value, baseSpeed))
    }

    escaper.setSlideSpeedControlState(state, escaper.getSlideSpeedRatio())
}

/**
 * Run at every slide period for the hero of this machine's player only, once the obstacles cut its step: the
 * distance the step was to cover, and the distance left of it past them. Changes nothing but that hero's own speed,
 * which reaches the others through the packets, like the speed the buttons give.
 */
export const updateLocalSlideSpeedAgainstObstacles = (
    escaper: Escaper,
    stepDistance: number,
    distancePastObstacles: number
) => {
    const baseValue = RAbsBJ(escaper.getSlideSpeedBase())

    if (
        !isSlideSpeedControlled(escaper) ||
        RAbsBJ(escaper.getSlideSpeed()) <= baseValue ||
        stepDistance <= 0 ||
        distancePastObstacles >= stepDistance * OBSTACLE_BLOCKED_STEP_RATIO
    ) {
        obstacleBlockedTime = 0
        return
    }

    obstacleBlockedTime += Constants.SLIDE_PERIOD

    if (obstacleBlockedTime >= OBSTACLE_BLOCKED_TIME) {
        obstacleBlockedTime = 0
        escaper.setSlideSpeed(escaper.getSlideSpeedBase())
    }
}
