import { Constants } from 'core/01_libraries/Constants'
import { getGameClockTime } from 'Utils/GameClock'
import { createEvent, createTimer } from 'Utils/mapUtils'
import { Timer } from 'w3ts'
import {
    getUdgEscapers,
    getUdgLevels,
    globals,
    registerSpawnedMonster,
    udg_spawned_monsters,
    unregisterSpawnedMonster,
} from '../../../../globals'
import { Natives } from '../../wc3_natives_unsecured/Natives'
import { CasterShot } from '../Caster/CasterShot'
import type { Escaper } from '../Escaper/Escaper'
import {
    getPlayerCurrentLevelProgression,
    updatePlayerLevelProgression,
} from '../Level/Progression/PlayerLevelProgression'
import type { ChunkEntry } from '../Monster/ContactChunks'
import { forEachMonsterAround, forgetSpawnedUnitInChunks, registerSpawnedUnitInChunks } from '../Monster/ContactChunks'
import { hitboxCenter } from '../Monster/HitboxOffset'
import type { Monster } from '../Monster/Monster'
import { NewImmobileMonster } from '../Monster/Monster_functions'
import type { MonsterType } from '../Monster/MonsterType'
import { isMonsterWidgetStanding } from '../Monster/MonsterWidget'
import { HomingShot } from './HomingShot'
import {
    getRaceSkillBananaLifeTime,
    getRaceSkillBananaMonster,
    getRaceSkillCooldown,
    getRaceSkillPassiveShieldDuration,
    getRaceSkillReflectShieldDuration,
    getRaceSkillShellCanPierce,
    getRaceSkillShellLifeTime,
    getRaceSkillShellMinimumSpeed,
    getRaceSkillShellMonster,
    getRaceSkillShellSpeed,
    isRaceModeActive,
} from './RaceMode'
import type { RaceShieldKind } from './RaceSkillKills'
import {
    clearOnKillHandler,
    isRaceSkillUnit,
    setOnKillHandler,
    setRacePassiveShield,
    setRaceShielded,
    setSkillThrower,
    setThrowerImmunity,
} from './RaceSkillKills'

/**
 * The skills of the race mode, Mario Kart style: a banana laid behind the hero, a shell thrown in front of it, a shield
 * around it. Each a Warcraft III ability of the map, given to every hero while the race mode is played: 'Aban' for
 * the banana and 'Ashe' for the shell while their monster is set, 'Aref' for the shield. Each its own cooldown, the
 * shield's being the defense one, started at the "Go!" of each race start and again at each use of that skill -
 * but the shield's, ready at the "Go!".
 * The banana and the shell only while the hero slides, alive; the shield while it is alive.
 *
 * A passive shield, the ability 'Apsd', sharing the reflect cooldown, is raised for skillPassiveShieldDuration by
 * touching a banana or a shell while that cooldown is not running: no banana nor shell kills its hero meanwhile, and
 * those that go into it die there, as when they kill.
 *
 * That shared defense cooldown lasts skillDefenseCooldownFromActive when the reflect shield is cast, and
 * skillDefenseCooldownFromPassive when the passive shield is raised: whichever started it, both abilities wait for it.
 *
 * The shield lasts skillReflectShieldDuration: no banana nor shell kills its hero meanwhile (see RaceSkillKills). The
 * shells going into it bounce off it as off an obstacle, an improved shell homing in on nobody any more, and the
 * bananas lying in it are pushed out of it, slowly. From the place every machine agrees the hero is, carried ahead by
 * the time the last packet about it took (Escaper.getSyncedHeroAheadX), as the improved shells home in on it.
 *
 * The cooldowns are counted here, on timers every machine starts on the same turn, and shown on the abilities: a
 * cooldown the engine starts or ends by itself (the cast of a skill that cannot be used, a hero revived, an ability
 * given again) is set back to the one counted here.
 *
 * A cast reaches every machine on the same turn. A hero every machine sees at the same place throws there and then. A hero sliding as an effect is only where its own machine sees it: that machine tells every machine where it
 * is, how it looks and how fast it slides, and the skill is thrown when that packet comes back, on the same turn
 * everywhere - with the ground the hero covered meanwhile, read on a game clock every machine agrees on.
 *
 * Two of them meeting, a shell hitting a banana or another shell, both die there.
 *
 * A monster of a type killable with skills (-setMonsterKillableWithSkills) that a banana or a shell touches dies, and
 * the banana or the shell with it, but a piercing shell. A trigger mob killed sets its clear mob off (see ClearMob).
 *
 * A shell hitting a monster of a type with an improved shell (-setMonsterImprovedShellTrigger) turns into it: a monster
 * homing in on the hero just ahead of its thrower in the level. The thrower first, the shell only goes.
 *
 * Almost no immunity: a hero can die of its own banana, and of its own shell once SHELL_THROWER_IMMUNITY is over. Both die where they have killed, unless a shell pierces, and their body goes BODY_DURATION later.
 */

/** The skills with a cooldown of their own */
type RaceSkill = 'banana' | 'shell' | 'reflect'
/** The skills thrown from where the hero is: the place of a hero sliding async comes in a packet */
type ThrownRaceSkill = 'banana' | 'shell'
/** The abilities given to the heroes: one per skill, and the passive shield, which shares the reflect cooldown */
type RaceAbility = RaceSkill | 'passiveShield'

const SKILL_IDS: { [skill: string]: number } = { banana: 0, shell: 1, reflect: 2 }
const SKILLS: RaceSkill[] = ['banana', 'shell', 'reflect']
const ABILITIES: RaceAbility[] = ['banana', 'shell', 'reflect', 'passiveShield']
const ABILITY_CODES: { [ability: string]: string } = {
    banana: 'Aban',
    shell: 'Ashe',
    reflect: 'Aref',
    passiveShield: 'Apsd',
}
/**
 * The cooldown a skill shows while waiting for a countdown that has not started yet - at the game start, until the last
 * hero appears - its length unknown: long enough to outlast that wait
 */
const WAITING_FOR_COUNTDOWN_COOLDOWN = 3600

