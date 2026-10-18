//évènement ajouté à la création de l'unité invisible

import { ServiceManager } from 'Services'
import { EffectUtils } from 'Utils/EffectUtils'
import { createEvent } from 'Utils/mapUtils'
import { Ascii2String } from 'core/01_libraries/Ascii'
import { Constants } from 'core/01_libraries/Constants'
import { hitboxCenter } from 'core/04_STRUCTURES/Monster/HitboxOffset'
import { Monster } from 'core/04_STRUCTURES/Monster/Monster'
import {
    getMonsterOfDestructable,
    getMonsterWidgetTypeId,
    getMonsterWidgetZ,
    isMonsterWidgetAlive,
} from 'core/04_STRUCTURES/Monster/MonsterWidget'
import {
    getRaceShieldKind,
    hitRaceSkillUnit,
    isRacePassiveShieldReady,
    isRaceShielded,
    isRaceSkillUnit,
    isThrowerImmune,
    onUnitKilledHero,
    raiseRacePassiveShield,
} from 'core/04_STRUCTURES/RaceMode/RaceSkillKills'
import { hooks } from 'core/API/GeneralHooks'
import { setDeathCause } from 'core/Log/DeathCause'
import {
    getUdgEscapers,
    getUdgLevels,
    getUdgTerrainSaves,
    udg_monsters,
    udg_spawned_monsters,
} from '../../../../globals'
import type { Escaper } from '../../04_STRUCTURES/Escaper/Escaper'
import { startSlideSpeedAlteration } from '../../04_STRUCTURES/Escaper/SlideSpeedAlteration'
import type { ToggleEvent } from '../../04_STRUCTURES/Events/ToggleEvent'
import { Natives } from '../../wc3_natives_unsecured/Natives'
import { cancelKillingEffectPreview, getKillingEffectIndex, rememberKillingEffectOfDeath } from './AsyncKillingEffects'

/**
 * What a hero touches: a unit (a monster's, a spawned one's, the dummy of a power circle), or the destructable a
 * monster of a destructable type stands as (see MonsterWidget), which carries no user data.
 */
const isPowerCircle = (touched: widget) =>
    !getMonsterOfDestructable(touched) && GetUnitTypeId(touched as unit) === Constants.DUMMY_POWER_CIRCLE

/** The monster of a level it is: by its destructable, or by the user data of its unit */
const getTouchedMonster = (touched: widget) =>
    getMonsterOfDestructable(touched) ?? (udg_monsters[GetUnitUserData(touched as unit)] as Monster | undefined)

/** Whether touching that unit alters the slide speed of the hero, rather than killing it: of a monster or spawned */
const getTouchedSlideSpeedAlteringType = (touched: widget) => {
    const monsterType = getTouchedMonster(touched)?.getMonsterType() ?? udg_spawned_monsters[GetHandleId(touched)]
    return monsterType?.altersSlideSpeed() ? monsterType : undefined
}

