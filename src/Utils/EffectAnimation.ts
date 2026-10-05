/**
 * An animation of an effect, given by its name as a unit's would be ("spell channel", "attack slam"): an effect
 * cannot play an animation by name, only by its type with sub-animations added. The first word is the type, the
 * others its sub-animations, whatever their case.
 */
export type EffectAnimation = { type: animtype; subAnimations: subanimtype[] }

/** Built at the first call, once the game's constants are there */
let animTypes: { [word: string]: animtype } | undefined
let subAnimTypes: { [word: string]: subanimtype } | undefined

const buildTables = () => {
    animTypes = {
        attack: ANIM_TYPE_ATTACK,
        birth: ANIM_TYPE_BIRTH,
        death: ANIM_TYPE_DEATH,
        decay: ANIM_TYPE_DECAY,
        dissipate: ANIM_TYPE_DISSIPATE,
        morph: ANIM_TYPE_MORPH,
        portrait: ANIM_TYPE_PORTRAIT,
        sleep: ANIM_TYPE_SLEEP,
        spell: ANIM_TYPE_SPELL,
        stand: ANIM_TYPE_STAND,
        walk: ANIM_TYPE_WALK,
    }
    subAnimTypes = {
        alternate: SUBANIM_TYPE_ALTERNATE_EX,
        berserk: SUBANIM_TYPE_BERSERK,
        chainlightning: SUBANIM_TYPE_CHAINLIGHTNING,
        channel: SUBANIM_TYPE_CHANNEL,
        complete: SUBANIM_TYPE_COMPLETE,
        critical: SUBANIM_TYPE_CRITICAL,
        defend: SUBANIM_TYPE_DEFEND,
        drain: SUBANIM_TYPE_DRAIN,
        eattree: SUBANIM_TYPE_EATTREE,
        entangle: SUBANIM_TYPE_ENTANGLE,
        fast: SUBANIM_TYPE_FAST,
        fifth: SUBANIM_TYPE_FIFTH,
        fill: SUBANIM_TYPE_FILL,
        fire: SUBANIM_TYPE_FIRE,
        first: SUBANIM_TYPE_FIRST,
        five: SUBANIM_TYPE_FIVE,
        flail: SUBANIM_TYPE_FLAIL,
        flesh: SUBANIM_TYPE_FLESH,
        four: SUBANIM_TYPE_FOUR,
        fourth: SUBANIM_TYPE_FOURTH,
        gold: SUBANIM_TYPE_GOLD,
        hit: SUBANIM_TYPE_HIT,
        large: SUBANIM_TYPE_LARGE,
        left: SUBANIM_TYPE_LEFT,
        light: SUBANIM_TYPE_LIGHT,
        looping: SUBANIM_TYPE_LOOPING,
        lumber: SUBANIM_TYPE_LUMBER,
        medium: SUBANIM_TYPE_MEDIUM,
        moderate: SUBANIM_TYPE_MODERATE,
        off: SUBANIM_TYPE_OFF,
        one: SUBANIM_TYPE_ONE,
        puke: SUBANIM_TYPE_PUKE,
        ready: SUBANIM_TYPE_READY,
        right: SUBANIM_TYPE_RIGHT,
        rooted: SUBANIM_TYPE_ROOTED,
        second: SUBANIM_TYPE_SECOND,
        severe: SUBANIM_TYPE_SEVERE,
        slam: SUBANIM_TYPE_SLAM,
        small: SUBANIM_TYPE_SMALL,
        spiked: SUBANIM_TYPE_SPIKED,
        spin: SUBANIM_TYPE_SPIN,
        swim: SUBANIM_TYPE_SWIM,
        talk: SUBANIM_TYPE_TALK,
        third: SUBANIM_TYPE_THIRD,
        three: SUBANIM_TYPE_THREE,
        throw: SUBANIM_TYPE_THROW,
        turn: SUBANIM_TYPE_TURN,
        two: SUBANIM_TYPE_TWO,
        upgrade: SUBANIM_TYPE_UPGRADE,
        victory: SUBANIM_TYPE_VICTORY,
        work: SUBANIM_TYPE_WORK,
        wounded: SUBANIM_TYPE_WOUNDED,
    }
}

/** Undefined when a word is no animation type, or the first one no type */
export const parseEffectAnimation = (name: string): EffectAnimation | undefined => {
    if (!animTypes || !subAnimTypes) {
        buildTables()
    }

    const words: string[] = []
    for (const [word] of string.gmatch(name.toLowerCase(), '%S+')) {
        words.push(word)
    }

    const type = words.length > 0 ? animTypes![words[0]] : undefined
    if (!type) {
        return undefined
    }

    const subAnimations: subanimtype[] = []
    for (let i = 1; i < words.length; i++) {
        const subAnimation = subAnimTypes![words[i]]
        if (!subAnimation) {
            return undefined
        }
        subAnimations.push(subAnimation)
    }

    return { type, subAnimations }
}

/** Plays it on the effect, from its start, the sub-animations of before taken off */
export const playEffectAnimation = (e: effect, animation: EffectAnimation) => {
    BlzSpecialEffectClearSubAnimations(e)
    for (const subAnimation of animation.subAnimations) {
        BlzSpecialEffectAddSubAnimation(e, subAnimation)
    }
    BlzPlaySpecialEffect(e, animation.type)
}