const SHIELD_MODEL = 'Abilities\\Spells\\Human\\ManaShield\\ManaShieldCaster.mdl'
const PASSIVE_SHIELD_MODEL = 'Abilities\\Spells\\NightElf\\TrueshotAura\\TrueshotAura.mdl'
const SHIELD_SOUND = 'Abilities\\Spells\\Human\\ManaShield\\ManaShieldCaster1.flac'
/** In milliseconds */
const SHIELD_SOUND_DURATION = 2000
/** How far around the centre of the hero the shield reaches, the reach of a banana or a shell added */
const SHIELD_RADIUS = 80
/** Where the model of a shield going is sent, far under the map, out of sight */
const SHIELD_HIDDEN_Z = -1000
/** How fast a banana lying in a shield is pushed out of it, a second */
const SHIELD_BANANA_PUSH_SPEED = 150

const SKILL_PREFIX = 'MEC_RSK'
const FIELD_SEPARATOR = '|'

/** Past the reach of the monster and the hero, so that throwing never kills the thrower */
const SAFETY_MARGIN = 16
/**
 * How long a shell cannot touch its thrower, in seconds. The machine of a hero sliding async places it from where
 * the hero was when the key was pressed, carried on in a straight line at the speed it had: a hero that turned or
 * sped up meanwhile is elsewhere, and could run into it. After that it can, a shell bouncing back at it included.
 */
const SHELL_THROWER_IMMUNITY = 0.5
/**
 * How often the abilities are given to the heroes or taken from them, as the race mode is played or not, and their
 * cooldowns set back to the ones counted here
 */
const ABILITIES_REFRESH_PERIOD = 0.1
/**
 * How often the bananas and shells are asked whether two of them meet: at each step of the shells (CasterShot), so
 * that two crossing head-on do not step over each other
 */
const MEETING_PERIOD = 0.01
/** The reach of a banana or a shell without an immolation radius, as the bounce of a shot */
const MIN_MEETING_RADIUS = 16
/** How long the body of a banana or a shell that killed stays before it goes */
const BODY_DURATION = 2

type SkillState = {
    isReady: { [skill: string]: boolean | undefined }
    cooldownTimers: { [skill: string]: Timer | undefined }
    /** Cast by a hero sliding async: waiting for the packet of its machine telling where it was */
    isPending: { [skill: string]: boolean | undefined }
    /**
     * The length of the cooldown its timer counts, as the ability shows it: the countdown it waited through added at
     * the "Go!", so that the sweep of the button carries on from where it was
     */
    shownLengths: { [skill: string]: number | undefined }
}

const states: SkillState[] = []

/**
 * The countdown of a race start under way, until the "Go!" the cooldowns start at: on a timer every machine starts on
 * the same turn, for the skills to show how long they really wait - that countdown, then their cooldown
 */
let countdown: { timer: Timer; length: number } | undefined

const stopCountdown = () => {
    countdown?.timer.destroy()
    countdown = undefined
}

/**
 * A banana or a shell of a level, removed with its race. Two of them meeting both die (see checkSkillObjectsMeeting):
 * where they are, how far they reach, and how each dies, as when it kills a hero.
 */
type SkillObject = {
    destroy: (this: void) => void
    unit: unit
    radius: number
    offsetX: number
    offsetY: number
    /** Neither dead nor gone: a body waiting to go meets nothing */
    isActive: (this: void) => boolean
    hit: (this: void) => void
    /** Whether it dies where it kills a monster killable with skills: a piercing shell goes on */
    diesOnMonsterKill: boolean
    /**
     * What a shield does to it, a circle around a hero it may have gone into, given for its unit (the hitbox offset
     * taken off the centre): a shell bounces off it, a banana is pushed out of it slowly
     */
    repel?: (this: void, centerX: number, centerY: number, radius: number) => void
}

const objectsByLevelId: { [levelId: number]: SkillObject[] | undefined } = {}

const getState = (escaperId: number) => {
    let state = states[escaperId]

    if (!state) {
        state = { isReady: {}, cooldownTimers: {}, isPending: {}, shownLengths: {} }
        states[escaperId] = state
    }

    return state
}

const resetState = (state: SkillState) => {
    for (const skill of SKILLS) {
        state.cooldownTimers[skill]?.destroy()
        state.cooldownTimers[skill] = undefined
        state.isReady[skill] = false
        state.isPending[skill] = false
    }
}

/** Not ready, every cooldown stopped, waiting for the "Go!": a race being prepared, or the race mode off */
export const resetRaceSkills = () => {
    stopCountdown()

    for (let i = 0; i < Constants.NB_ESCAPERS; i++) {
        if (!states[i]) {
            continue
        }

        resetState(states[i])
        lowerShield(i)
        hideReadyProtection(i)

        const escaper = getUdgEscapers().get(i)
        const hero = escaper?.getHero()

        for (const ability of ABILITIES) {
            hero && GetUnitAbilityLevel(hero, getAbilityId(ability)) > 0 && showWaitingCooldown(hero, ability)
        }
    }
}

/**
 * The countdown of a race start begins, the "Go!" that many seconds away: every skill shows that wait, then its
 * cooldown
 */
export const startRaceSkillsCountdown = (length: number) => {
    stopCountdown()
    countdown = { timer: createTimer(length, false, () => {}), length }

    for (let i = 0; i < Constants.NB_ESCAPERS; i++) {
        const hero = states[i] && getUdgEscapers().get(i)?.getHero()

        if (!hero) {
            continue
        }

        for (const ability of ABILITIES) {
            !states[i].cooldownTimers[getSkillOf(ability)] &&
                GetUnitAbilityLevel(hero, getAbilityId(ability)) > 0 &&
                showWaitingCooldown(hero, ability)
        }
    }
}

const getMonsterOf = (skill: RaceSkill) =>
    skill === 'banana' ? getRaceSkillBananaMonster() : skill === 'shell' ? getRaceSkillShellMonster() : undefined

/** Which shield starts the defense cooldown, which both share: its length depends on it */
type DefenseCooldownFrom = 'active' | 'passive'

