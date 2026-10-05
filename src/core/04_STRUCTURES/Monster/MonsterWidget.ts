import type { Monster } from './Monster'

/**
 * What a hero touches of a monster: its unit, or the destructable a monster type made with one stands as (see
 * Monster.createDestructable). A destructable takes no order and has no user data, so whatever the engine asks a unit
 * about is answered here for both.
 */

/**
 * The monsters standing as a destructable, by the handle id of their destructable. Only ever looked up, never walked:
 * the handle ids are not the same from one machine to the next, the monster each of them leads to is.
 */
const monstersOfDestructables: { [handleId: number]: Monster } = {}

export const registerMonsterDestructable = (d: destructable, monster: Monster) => {
    monstersOfDestructables[GetHandleId(d)] = monster
}

export const unregisterMonsterDestructable = (d: destructable) => {
    delete monstersOfDestructables[GetHandleId(d)]
}

/** The monster a widget is the destructable of, undefined for anything else (a unit, mostly) */
export const getMonsterOfDestructable = (w: widget): Monster | undefined => monstersOfDestructables[GetHandleId(w)]

/** Whether it is still there to be touched: alive, and for a unit neither removed nor hidden */
export const isMonsterWidgetStanding = (w: widget) => {
    if (getMonsterOfDestructable(w)) {
        return GetWidgetLife(w) > 0.405
    }

    const u = w as unit
    // a removed unit reads as a position of 0, 0, so this still has to be asked
    return GetUnitTypeId(u) !== 0 && IsUnitAliveBJ(u) && !IsUnitHidden(u)
}

/** The height a hero has to be at to touch it */
export const getMonsterWidgetZ = (w: widget) => {
    const monster = getMonsterOfDestructable(w)
    if (monster) {
        return monster.getDestructableZ()
    }

    const u = w as unit
    return BlzGetUnitZ(u) + GetUnitFlyHeight(u)
}

/** Where it faces, which turns the kill rect it carries */
export const getMonsterWidgetFacing = (w: widget) => {
    const monster = getMonsterOfDestructable(w)
    return monster ? monster.getDestructableFacing() : GetUnitFacing(w as unit)
}

/** Whether it is alive, whether hidden or not */
export const isMonsterWidgetAlive = (w: widget) =>
    getMonsterOfDestructable(w) ? GetWidgetLife(w) > 0.405 : IsUnitAliveBJ(w as unit)

/** Its type, of unit or of destructable */
export const getMonsterWidgetTypeId = (w: widget) =>
    getMonsterOfDestructable(w) ? GetDestructableTypeId(w as destructable) : GetUnitTypeId(w as unit)