const InitTrig_InvisUnit_is_getting_damage = () => {
    let TAILLE_UNITE = 100

    /**
     * What happens when the hero touches something, whether the game told us through the
     * immolation of a monster or our own contact check found it. An effect cannot be immolated,
     * so an async slide has to look for its contacts by hand, and both roads end up here.
     *
     * heroZ comes from the machine that told the contact of a hero sliding as an effect. Every
     * machine holds that hero at a place of its own, and each one reading its height there would
     * have some of them see the contact and the others not: a dead ally revived on some machines
     * only, which is a desync.
     */
    const onEscaperTouchingUnit = (
        escaper: Escaper,
        touchedUnit: widget,
        damage: number,
        heroZ = escaper.getHeroZ()
    ) => {
        const hero = escaper.getHero()

        if (!hero || !escaper.isAlive()) {
            return
        }

        const hauteurHero = heroZ
        const hauteurKillingUnit = getMonsterWidgetZ(touchedUnit)

        if (RAbsBJ(hauteurHero - hauteurKillingUnit) >= TAILLE_UNITE) {
            return
        }

        if (isPowerCircle(touchedUnit)) {
            const targetPlayer = GetUnitUserData(touchedUnit as unit)
            const targetEscaper = getUdgEscapers().get(targetPlayer)

            // Two rescuers sliding as effects may each tell their contact with the circle before either
            // reaches anybody: the second comes back once the hero is up again, and must neither count a
            // save nor revive it twice. Its life is the same on every machine when a packet is applied.
            if (!targetEscaper || targetEscaper.isAlive()) {
                return
            }

            if (escaper.alliedState[targetPlayer]) {
                if (!escaper.isEscaperSecondary()) {
                    ServiceManager.getService('Multiboard').increasePlayerScore(
                        GetPlayerId(escaper.getPlayer()),
                        'saves'
                    )

                    for (const hook of hooks.hooks_onCoopHeroRevive.getHooks()) {
                        hook.execute2(escaper, targetEscaper)
                    }
                }

                targetEscaper.coopReviveHero()
            }

            return
        }

        // A dead monster touches nobody, as the contact check already reads it. Asked again here for a contact told
        // by the machine of an async hero, which may come after the monster died: a banana or a shell of the race
        // mode dies as it kills, and two heroes touching it on the same turn would both die of it
        if (!isMonsterWidgetAlive(touchedUnit)) {
            return
        }

        // a shell just thrown does not touch its thrower yet
        if (isThrowerImmune(touchedUnit, escaper.getId())) {
            return
        }

        // TODO; monsterSpawn mobs are null here, need a reference somehow as they're not in udg_monsters
        onEscaperTouchingMonster(escaper, touchedUnit, damage)
    }

    const gg_trg_InvisUnit_is_getting_damage = createEvent({
        events: [],
        actions: [
            () => {
                if (GetEventDamage() === 0) {
                    return
                }

                const invisUnit = Natives.UGetTriggerUnit()
                const escaper = getUdgEscapers().get(GetUnitUserData(invisUnit))
                const killingUnit = GetEventDamageSource()

                if (!escaper || !killingUnit) {
                    return
                }

                onEscaperTouchingUnit(escaper, killingUnit, GetEventDamage())
            },
        ],
    })

    const setTailleUnite = (newSize: number) => {
        TAILLE_UNITE = newSize
    }

    /** How far apart in height a hero and a unit no longer touch */
    const getTailleUnite = () => TAILLE_UNITE

    /**
     * Whether touching that unit kills the hero for sure. Asked by the machine of an async hero the
     * moment it sees the contact, with the very questions onEscaperTouchingUnit and
     * onEscaperTouchingMonster ask every machine once the contact reaches them: that machine stops the
     * effect there, and shows the killing effect. Whatever a monster does rather than killing answers
     * no - its touch events included, of a terrain save or a monster spawn, which it fires instead of
     * killing - and so does a mortar, which only kills once its damage adds up.
     */
    const doesTouchKill = (escaper: Escaper, touchedUnit: widget, heroZ: number): boolean => {
        if (!escaper.getHero() || !escaper.isAlive() || escaper.isGodModeOn() || escaper.isCoopInvul()) {
            return false
        }

        if (RAbsBJ(heroZ - getMonsterWidgetZ(touchedUnit)) >= TAILLE_UNITE) {
            return false
        }

        if (isThrowerImmune(touchedUnit, escaper.getId())) {
            return false
        }

        // a shield up, or the passive one raised by this very touch
        if (
            isRaceSkillUnit(touchedUnit) &&
            (isRaceShielded(escaper.getId()) || isRacePassiveShieldReady(escaper.getId()))
        ) {
            return false
        }

        if (isPowerCircle(touchedUnit)) {
            return false
        }

        if (getTouchedSlideSpeedAlteringType(touchedUnit)) {
            return false
        }

        const monster = getTouchedMonster(touchedUnit)

        return !(
            monster &&
            (monster.getClearMob() ||
                monster.getPortalMob() ||
                monster.getCircleMob() ||
                monster.getJumpPad() !== undefined ||
                monster.getMonsterType()?.getLifeBonus() ||
                monster.hasAttackGroundPos() ||
                hasMonsterTouchEvents(monster))
        )
    }

    /** The killing effect of touching that unit when touching it kills the hero for sure, and nothing otherwise */
    const getKillingEffectOfTouch = (escaper: Escaper, touchedUnit: widget, heroZ: number): string | undefined => {
        if (!doesTouchKill(escaper, touchedUnit, heroZ)) {
            return undefined
        }

        const monster = getTouchedMonster(touchedUnit)

        return (
            monster?.getMonsterType()?.getKillingEffectStr() ||
            udg_spawned_monsters[GetHandleId(touchedUnit)]?.getKillingEffectStr()
        )
    }

    return {
        TAILLE_UNITE,
        gg_trg_InvisUnit_is_getting_damage,
        onEscaperTouchingUnit,
        setTailleUnite,
        getTailleUnite,
        doesTouchKill,
        getKillingEffectOfTouch,
    }
}