/** The shields have the defense cooldown, as long as the shield starting it says */
const getCooldownOf = (skill: RaceSkill, from: DefenseCooldownFrom = 'active') =>
    getRaceSkillCooldown(skill !== 'reflect' ? skill : from === 'passive' ? 'defenseFromPassive' : 'defenseFromActive')

const getAbilityId = (ability: RaceAbility) => FourCC(ABILITY_CODES[ability])

/** The skill whose cooldown the ability shows: the passive shield shows the reflect one, which it shares */
const getSkillOf = (ability: RaceAbility): RaceSkill => (ability === 'passiveShield' ? 'reflect' : ability)

/** The abilities showing the cooldown of the skill */
const getAbilitiesOf = (skill: RaceSkill): RaceAbility[] =>
    skill === 'reflect' ? ['reflect', 'passiveShield'] : [skill]

/**
 * Whether the hero is given the ability: the race mode played, and the monster of the skill set if it throws one
 */
const shouldHaveAbility = (ability: RaceAbility) =>
    isRaceModeActive() && (ability === 'reflect' || ability === 'passiveShield' || !!getMonsterOf(ability))

/** The cooldown shown on the ability: its length, for the sweep of the button, and what remains of it */
const showCooldown = (hero: unit, abilityId: number, cooldown: number, remaining: number) => {
    BlzSetUnitAbilityCooldown(hero, abilityId, 0, cooldown)

    if (remaining > 0) {
        BlzStartUnitAbilityCooldown(hero, abilityId, remaining)
    } else {
        BlzEndUnitAbilityCooldown(hero, abilityId)
    }
}

/**
 * A skill waiting for the "Go!": the countdown left then its cooldown, or WAITING_FOR_COUNTDOWN_COOLDOWN before the
 * countdown starts
 */
const showWaitingCooldown = (hero: unit, ability: RaceAbility) => {
    if (!countdown) {
        showCooldown(hero, getAbilityId(ability), WAITING_FOR_COUNTDOWN_COOLDOWN, WAITING_FOR_COUNTDOWN_COOLDOWN)
        return
    }

    const skill = getSkillOf(ability)
    const cooldown = isReadyAtGo(skill) ? 0 : getCooldownOf(skill)

    showCooldown(hero, getAbilityId(ability), countdown.length + cooldown, countdown.timer.remaining + cooldown)
}

/**
 * The ability given to the hero or taken from it, and showing the cooldown counted here: none when ready, what its
 * timer has left while it runs, the wait for the "Go!" while no timer runs yet (showWaitingCooldown). A cooldown already running on the
 * ability is left as it is: it was set from here, the engine only ends one early.
 */
const refreshAbility = (escaper: Escaper, ability: RaceAbility) => {
    const hero = escaper.getHero()

    if (!hero) {
        return
    }

    const skill = getSkillOf(ability)
    const abilityId = getAbilityId(ability)
    const hasAbility = GetUnitAbilityLevel(hero, abilityId) > 0

    if (!shouldHaveAbility(ability)) {
        hasAbility && UnitRemoveAbility(hero, abilityId)
        return
    }

    if (!hasAbility) {
        UnitAddAbility(hero, abilityId)
        UnitMakeAbilityPermanent(hero, true, abilityId)
    }

    const state = getState(escaper.getId())
    const isCoolingDown = BlzGetUnitAbilityCooldownRemaining(hero, abilityId) > 0

    if (state.isReady[skill]) {
        isCoolingDown && BlzEndUnitAbilityCooldown(hero, abilityId)
        return
    }

    if (!isCoolingDown) {
        const timer = state.cooldownTimers[skill]

        timer
            ? showCooldown(hero, abilityId, state.shownLengths[skill] ?? getCooldownOf(skill), timer.remaining)
            : showWaitingCooldown(hero, ability)
    }
}

const setReady = (escaperId: number, skill: RaceSkill) => {
    const state = getState(escaperId)
    const escaper = getUdgEscapers().get(escaperId)

    state.cooldownTimers[skill]?.destroy()
    state.cooldownTimers[skill] = undefined
    state.isReady[skill] = !!escaper

    if (escaper) {
        for (const ability of getAbilitiesOf(skill)) {
            refreshAbility(escaper, ability)
        }
    }
}

/**
 * waited: the countdown the skill showed before its cooldown, which the sweep of its button goes on from. from: for the
 * defense, the shield starting its cooldown, which chooses how long it lasts
 */
const startCooldown = (escaper: Escaper, skill: RaceSkill, waited = 0, from: DefenseCooldownFrom = 'active') => {
    const escaperId = escaper.getId()
    const state = getState(escaperId)
    const cooldown = getCooldownOf(skill, from)
    const hero = escaper.getHero()

    state.cooldownTimers[skill]?.destroy()
    state.isReady[skill] = false
    state.cooldownTimers[skill] = createTimer(cooldown, false, () => setReady(escaperId, skill))
    state.shownLengths[skill] = waited + cooldown

    for (const ability of getAbilitiesOf(skill)) {
        if (hero && GetUnitAbilityLevel(hero, getAbilityId(ability)) > 0) {
            showCooldown(hero, getAbilityId(ability), waited + cooldown, cooldown)
        }
    }
}

/** The defense, the shields, is ready at the "Go!": its cooldown only starts as a shield is raised */
const isReadyAtGo = (skill: RaceSkill) => skill === 'reflect'

/** The race starts: every hero waits for each of its skills, but the ones ready at once (isReadyAtGo) */
export const startRaceSkillCooldowns = () => {
    const waited = countdown?.length ?? 0

    stopCountdown()

    for (let i = 0; i < Constants.NB_ESCAPERS; i++) {
        const escaper = getUdgEscapers().get(i)

        if (escaper) {
            resetState(getState(i))

            for (const skill of SKILLS) {
                isReadyAtGo(skill) ? setReady(i, skill) : startCooldown(escaper, skill, waited)
            }
        }
    }
}

const addObject = (levelId: number, object: SkillObject) => {
    let objects = objectsByLevelId[levelId]

    if (!objects) {
        objects = []
        objectsByLevelId[levelId] = objects
    }

    objects.push(object)
}

