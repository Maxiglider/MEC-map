import type { MonsterType } from './MonsterType'

/**
 * The effect over the head of every unit of a monster type altering the slide speed (-setMonsterAlterSlideSpeed
 * monsterEffect=), or of the destructable a monster stands as: attached as it appears, on every machine, and gone with
 * it. By the handle id of the widget, only ever looked up, never walked. A module that imports nothing, so that the
 * unit of a spawn being forgotten can tell it without pulling the monsters in.
 */
const effects: { [handleId: number]: effect | undefined } = {}

export const attachSlideSpeedAlterEffect = (mt: MonsterType, target: widget) => {
    const model = mt.altersSlideSpeed() ? mt.getSlideSpeedAlteration().monsterEffect : undefined
    const handleId = GetHandleId(target)

    // a recycled unit appearing again keeps its own
    if (!model || effects[handleId]) {
        return
    }

    effects[handleId] = AddSpecialEffectTarget(model, target, 'overhead') ?? undefined
}

/** Before the widget goes: its handle id will be given to another one */
export const detachSlideSpeedAlterEffect = (target: widget) => {
    const handleId = GetHandleId(target)
    const effect = effects[handleId]

    if (!effect) {
        return
    }

    // hidden first: an effect does not visually disappear the instant it is destroyed
    BlzSetSpecialEffectScale(effect, 0)
    DestroyEffect(effect)
    effects[handleId] = undefined
}
