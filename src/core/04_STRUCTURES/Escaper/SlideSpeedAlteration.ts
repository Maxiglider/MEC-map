import { createTimer } from 'Utils/mapUtils'
import type { Timer } from 'w3ts'
import type { SlideSpeedAlteration } from '../Monster/MonsterType'
import type { Escaper } from './Escaper'

/** How often the effect over the head of an altered hero follows it */
const EFFECT_PERIOD = 0.02
/** How high over the ground the effect over the head of an altered hero is shown, as the overhead of a hero */
const EFFECT_HEIGHT = 200

type HeroAlteration = { endTimer: Timer; effect?: effect; effectModel?: string; effectTimer?: Timer }

/** By escaper id */
const alterations: { [escaperId: number]: HeroAlteration | undefined } = {}

const destroyEffect = (alteration: HeroAlteration) => {
    alteration.effectTimer?.destroy()
    alteration.effectTimer = undefined

    if (alteration.effect) {
        // hidden first: an effect does not visually disappear the instant it is destroyed
        BlzSetSpecialEffectScale(alteration.effect, 0)
        DestroyEffect(alteration.effect)
        alteration.effect = undefined
    }

    alteration.effectModel = undefined
}

/** Where this machine sees the hero, over the effect of one sliding async: only a picture */
const moveEffect = (escaper: Escaper, effect: effect) => {
    BlzSetSpecialEffectPosition(effect, escaper.getHeroX(), escaper.getHeroY(), escaper.getHeroZ() + EFFECT_HEIGHT)
}

/** The hero goes at its own speed again, its effect gone */
export const endSlideSpeedAlteration = (escaper: Escaper) => {
    const alteration = alterations[escaper.getId()]

    if (!alteration) {
        return
    }

    alteration.endTimer.destroy()
    destroyEffect(alteration)
    alterations[escaper.getId()] = undefined
    escaper.setSlideSpeedAlterRatio(1)
}

/**
 * The slide speed of the hero multiplied by the ratio of a monster it touched, for its duration from now: touched again
 * meanwhile, the last one it touched holds, for its whole duration. The speed control goes on beneath it, its bounds
 * those of the speed it controls. Run on every machine on the same turn, as the contact is handled: the timers and the
 * effect are made there alike, the effect then moved by each machine where it sees the hero.
 */
export const startSlideSpeedAlteration = (escaper: Escaper, settings: SlideSpeedAlteration) => {
    if (settings.ratio === undefined) {
        return
    }

    const endTimer = createTimer(settings.duration, false, () => endSlideSpeedAlteration(escaper))
    let alteration = alterations[escaper.getId()]

    if (alteration) {
        alteration.endTimer.destroy()
        alteration.endTimer = endTimer
    } else {
        alteration = { endTimer }
        alterations[escaper.getId()] = alteration
    }

    escaper.setSlideSpeedAlterRatio(settings.ratio)

    if (alteration.effectModel !== settings.heroEffect) {
        destroyEffect(alteration)
    }

    if (settings.heroEffect && !alteration.effect) {
        const effect = AddSpecialEffect(settings.heroEffect, escaper.getHeroX(), escaper.getHeroY())

        if (effect) {
            alteration.effect = effect
            alteration.effectModel = settings.heroEffect
            moveEffect(escaper, effect)
            alteration.effectTimer = createTimer(EFFECT_PERIOD, true, () => moveEffect(escaper, effect))
        }
    }
}