/** The bananas and shells of a level go: its race ends or starts again */
export const clearRaceSkillObjectsOfLevel = (levelId: number) => {
    const objects = objectsByLevelId[levelId]

    if (!objects) {
        return
    }

    objectsByLevelId[levelId] = undefined

    for (const object of objects) {
        object.destroy()
    }
}

/** The skill object of a monster type, at its unit: its reach centred off it by its hitbox offset */
const makeSkillObject = (
    monsterType: MonsterType,
    unit: unit,
    destroy: () => void,
    isActive: () => boolean,
    hit: () => void,
    diesOnMonsterKill = true
): SkillObject => ({
    destroy,
    unit,
    radius: RMaxBJ(monsterType.getImmolationRadius(), MIN_MEETING_RADIUS),
    offsetX: monsterType.getHitboxOffsetX(),
    offsetY: monsterType.getHitboxOffsetY(),
    isActive,
    hit,
    diesOnMonsterKill,
})

const doSkillObjectsMeet = (a: SkillObject, b: SkillObject) => {
    const dx = GetUnitX(a.unit) + a.offsetX - (GetUnitX(b.unit) + b.offsetX)
    const dy = GetUnitY(a.unit) + a.offsetY - (GetUnitY(b.unit) + b.offsetY)
    const reach = a.radius + b.radius
    return dx * dx + dy * dy <= reach * reach
}

/**
 * Two bananas or shells meeting, of the same level, both die there - a shell hitting a banana, two shells crossing.
 * Run on every machine alike: the units stand at their synced places, and each level's objects are walked in the
 * order they were thrown, so the same pairs are found everywhere.
 */
const checkSkillObjectsMeeting = () => {
    for (const [_, objects] of pairs(objectsByLevelId)) {
        if (!objects || objects.length < 2) {
            continue
        }

        for (let i = 0; i < objects.length; i++) {
            const a = objects[i]

            for (let j = i + 1; j < objects.length && a.isActive(); j++) {
                const b = objects[j]

                if (b.isActive() && doSkillObjectsMeet(a, b)) {
                    a.hit()
                    b.hit()
                }
            }
        }
    }
}

/**
 * The monsters a banana or a shell kills at this step, gathered before any of them dies: a death changes the chunks
 * being walked, and sets off the clear mob of a trigger mob, which kills or disables others
 */
const skillKills = {
    object: undefined as SkillObject | undefined,
    x: 0,
    y: 0,
    count: 0,
    widgets: [] as widget[],
    /** The monster of a level of each widget, false for a spawned unit */
    monsters: [] as (Monster | false)[],
}

/** A monster of a type killable with skills, standing and enabled, that the banana or shell touches */
const findMonsterKilledBySkill = (entry: ChunkEntry) => {
    const object = skillKills.object

    if (!object || entry.monster?.isDisabled() || isRaceSkillUnit(entry.widget)) {
        return
    }

    const monsterType = entry.monster?.getMonsterType() ?? udg_spawned_monsters[GetHandleId(entry.widget)]

    if (!monsterType?.isKillableWithSkills() || !isMonsterWidgetStanding(entry.widget)) {
        return
    }

    const center = hitboxCenter(entry.widget, entry.offsetX, entry.offsetY)
    const dx = skillKills.x - center.x
    const dy = skillKills.y - center.y
    const reach = object.radius + RMaxBJ(entry.reach, MIN_MEETING_RADIUS)

    if (dx * dx + dy * dy <= reach * reach) {
        skillKills.widgets[skillKills.count] = entry.widget
        skillKills.monsters[skillKills.count] = entry.monster ?? false
        skillKills.count++
    }
}

/**
 * The monsters of a type killable with skills a banana or a shell touches die, and it dies there too, unless it is a
 * piercing shell. A monster of a level dies as god mode kills it (Monster.killUnit), which sets off its clear mob if it
 * is a trigger mob; a spawned unit simply dies. Run on every machine alike, as checkSkillObjectsMeeting.
 */
const checkSkillObjectsKillingMonsters = () => {
    for (const [_, objects] of pairs(objectsByLevelId)) {
        if (!objects) {
            continue
        }

        for (const object of objects) {
            if (!object.isActive()) {
                continue
            }

            skillKills.object = object
            skillKills.x = GetUnitX(object.unit) + object.offsetX
            skillKills.y = GetUnitY(object.unit) + object.offsetY
            skillKills.count = 0
            forEachMonsterAround(
                skillKills.x,
                skillKills.y,
                skillKills.x,
                skillKills.y,
                object.radius,
                findMonsterKilledBySkill
            )
            skillKills.object = undefined

            const count = skillKills.count

            if (count === 0) {
                continue
            }

            for (let i = 0; i < count; i++) {
                const monster = skillKills.monsters[i]

                if (monster) {
                    monster.killUnit()
                } else {
                    // a spawned unit: a monster standing as a destructable is always a monster of a level
                    KillUnit(skillKills.widgets[i] as unit)
                }
            }

            object.diesOnMonsterKill && object.hit()
        }
    }
}

/**
 * The shield of a hero: its effect, made on every machine as a handle is game state, each moving it to where it sees
 * the hero; the timer ending it, started on every machine on the same turn
 */
type Shield = { kind: RaceShieldKind; effect: effect | undefined; timer: Timer }

const shields: { [escaperId: number]: Shield | undefined } = {}

/**
 * Hidden first: an effect does not visually disappear the instant it is destroyed. The scale alone is not enough for
 * some models, whose death leaves them standing where they were: out of sight under the map too.
 */
const hideAndDestroyEffect = (whichEffect: effect) => {
    BlzSetSpecialEffectScale(whichEffect, 0)
    BlzSetSpecialEffectAlpha(whichEffect, 0)
    BlzSetSpecialEffectZ(whichEffect, SHIELD_HIDDEN_Z)
    DestroyEffect(whichEffect)
}

const lowerShield = (escaperId: number) => {
    const shield = shields[escaperId]

    if (!shield) {
        return
    }

    shields[escaperId] = undefined
    setRaceShielded(escaperId, undefined)
    shield.timer.destroy()
    shield.effect && hideAndDestroyEffect(shield.effect)
}

