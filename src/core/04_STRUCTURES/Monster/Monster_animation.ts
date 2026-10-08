import { udg_spawned_monster_units, udg_spawned_monsters } from '../../../../globals'
import type { MonsterType } from './MonsterType'

/**
 * The animation of a monster type (-setMonsterAnimation) played by one of its units, or by the destructable a monster
 * stands as: the animation at the type's speed ratio, and its effect over its head.
 *
 * A unit has one time scale for all its animations: the ratio stays on it afterwards, its walk included - the game has
 * no way to speed one animation up alone.
 */
export const playMonsterTypeAnimation = (mt: MonsterType, u: unit | undefined, d?: destructable) => {
    const animation = mt.getAnimationName()
    const effect = mt.getAnimationEffect()

    if (animation) {
        if (u) {
            SetUnitTimeScale(u, mt.getAnimationSpeedRatio())
            SetUnitAnimation(u, animation)
        } else if (d) {
            SetDestructableAnimationSpeed(d, mt.getAnimationSpeedRatio())
            SetDestructableAnimation(d, animation)
        }
    }

    const target = u ?? d
    if (effect && target) {
        const e = AddSpecialEffectTarget(effect, target, 'overhead')
        e && DestroyEffect(e)
    }
}

/** The periodic animation of a monster type, on its spawned units, in the order they were registered in */
export const playAnimationOnSpawnedUnitsOfType = (mt: MonsterType) => {
    for (const [_, u] of pairs(udg_spawned_monster_units)) {
        if (u && udg_spawned_monsters[GetHandleId(u)] === mt && IsUnitAliveBJ(u) && !IsUnitHidden(u)) {
            playMonsterTypeAnimation(mt, u)
        }
    }
}