/**
 * The cause of a death by contact, for -desyncProbe: what was touched, where it stood, and how far
 * from where this machine sees the hero - which, for a hero sliding as an effect, only its own machine
 * sees right.
 */
const describeContactDeath = (escaper: Escaper, killingUnit: widget, monster: Monster | undefined) => {
    const x = GetWidgetX(killingUnit)
    const y = GetWidgetY(killingUnit)
    const dx = x - escaper.getHeroX()
    const dy = y - escaper.getHeroY()
    const what = monster
        ? `monster ${monster.getId()} (${monster.getMonsterType()?.label ?? '?'})`
        : `spawned unit (${udg_spawned_monsters[GetHandleId(killingUnit)]?.label ?? '?'})`

    return string.format(
        'contact with %s, type %s, at %d,%d, %d from the hero',
        what,
        Ascii2String(getMonsterWidgetTypeId(killingUnit)),
        math.floor(x),
        math.floor(y),
        math.floor(SquareRoot(dx * dx + dy * dy))
    )
}

/** Where a monster's model is seen, of a level or spawned: its unit, moved by the hitbox offset of its type */
const monsterUnitHitboxCenter = (u: widget) => {
    const monsterType = udg_spawned_monsters[GetHandleId(u)] ?? getTouchedMonster(u)?.getMonsterType()
    return hitboxCenter(u, monsterType?.getHitboxOffsetX() ?? 0, monsterType?.getHitboxOffsetY() ?? 0)
}

/** Whether touching the monster fires events of a terrain save or a monster spawn, which it does rather than killing */
const hasMonsterTouchEvents = (monster: Monster) =>
    getUdgTerrainSaves().findMonsterTouchEventsByMonsterId(monster.getId()).length > 0 ||
    getUdgLevels().findMonsterSpawnEventsByMonsterId('monsterTouch', monster.getId()).length > 0