/**
 * Around the heroes whose passive shield is ready (isPassiveShieldReady), the model of that shield: they are protected,
 * and every player sees it. Shown and hidden from synced state, on every machine as a handle is game state, each moving
 * it to where it sees the hero.
 */
const readyProtectionEffects: { [escaperId: number]: effect | undefined } = {}

const hideReadyProtection = (escaperId: number) => {
    const readyProtectionEffect = readyProtectionEffects[escaperId]

    if (readyProtectionEffect) {
        readyProtectionEffects[escaperId] = undefined
        hideAndDestroyEffect(readyProtectionEffect)
    }
}

/** Each ready protection shown or hidden as the passive shield is ready or not, and following its hero */
const refreshReadyProtections = () => {
    for (let i = 0; i < Constants.NB_ESCAPERS; i++) {
        if (!isPassiveShieldReady(i)) {
            hideReadyProtection(i)
            continue
        }

        const escaper = getUdgEscapers().get(i)

        if (!escaper) {
            continue
        }

        const x = escaper.getHeroX()
        const y = escaper.getHeroY()
        const readyProtectionEffect = readyProtectionEffects[i] ?? AddSpecialEffect(PASSIVE_SHIELD_MODEL, x, y)

        readyProtectionEffects[i] = readyProtectionEffect
        // where this machine sees the hero: only a picture
        readyProtectionEffect && BlzSetSpecialEffectPosition(readyProtectionEffect, x, y, escaper.getHeroZ())
    }
}

/**
 * On every machine on the same turn, by a cast or a touch: the shield, a new one replacing the one still up. The
 * passive one has a model of its own, and no sound.
 */
const raiseShield = (escaper: Escaper, kind: RaceShieldKind) => {
    const escaperId = escaper.getId()
    const duration = kind === 'reflect' ? getRaceSkillReflectShieldDuration() : getRaceSkillPassiveShieldDuration()

    lowerShield(escaperId)
    setRaceShielded(escaperId, kind)
    shields[escaperId] = {
        kind,
        effect: AddSpecialEffect(
            kind === 'reflect' ? SHIELD_MODEL : PASSIVE_SHIELD_MODEL,
            escaper.getHeroX(),
            escaper.getHeroY()
        ),
        timer: createTimer(duration, false, () => lowerShield(escaperId)),
    }
    kind === 'reflect' && escaper.runSoundOnHero(SHIELD_SOUND, SHIELD_SOUND_DURATION)
}

/**
 * Whether a banana or a shell touching the hero now raises its passive shield: the race mode played, the hero alive
 * with the ability (a map without 'Apsd' has no passive shield), no shield up, and the reflect cooldown it shares not
 * running. Asked on every machine on the same turn, from synced state.
 */
const isPassiveShieldReady = (escaperId: number) => {
    const escaper = getUdgEscapers().get(escaperId)
    const hero = escaper?.getHero()

    return (
        !!escaper &&
        !!hero &&
        isRaceModeActive() &&
        !!escaper.isAlive() &&
        !shields[escaperId] &&
        !!states[escaperId]?.isReady['reflect'] &&
        GetUnitAbilityLevel(hero, getAbilityId('passiveShield')) > 0
    )
}

/**
 * The touch of a banana or a shell raises the passive shield, starting the reflect cooldown it shares, as long as
 * skillDefenseCooldownFromPassive
 */
const raisePassiveShield = (escaperId: number) => {
    const escaper = getUdgEscapers().get(escaperId)

    if (escaper && isPassiveShieldReady(escaperId)) {
        startCooldown(escaper, 'reflect', 0, 'passive')
        raiseShield(escaper, 'passive')
    }
}

/**
 * Each shield follows its hero, and acts on the bananas and the shells of its level that went into it: the reflect one
 * pushes them away, the passive one destroys them, as when they kill. Walked by
 * escaper id, and each level's objects in the order they were thrown, from synced places: the same on every machine.
 * A hero dead or gone loses its shield.
 */
const checkShields = () => {
    for (let i = 0; i < Constants.NB_ESCAPERS; i++) {
        const shield = shields[i]

        if (!shield) {
            continue
        }

        const escaper = getUdgEscapers().get(i)

        if (!escaper || !escaper.getHero() || !escaper.isAlive()) {
            lowerShield(i)
            continue
        }

        // where this machine sees the hero: only a picture
        shield.effect &&
            BlzSetSpecialEffectPosition(shield.effect, escaper.getHeroX(), escaper.getHeroY(), escaper.getHeroZ())

        const objects = objectsByLevelId[getUdgLevels().getCurrentLevel(escaper).getId()]

        if (!objects) {
            continue
        }

        const centerX = escaper.getSyncedHeroAheadX()
        const centerY = escaper.getSyncedHeroAheadY()

        for (const object of objects) {
            if (!object.isActive()) {
                continue
            }

            const radius = SHIELD_RADIUS + object.radius

            if (shield.kind === 'reflect') {
                object.repel?.(centerX - object.offsetX, centerY - object.offsetY, radius)
                continue
            }

            const dx = GetUnitX(object.unit) + object.offsetX - centerX
            const dy = GetUnitY(object.unit) + object.offsetY - centerY

            dx * dx + dy * dy < radius * radius && object.hit()
        }
    }
}

/** Read from synced state only: asked on every machine on the same turn, they all answer alike */
const canThrowSkill = (escaper: Escaper, skill: RaceSkill) =>
    isRaceModeActive() &&
    !!escaper.getHero() &&
    !!escaper.isAlive() &&
    (skill === 'reflect' || (escaper.isSliding() && !!getMonsterOf(skill)))

const canUseSkill = (escaper: Escaper, skill: RaceSkill) =>
    !!states[escaper.getId()]?.isReady[skill] && canThrowSkill(escaper, skill)

/**
 * Far enough from the hero for the monster not to touch it: from the centre of its hitbox, which its unit stands off
 * by the hitbox offset of its type (see HitboxOffset), so this is where the hitbox goes, not the unit
 */
const getSafeDistance = (monsterType: MonsterType, escaper: Escaper) =>
    monsterType.getImmolationRadius() + escaper.getHeroReach() + SAFETY_MARGIN

