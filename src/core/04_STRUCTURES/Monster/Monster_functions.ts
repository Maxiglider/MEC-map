import { GetCurrentMonsterPlayer } from 'core/01_libraries/Basic_functions'
import { Constants } from 'core/01_libraries/Constants'
import { getUdgEscapers, udg_monsters, udg_spawned_monsters } from '../../../../globals'
import { Natives } from '../../wc3_natives_unsecured/Natives'
import { isImmolationSystemEnabled } from './Immolation_system'
import { Monster } from './Monster'
import { playMonsterTypeAnimation } from './Monster_animation'
import { MonsterType } from './MonsterType'

let monster: unit
const ATTACK_SKILL = FourCC('Aatk')
const ABILITY_1_LIFE = FourCC('ABV1')
const ABILITY_10_LIFE = FourCC('ABV2')
const ABILITY_100_LIFE = FourCC('ABV3')
const ABILITY_1000_LIFE = FourCC('ABV4')
const ABILITY_10000_LIFE = FourCC('ABV5')
const ABILITY_FORME_CORBEAU = FourCC('Amrf')
const WANDER_SKILL = FourCC('Awan')

export const UnitAddRemoveLifeAbility = (u: unit, lifeAbility: number) => {
    UnitAddAbility(u, lifeAbility)
    SetUnitAbilityLevel(u, lifeAbility, 2)
    UnitRemoveAbility(u, lifeAbility)
}

export const UnitAddMaxLife = (u: unit, lifeToAdd: number) => {
    while (true) {
        if (lifeToAdd <= 0) break
        if (lifeToAdd >= 10000) {
            UnitAddRemoveLifeAbility(u, ABILITY_10000_LIFE)
            lifeToAdd = lifeToAdd - 10000
        } else {
            if (lifeToAdd >= 1000) {
                UnitAddRemoveLifeAbility(u, ABILITY_1000_LIFE)
                lifeToAdd = lifeToAdd - 1000
            } else {
                if (lifeToAdd >= 100) {
                    UnitAddRemoveLifeAbility(u, ABILITY_100_LIFE)
                    lifeToAdd = lifeToAdd - 100
                } else {
                    if (lifeToAdd >= 10) {
                        UnitAddRemoveLifeAbility(u, ABILITY_10_LIFE)
                        lifeToAdd = lifeToAdd - 10
                    } else {
                        UnitAddRemoveLifeAbility(u, ABILITY_1_LIFE)
                        lifeToAdd = lifeToAdd - 1
                    }
                }
            }
        }
    }
}

export const SetUnitMaxLife = (u: unit, newMaxLife: number): boolean => {
    let maxLife = R2I(GetUnitState(u, UNIT_STATE_MAX_LIFE))
    if (newMaxLife <= maxLife) {
        return false
    }
    UnitAddMaxLife(u, newMaxLife - maxLife)
    return true
}