/** What touching a monster does, telling whether it went the way that kills */
const touchMonster = (escaper: Escaper, killingUnit: widget, damage: number): boolean => {
    const hero = escaper.getHero()

    if (!hero) {
        return false
    }

    if (!escaper.isAlive()) {
        return false
    }

    // A banana or a shell touched raises the passive shield of the race mode when its cooldown allows. Under a shield
    // it does not kill: the reflect one pushes it away, the passive one destroys it (see RaceSkills).
    if (isRaceSkillUnit(killingUnit)) {
        const escaperId = escaper.getId()

        !isRaceShielded(escaperId) && isRacePassiveShieldReady(escaperId) && raiseRacePassiveShield(escaperId)

        if (isRaceShielded(escaperId)) {
            getRaceShieldKind(escaperId) === 'passive' && hitRaceSkillUnit(killingUnit)
            return false
        }
    }

    const monster = getTouchedMonster(killingUnit)

    if (monster) {
        const clearMob = monster.getClearMob()
        const portalMob = monster.getPortalMob()
        const circleMob = monster.getCircleMob()
        const jumpPad = monster.getJumpPad()
        const lifeBonus = monster.getMonsterType()?.getLifeBonus()
        const monsterTouchEvents: ToggleEvent[] = getUdgTerrainSaves().findMonsterTouchEventsByMonsterId(
            monster.getId()
        )
        for (const event of getUdgLevels().findMonsterSpawnEventsByMonsterId('monsterTouch', monster.getId())) {
            monsterTouchEvents.push(event)
        }

        if (clearMob) {
            clearMob.activate()
            return false
        } else if (portalMob) {
            portalMob.activate(monster, escaper, hero)
            return false
        } else if (circleMob) {
            return false
        } else if (jumpPad !== undefined) {
            escaper.setOldDiffZ(jumpPad)
            const effect = monster.getJumpPadEffect()

            if (effect) {
                const center = monsterUnitHitboxCenter(killingUnit)
                EffectUtils.destroyEffect(EffectUtils.addSpecialEffect(effect, center.x, center.y))
            }

            return false
        } else if (lifeBonus) {
            monster?.onEscaperReachingThisLifeBonus(escaper)
            return false
        } else if (monsterTouchEvents.length > 0) {
            for (const event of monsterTouchEvents) {
                event.fire()
            }
            return false
        }
    }

    // it alters the slide speed for a while rather than killing, god mode or not
    const slideSpeedAlteringType = getTouchedSlideSpeedAlteringType(killingUnit)
    if (slideSpeedAlteringType) {
        startSlideSpeedAlteration(escaper, slideSpeedAlteringType.getSlideSpeedAlteration())
        return false
    }

    if (escaper.isGodModeOn()) {
        //god mode effect
        const center = monsterUnitHitboxCenter(killingUnit)
        EffectUtils.destroyEffect(EffectUtils.addSpecialEffect(Constants.GM_KILLING_EFFECT, center.x, center.y))

        //kill monster
        if (escaper.doesGodModeKills()) {
            if (monster) {
                monster.killUnit() //on ne tue pas directement le monstre, pour pouvoir exécuter des actions secondaires éventuelles de la méthode killUnit
            } else {
                // a spawned unit: a monster standing as a destructable is always a monster of a level
                KillUnit(killingUnit as unit)
            }
        }

        return false
    }

    if (!escaper.isCoopInvul()) {
        // a mortar hurts rather than kills: the damage its shell does (see MortarSplash), and a contact 0
        if (monster?.hasAttackGroundPos()) {
            SetWidgetLife(hero, GetWidgetLife(hero) - damage)
        }

        const effectStr =
            monster?.getMonsterType()?.getKillingEffectStr() ||
            udg_spawned_monsters[GetHandleId(killingUnit)]?.getKillingEffectStr()

        // A hero sliding async whose pool holds that model has it explode where it dies, on every
        // machine, named by its death packet (see AsyncKillingEffects) - rather than here, where each
        // machine sees the hero at a place of its own.
        const isExplodedAtDeath =
            !!effectStr && escaper.isHeroAsEffect() && getKillingEffectIndex(escaper.getId(), effectStr) !== -1

        // the damage is already taken from the life above: what is left is what decides
        if (!monster?.hasAttackGroundPos() || GetWidgetLife(hero) <= 0.405) {
            if (effectStr && escaper.isHeroAsEffect()) {
                rememberKillingEffectOfDeath(escaper.getId(), effectStr)
            }

            setDeathCause(escaper.getId(), describeContactDeath(escaper, killingUnit, monster))
            escaper.kill()
            // a banana or a shell of the race mode goes once it has killed, and counts as a kill of its thrower: the
            // hero of another player only, a main one, as the deaths are
            const throwerId = onUnitKilledHero(killingUnit as unit)
            const thrower = throwerId !== undefined ? getUdgEscapers().get(throwerId) : undefined

            if (
                thrower &&
                !thrower.isEscaperSecondary() &&
                !escaper.isEscaperSecondary() &&
                GetPlayerId(thrower.getPlayer()) !== GetPlayerId(escaper.getPlayer())
            ) {
                ServiceManager.getService('Multiboard').increasePlayerScore(GetPlayerId(thrower.getPlayer()), 'kills')
            }
        }

        //effet de tuation du héros par le monstre, suivant le type du monstre
        if (effectStr && !isExplodedAtDeath) {
            const eff = EffectUtils.addSpecialEffect(effectStr, escaper.getHeroX(), escaper.getHeroY())
            EffectUtils.destroyEffect(eff)
        }

        return true
    }

    return false
}

const onEscaperTouchingMonster = (escaper: Escaper, killingUnit: widget, damage: number) => {
    // the killing effect the machine of an async hero showed at once goes back under the ground,
    // unless this touch does go the way that kills
    if (!touchMonster(escaper, killingUnit, damage)) {
        cancelKillingEffectPreview(escaper.getId())
    }
}

const Trig_InvisUnit_is_getting_damage = InitTrig_InvisUnit_is_getting_damage()

export const init_InvisUnit_is_getting_damage = () => {
    return {
        onEscaperTouchingMonster,
        onEscaperTouchingUnit: Trig_InvisUnit_is_getting_damage.onEscaperTouchingUnit,
        doesTouchKill: Trig_InvisUnit_is_getting_damage.doesTouchKill,
        getKillingEffectOfTouch: Trig_InvisUnit_is_getting_damage.getKillingEffectOfTouch,
        Trig_InvisUnit_is_getting_damage,
    }
}

export type IInvisUnit_is_getting_damage = ReturnType<typeof init_InvisUnit_is_getting_damage>