/** Behind where the hero slides to, which is where it looks, or the other way round on a mirror slide */
const throwBanana = (
    escaper: Escaper,
    monsterType: MonsterType,
    x: number,
    y: number,
    facing: number,
    slideSpeed: number
) => {
    const angle = slideSpeed >= 0 ? facing + 180 : facing
    const distance = getSafeDistance(monsterType, escaper)
    // its unit back by its hitbox offset: thrown the other way, the offset would have brought it nearer or further
    let bananaX = x + distance * CosBJ(angle) - monsterType.getHitboxOffsetX()
    let bananaY = y + distance * SinBJ(angle) - monsterType.getHitboxOffsetY()
    const banana = NewImmobileMonster(monsterType, bananaX, bananaY, angle + 180)

    registerSpawnedMonster(banana, monsterType)
    registerSpawnedUnitInChunks(
        banana,
        monsterType.getImmolationRadius(),
        bananaX,
        bananaY,
        bananaX,
        bananaY,
        'raceBanana'
    )

    let isDestroyed = false
    let bodyTimer: Timer | undefined
    let lifeTimer: Timer | undefined

    const destroy = () => {
        if (isDestroyed) {
            return
        }

        isDestroyed = true
        bodyTimer?.destroy()
        lifeTimer?.destroy()
        clearOnKillHandler(banana)
        unregisterSpawnedMonster(banana)
        forgetSpawnedUnitInChunks(banana)
        RemoveUnit(banana)
    }

    let isDead = false

    // dies at once, so that it kills nobody else, and goes a while later - the contact that killed may still be
    // walking the chunks it is forgotten from. The same when it meets another banana or a shell
    const hit = () => {
        if (isDead || isDestroyed) {
            return
        }

        isDead = true
        clearOnKillHandler(banana)
        KillUnit(banana)
        lifeTimer?.destroy()
        lifeTimer = undefined
        bodyTimer = createTimer(BODY_DURATION, false, destroy)
    }

    setOnKillHandler(banana, hit)
    setSkillThrower(banana, escaper.getId())

    // one that killed nobody goes at the end of its life time
    lifeTimer = createTimer(getRaceSkillBananaLifeTime(), false, destroy)

    const object = makeSkillObject(monsterType, banana, destroy, () => !isDead && !isDestroyed, hit)

    // out of a shield, slowly, straight away from its centre
    object.repel = (centerX, centerY, radius) => {
        const dx = bananaX - centerX
        const dy = bananaY - centerY
        const squaredDistance = dx * dx + dy * dy

        if (squaredDistance >= radius * radius || squaredDistance <= 0) {
            return
        }

        const distance = SquareRoot(squaredDistance)
        const push = RMinBJ(SHIELD_BANANA_PUSH_SPEED * MEETING_PERIOD, radius - distance)

        bananaX = RMinBJ(RMaxBJ(bananaX + (dx / distance) * push, globals.MAP_MIN_X), globals.MAP_MAX_X)
        bananaY = RMinBJ(RMaxBJ(bananaY + (dy / distance) * push, globals.MAP_MIN_Y), globals.MAP_MAX_Y)
        SetUnitX(banana, bananaX)
        SetUnitY(banana, bananaY)
        registerSpawnedUnitInChunks(
            banana,
            monsterType.getImmolationRadius(),
            bananaX,
            bananaY,
            bananaX,
            bananaY,
            'raceBanana'
        )
    }

    addObject(getUdgLevels().getCurrentLevel(escaper).getId(), object)
}

/**
 * The hero just ahead of the thrower in the current level: among the heroes alive on its level whose progression is
 * higher than its own, the one whose progression is the lowest. Undefined for the first. Walked by escaper id, never
 * with pairs, so that a tie gives the same hero on every machine - the lowest id. The progressions are worked out
 * afresh from the positions every machine agrees on.
 */
const getHeroJustAhead = (thrower: Escaper): Escaper | undefined => {
    const levelId = getUdgLevels().getCurrentLevel(thrower).getId()

    updatePlayerLevelProgression(thrower)
    const throwerProgression = getPlayerCurrentLevelProgression(thrower)

    let justAhead: Escaper | undefined
    let justAheadProgression = 0

    for (let i = 0; i < Constants.NB_ESCAPERS; i++) {
        const escaper = getUdgEscapers().get(i)

        if (
            !escaper ||
            escaper === thrower ||
            !escaper.getHero() ||
            !escaper.isAlive() ||
            getUdgLevels().getCurrentLevel(escaper).getId() !== levelId
        ) {
            continue
        }

        updatePlayerLevelProgression(escaper)
        const progression = getPlayerCurrentLevelProgression(escaper)

        if (progression > throwerProgression && (!justAhead || progression < justAheadProgression)) {
            justAhead = escaper
            justAheadProgression = progression
        }
    }

    return justAhead
}

/** The monster a shell meets at this step, held here so that one function can be given to the chunks */
const shellMeeting = {
    shellUnit: undefined as unit | undefined,
    x: 0,
    y: 0,
    radius: 0,
    triggerType: undefined as MonsterType | undefined,
}

/** The first monster of a type with an improved shell the shell touches, from their hitboxes */
const findImprovedShellTrigger = (entry: ChunkEntry) => {
    if (shellMeeting.triggerType || entry.widget === shellMeeting.shellUnit || entry.monster?.isDisabled()) {
        return
    }

    const monsterType = entry.monster?.getMonsterType() ?? udg_spawned_monsters[GetHandleId(entry.widget)]

    if (!monsterType || !monsterType.getImprovedShellMonsterType()) {
        return
    }

    if (!isMonsterWidgetStanding(entry.widget)) {
        return
    }

    const center = hitboxCenter(entry.widget, entry.offsetX, entry.offsetY)
    const dx = shellMeeting.x - center.x
    const dy = shellMeeting.y - center.y
    const reach = shellMeeting.radius + RMaxBJ(entry.reach, MIN_MEETING_RADIUS)

    if (dx * dx + dy * dy <= reach * reach) {
        shellMeeting.triggerType = monsterType
    }
}

