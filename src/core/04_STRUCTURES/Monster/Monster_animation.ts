import { udg_monsters, udg_spawned_monster_units, udg_spawned_monsters } from '../../../../globals'
import { createTimer } from '../../../Utils/mapUtils'
import type { MonsterType } from './MonsterType'
import { getMonsterOfDestructable } from './MonsterWidget'
import { attachSlideSpeedAlterEffect } from './SlideSpeedAlterEffects'

/**
 * The animation of a monster type (-setMonsterAnimation) played by one of its units, or by the destructable a monster
 * stands as: the animation at the type's speed ratio, its effect over its head, and stopped where the type says.
 *
 * A unit has one time scale for all its animations: the ratio stays on it afterwards, its walk included - the game has
 * no way to speed one animation up alone.
 */

/**
 * How many times each widget played the animation of its type, by its handle id: a freeze planned by a play is only
 * done if no other play came since - nor a new widget under the same handle id, which plays it as it appears. Only
 * ever looked up, never walked.
 */
const playCounts: { [handleId: number]: number } = {}

/** The monster type a widget stands for: of a level's monster, its unit or destructable, or of a spawned unit */
const monsterTypeOfWidget = (u: unit | undefined, d: destructable | undefined) => {
    if (d) {
        return getMonsterOfDestructable(d)?.getMonsterType()
    }
    if (!u) {
        return undefined
    }
    const monster = udg_monsters[GetUnitUserData(u)]
    return monster && monster.u === u ? monster.getMonsterType() : (udg_spawned_monsters[GetHandleId(u)] ?? undefined)
}

/**
 * Plays the animation of its type on a unit or a destructable: canFreeze for one not moving by orders, which the
 * frozenAt of its type stops - the game plays the walk of a unit moving by orders over anything else
 */
export const playMonsterTypeAnimation = (
    mt: MonsterType,
    u: unit | undefined,
    d: destructable | undefined,
    canFreeze: boolean
) => {
    const target = u ?? d
    if (!target) {
        return
    }

    const { name, speedRatio, frozenAt, effect } = mt.getAnimation()
    const freezes = frozenAt !== undefined && canFreeze

    const handleId = GetHandleId(target)
    const playCount = (playCounts[handleId] ?? 0) + 1
    playCounts[handleId] = playCount

    if (name || freezes) {
        // set again each time: a frozen one starts moving again
        u ? SetUnitTimeScale(u, speedRatio) : d && SetDestructableAnimationSpeed(d, speedRatio)
    }
    if (name) {
        u ? SetUnitAnimation(u, name) : d && SetDestructableAnimation(d, name)
    }

    if (effect) {
        const e = AddSpecialEffectTarget(effect, target, 'overhead')
        e && DestroyEffect(e)
    }

    if (freezes) {
        // frozenAt is in seconds of the animation, played speedRatio times as fast
        const timer = createTimer(frozenAt / speedRatio, false, () => {
            timer.destroy()
            if (playCounts[handleId] !== playCount || monsterTypeOfWidget(u, d) !== mt) {
                return
            }
            u ? SetUnitTimeScale(u, 0) : d && SetDestructableAnimationSpeed(d, 0)
        })
    }
}

/**
 * A unit of a monster type appearing: it wears the tag of its type, plays its animation if it plays one, and the effect
 * of a type altering the slide speed over its head
 */
export const onMonsterTypeUnitAppears = (
    mt: MonsterType,
    u: unit | undefined,
    d: destructable | undefined,
    canFreeze: boolean
) => {
    const target = u ?? d
    target && attachSlideSpeedAlterEffect(mt, target)

    const { when, tag } = mt.getAnimation()
    tag && u && AddUnitAnimationProperties(u, tag, true)
    when !== undefined && playMonsterTypeAnimation(mt, u, d, canFreeze)
}

/** The periodic animation of a monster type, on its spawned units, in the order they were registered in */
export const playAnimationOnSpawnedUnitsOfType = (mt: MonsterType) => {
    for (const [_, u] of pairs(udg_spawned_monster_units)) {
        if (u && udg_spawned_monsters[GetHandleId(u)] === mt && IsUnitAliveBJ(u) && !IsUnitHidden(u)) {
            // a spawned unit always walks by orders
            playMonsterTypeAnimation(mt, u, undefined, false)
        }
    }
}