export const NewImmobileMonsterForPlayer = (
    mt: MonsterType,
    p: player,
    x: number,
    y: number,
    angle: number,
    disableAttack = true
): unit => {
    let unitTypeId = mt.getUnitTypeId()

    if (Monster.forceUnitTypeIdForNextMonster > 0) {
        unitTypeId = Monster.forceUnitTypeIdForNextMonster
        Monster.forceUnitTypeIdForNextMonster = 0
    }

    if (Monster.forceXforNextMonster != 0) {
        x = Monster.forceXforNextMonster
        Monster.forceXforNextMonster = 0
    }

    if (Monster.forceYforNextMonster != 0) {
        y = Monster.forceYforNextMonster
        Monster.forceYforNextMonster = 0
    }

    let scale: number
    if (angle === -1) {
        monster = Natives.UCreateUnit(p, unitTypeId, x, y, GetRandomDirectionDeg())
    } else {
        monster = Natives.UCreateUnit(p, unitTypeId, x, y, angle)
    }

    // without shadow for everybody if its type says so (-setMonsterShadow), else for the players who chose so
    const shadow = mt.hasShadow() && getUdgEscapers().get(GetPlayerId(GetLocalPlayer()))?.getMonsterShadow()

    if (shadow === false) {
        // Force toggle it to update the shadow
        const skinId = BlzGetUnitSkin(monster)
        BlzSetUnitSkin(monster, skinId === FourCC('hpea') ? FourCC('hfoo') : FourCC('hpea'))
        BlzSetUnitSkin(monster, skinId)
    } else {
        // Unfortunately we can't disable the skin, you'll have to recreate the unit
    }

    SetUnitUseFood(monster, false)

    // The sight of a monster: none at all by default, so that it lights nothing of the level it stands in - a negative
    // value, which the sight falls to faster than to null. A type asked for a sight of its own (a lamp of a dark level,
    // `-setMonsterSight`) gets it here, as the unit is made: this is when the engine works a unit's vision out, and
    // setting the field later on one that never moves changes nothing.
    const sightRadius = mt.getSightRadius()
    BlzSetUnitRealField(monster, UNIT_RF_SIGHT_RADIUS, sightRadius > 0 ? sightRadius : -999999999999999)

    // Remove wander ability
    UnitRemoveAbility(monster, WANDER_SKILL)

    if (mt.isClickable()) {
        SetUnitMaxLife(monster, mt.getMaxLife())
    } else {
        UnitAddAbility(monster, FourCC('Aloc'))
    }

    SetUnitPathing(monster, false)

    const immoSkill = mt.getImmolationSkill() || 0

    immoSkill > 0 && isImmolationSystemEnabled() && UnitAddAbility(monster, immoSkill)

    scale = mt.getScale()
    if (scale !== -1) {
        SetUnitScale(monster, scale, scale, scale)
    }
    SetUnitMoveSpeed(monster, mt.getUnitMoveSpeed())
    if (!Constants.MOBS_VARIOUS_COLORS) {
        SetUnitColor(monster, Natives.UConvertPlayerColor(24))
    }

    if (disableAttack) {
        UnitRemoveAbility(monster, ATTACK_SKILL)
    }

    UnitRemoveType(monster, UNIT_TYPE_PEON)
    if (mt.getHeight() != -1) {
        UnitAddAbility(monster, ABILITY_FORME_CORBEAU)
        SetUnitFlyHeight(monster, mt.getHeight(), 0)
    }

    return monster
}

export const NewImmobileMonster = (
    mt: MonsterType,
    x: number,
    y: number,
    angle: number,
    disableAttack = true
): unit => {
    let p: player
    // A hero unit never goes to a player of the rotation, which takes in the real ones: the player it fell on got its
    // hero icon, from the level starting to its end (Denmark Slide's Illidan of level 2, user's report, 2026-09-25)
    if (mt.isClickable() || IsHeroUnitId(mt.getUnitTypeId())) {
        p = Constants.ENNEMY_PLAYER
    } else {
        p = GetCurrentMonsterPlayer()
    }
    return NewImmobileMonsterForPlayer(mt, p, x, y, angle, disableAttack)
}

/** What the monster type of a unit is: a monster of a level carries its id as user data, a spawned one is registered */
export const getMonsterTypeOfUnit = (u: unit): MonsterType | undefined => {
    const monster = udg_monsters[GetUnitUserData(u)]
    if (monster && monster.u === u) {
        return monster.getMonsterType()
    }

    return udg_spawned_monsters[GetHandleId(u)] ?? undefined
}

/**
 * A point order given to a monster, which plays the animation of its type right after when its type plays it on each
 * move order (onMove). Not for the same order given again to a unit that stopped: it is no new move.
 */
export const issueMonsterPointOrder = (u: unit, order: string, x: number, y: number) => {
    IssuePointOrder(u, order, x, y)

    const mt = getMonsterTypeOfUnit(u)
    if (mt && mt.getAnimationMode() === 'onMove') {
        playMonsterTypeAnimation(mt, u)
    }
}

export const NewPatrolMonster = (mt: MonsterType, x1: number, y1: number, x2: number, y2: number): unit => {
    x1 = Monster.forceX1forNextMonster != 0 ? Monster.forceX1forNextMonster : x1
    x2 = Monster.forceX2forNextMonster != 0 ? Monster.forceX2forNextMonster : x2
    y1 = Monster.forceY1forNextMonster != 0 ? Monster.forceY1forNextMonster : y1
    y2 = Monster.forceY2forNextMonster != 0 ? Monster.forceY2forNextMonster : y2

    Monster.forceX1forNextMonster = 0
    Monster.forceX2forNextMonster = 0
    Monster.forceY1forNextMonster = 0
    Monster.forceY2forNextMonster = 0

    let angle = bj_RADTODEG * Atan2(y1 - y2, x1 - x2)
    monster = NewImmobileMonster(mt, x1, y1, angle)
    issueMonsterPointOrder(monster, 'patrol', x2, y2)
    return monster
}