/**
 * The improved shell a shell turns into, where it is and going the way it went, homing in on the hero just ahead of
 * the thrower. Like a shell, it dies where it kills a hero - any hero, its target or not, its thrower included - or
 * meets a banana or a shell.
 */
const launchImprovedShell = (
    thrower: Escaper,
    triggerType: MonsterType,
    improvedType: MonsterType,
    target: Escaper,
    x: number,
    y: number,
    angle: number
) => {
    const levelId = getUdgLevels().getCurrentLevel(thrower).getId()

    const improvedShell = new HomingShot(
        improvedType,
        x,
        y,
        angle,
        triggerType.getImprovedShellSpeed(),
        triggerType.getImprovedShellLifeTime(),
        target,
        escaper =>
            !!escaper.getHero() && !!escaper.isAlive() && getUdgLevels().getCurrentLevel(escaper).getId() === levelId,
        triggerType.getImprovedShellTargetEffect()
    )
    const improvedShellUnit = improvedShell.unite

    improvedShell.onDestroy = () => {
        // its handle id will be given to another unit
        clearOnKillHandler(improvedShellUnit)
    }

    let bodyTimer: Timer | undefined

    const destroy = () => {
        bodyTimer?.destroy()
        bodyTimer = undefined
        improvedShell.destroy()
    }

    let isDead = false

    const hit = () => {
        if (isDead || improvedShell.isDestroyed()) {
            return
        }

        isDead = true
        clearOnKillHandler(improvedShellUnit)
        improvedShell.die()
        bodyTimer = createTimer(BODY_DURATION, false, destroy)
    }

    setOnKillHandler(improvedShellUnit, hit)
    setSkillThrower(improvedShellUnit, thrower.getId())

    const object = makeSkillObject(
        improvedType,
        improvedShellUnit,
        destroy,
        () => !isDead && !improvedShell.isDestroyed(),
        hit
    )
    object.repel = (centerX, centerY, radius) => {
        improvedShell.reflectOffCircle(centerX, centerY, radius)
    }

    addObject(levelId, object)
}

/**
 * Where the hero looks, faster than it slides - and never slower than skillShellMinimumSpeed times its slide's normal
 * speed, even almost stopped or on a mirror slide. Thrown further by the ground the hero covered since it pressed the
 * key, which an async hero did.
 */
const throwShell = (
    escaper: Escaper,
    monsterType: MonsterType,
    x: number,
    y: number,
    facing: number,
    slideSpeed: number,
    slideSpeedBase: number,
    elapsed: number
) => {
    const heroSpeed = RAbsBJ(slideSpeed)
    const shellSpeed =
        RMaxBJ(heroSpeed * getRaceSkillShellSpeed(), RAbsBJ(slideSpeedBase) * getRaceSkillShellMinimumSpeed()) ||
        Constants.HERO_SLIDE_SPEED * getRaceSkillShellSpeed()
    const distance = getSafeDistance(monsterType, escaper) + RMaxBJ(slideSpeed, 0) * elapsed
    // its unit back by its hitbox offset, as a banana's
    const shell = new CasterShot(
        monsterType,
        x + distance * CosBJ(facing) - monsterType.getHitboxOffsetX(),
        y + distance * SinBJ(facing) - monsterType.getHitboxOffsetY(),
        facing,
        shellSpeed,
        shellSpeed * getRaceSkillShellLifeTime()
    )
    const shellUnit = shell.unite
    // off the obstacles as a ball off a wall, as fast
    shell.bouncesOnObstacles = true

    // its thrower is safe from it a moment, on a timer every machine starts on the same turn
    setThrowerImmunity(shellUnit, escaper.getId())
    let immunityTimer: Timer | undefined = createTimer(SHELL_THROWER_IMMUNITY, false, () => {
        immunityTimer = undefined
        setThrowerImmunity(shellUnit, undefined)
    })

    shell.onDestroy = () => {
        clearOnKillHandler(shellUnit)
        // its handle id will be given to another unit
        immunityTimer?.destroy()
        immunityTimer = undefined
        setThrowerImmunity(shellUnit, undefined)
    }

    let bodyTimer: Timer | undefined

    const destroy = () => {
        bodyTimer?.destroy()
        bodyTimer = undefined
        shell.destroy()
    }

    let isDead = false

    // as a banana: dies where it killed, and goes a while later. The same when it meets another shell or a banana,
    // whether it pierces or not
    const hit = () => {
        if (isDead || shell.isDestroyed()) {
            return
        }

        isDead = true
        clearOnKillHandler(shellUnit)
        shell.die()
        bodyTimer = createTimer(BODY_DURATION, false, destroy)
    }

    if (!getRaceSkillShellCanPierce()) {
        setOnKillHandler(shellUnit, hit)
    }

    setSkillThrower(shellUnit, escaper.getId())

    const shellRadius = RMaxBJ(monsterType.getImmolationRadius(), MIN_MEETING_RADIUS)

    // a monster of a type with an improved shell, touched: the shell goes, and an improved shell takes its place if
    // there is a hero ahead of the thrower to home in on
    shell.onStep = () => {
        if (isDead) {
            return
        }

        const x = shell.x + monsterType.getHitboxOffsetX()
        const y = shell.y + monsterType.getHitboxOffsetY()

        shellMeeting.shellUnit = shellUnit
        shellMeeting.x = x
        shellMeeting.y = y
        shellMeeting.radius = shellRadius
        shellMeeting.triggerType = undefined
        forEachMonsterAround(x, y, x, y, shellRadius, findImprovedShellTrigger)
        // set by findImprovedShellTrigger, which TypeScript cannot see
        const triggerType = shellMeeting.triggerType as MonsterType | undefined
        shellMeeting.shellUnit = undefined
        shellMeeting.triggerType = undefined

        if (!triggerType) {
            return
        }

        const improvedType = triggerType.getImprovedShellMonsterType()
        const target = improvedType ? getHeroJustAhead(escaper) : undefined
        const angle = Atan2(shell.diffY, shell.diffX) * bj_RADTODEG

        destroy()

        if (improvedType && target) {
            launchImprovedShell(escaper, triggerType, improvedType, target, shell.x, shell.y, angle)
        }
    }

    const object = makeSkillObject(
        monsterType,
        shellUnit,
        destroy,
        () => !isDead && !shell.isDestroyed(),
        hit,
        !getRaceSkillShellCanPierce()
    )
    object.repel = (centerX, centerY, radius) => {
        shell.reflectOffCircle(centerX, centerY, radius)
    }

    addObject(getUdgLevels().getCurrentLevel(escaper).getId(), object)
}

/** On every machine on the same turn, from synced values: the skill is thrown, its cooldown started by the cast */
const useSkill = (
    escaper: Escaper,
    skill: ThrownRaceSkill,
    x: number,
    y: number,
    facing: number,
    slideSpeed: number,
    slideSpeedBase: number,
    elapsed: number
) => {
    const monsterType = getMonsterOf(skill)

    if (!monsterType) {
        return
    }

    if (skill === 'banana') {
        throwBanana(escaper, monsterType, x, y, facing, slideSpeed)
    } else {
        throwShell(escaper, monsterType, x, y, facing, slideSpeed, slideSpeedBase, elapsed)
    }
}

/**
 * A hero casting the ability of a skill, on every machine on the same turn. Its cooldown starts at once, so that it
 * cannot be cast again while the packet of a hero sliding async comes back.
 */
const onSkillCast = () => {
    const abilityId = GetSpellAbilityId()
    const ability = ABILITIES.find(ability => getAbilityId(ability) === abilityId)

    if (!ability) {
        return
    }

    const hero = Natives.UGetTriggerUnit()
    const escaper = getUdgEscapers().get(GetUnitUserData(hero))

    if (!escaper || escaper.getHero() !== hero) {
        return
    }

    // the passive shield is not cast: one based on an ability that can be cast is only its cooldown set back
    if (ability === 'passiveShield') {
        refreshAbility(escaper, ability)
        return
    }

    const skill = ability

    if (!canUseSkill(escaper, skill)) {
        // the cooldown the engine may have started is the one counted here again
        refreshAbility(escaper, skill)
        return
    }

    startCooldown(escaper, skill)

    if (skill === 'reflect') {
        raiseShield(escaper, 'reflect')
        return
    }

    if (!escaper.isHeroAsEffect()) {
        useSkill(
            escaper,
            skill,
            escaper.getHeroX(),
            escaper.getHeroY(),
            escaper.getHeroFacing(),
            escaper.getSlideSpeed(),
            escaper.getSlideSpeedBase(),
            0
        )
        return
    }

    getState(escaper.getId()).isPending[skill] = true

    // only its own machine knows where the effect is and how fast it slides
    if (GetLocalPlayer() === escaper.getPlayer()) {
        BlzSendSyncData(
            SKILL_PREFIX,
            string.format(
                `%d${FIELD_SEPARATOR}%d${FIELD_SEPARATOR}%.2f${FIELD_SEPARATOR}%.2f${FIELD_SEPARATOR}%.2f` +
                    `${FIELD_SEPARATOR}%.2f${FIELD_SEPARATOR}%.2f${FIELD_SEPARATOR}%.3f`,
                escaper.getId(),
                SKILL_IDS[skill],
                escaper.getHeroX(),
                escaper.getHeroY(),
                escaper.getHeroFacing(),
                escaper.getSlideSpeed(),
                escaper.getSlideSpeedBase(),
                getGameClockTime()
            )
        )
    }
}

const onSkillPacket = (data: string) => {
    const fields: number[] = []

    for (const [field] of string.gmatch(data, `[^${FIELD_SEPARATOR}]+`)) {
        fields[fields.length] = tonumber(field) ?? 0
    }

    if (fields.length < 8) {
        return
    }

    const escaper = getUdgEscapers().get(fields[0])
    const skill = SKILLS[fields[1]]
    const state = escaper && states[escaper.getId()]

    // a race prepared meanwhile forgot the cast
    if (!skill || skill === 'reflect' || !escaper || !state?.isPending[skill]) {
        return
    }

    state.isPending[skill] = false

    // asked again, readiness aside, spent by the cast: the hero may have stopped sliding or died meanwhile. The skill
    // is not lost then, its cooldown ends
    if (!canThrowSkill(escaper, skill)) {
        setReady(escaper.getId(), skill)
        return
    }

    useSkill(
        escaper,
        skill,
        fields[2],
        fields[3],
        fields[4],
        fields[5],
        fields[6],
        RMaxBJ(getGameClockTime() - fields[7], 0)
    )
}

/**
 * The abilities follow the race mode, the monsters of the skills and the heroes, and show the cooldowns counted here.
 * The race mode no longer played, every skill waits for the next race start.
 */
const refreshAbilities = () => {
    const isActive = isRaceModeActive()

    !isActive && resetRaceSkills()

    for (let i = 0; i < Constants.NB_ESCAPERS; i++) {
        const escaper = getUdgEscapers().get(i)

        if (escaper) {
            for (const ability of ABILITIES) {
                refreshAbility(escaper, ability)
            }
        }
    }
}

export const initRaceSkills = () => {
    setRacePassiveShield({ isReady: isPassiveShieldReady, raise: raisePassiveShield })

    createEvent({
        events: [t => TriggerRegisterAnyUnitEventBJ(t, EVENT_PLAYER_UNIT_SPELL_CHANNEL)],
        actions: [onSkillCast],
    })

    createEvent({
        events: [
            t => {
                for (let i = 0; i < Constants.NB_PLAYERS_MAX; i++) {
                    BlzTriggerRegisterPlayerSyncEvent(t, Natives.UPlayer(i), SKILL_PREFIX, false)
                }
            },
        ],
        actions: [() => onSkillPacket(Natives.UBlzGetTriggerSyncData())],
    })

    createTimer(ABILITIES_REFRESH_PERIOD, true, refreshAbilities)
    createTimer(MEETING_PERIOD, true, () => {
        checkShields()
        refreshReadyProtections()
        checkSkillObjectsMeeting()
        checkSkillObjectsKillingMonsters()
    })
}
