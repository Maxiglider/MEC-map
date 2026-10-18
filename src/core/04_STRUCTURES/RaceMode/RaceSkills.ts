import { Constants } from 'core/01_libraries/Constants'
import { getGameClockTime } from 'Utils/GameClock'
import { createEvent, createTimer } from 'Utils/mapUtils'
import { Timer } from 'w3ts'
import {
    getUdgEscapers,
    getUdgLevels,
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
import { NewImmobileMonster } from '../Monster/Monster_functions'
import type { MonsterType } from '../Monster/MonsterType'
import { isMonsterWidgetStanding } from '../Monster/MonsterWidget'
import { HomingShot } from './HomingShot'
import {
    getRaceSkillBananaLifeTime,
    getRaceSkillBananaMonster,
    getRaceSkillCooldown,
    getRaceSkillReadyAuraModel,
    getRaceSkillReadySound,
    getRaceSkillShellCanPierce,
    getRaceSkillShellLifeTime,
    getRaceSkillShellMinimumSpeed,
    getRaceSkillShellMonster,
    getRaceSkillShellSpeed,
    isRaceModeActive,
} from './RaceMode'
import { clearOnKillHandler, setOnKillHandler, setSkillThrower, setThrowerImmunity } from './RaceSkillKills'
import { playRaceSound } from './RaceSounds'

/**
 * The skills of the race mode, Mario Kart style: a banana laid behind the hero, a shell thrown in front of it. Each its
 * own cooldown, started at the "Go!" of each race start and again at each use of that skill. One of them ready, an aura
 * shows at the feet of the hero, to its player alone. Only while the hero slides, alive.
 *
 * A key press reaches every machine on the same turn. A hero every machine sees at the same place throws there and
 * then. A hero sliding as an effect is only where its own machine sees it: that machine tells every machine where it
 * is, how it looks and how fast it slides, and the skill is thrown when that packet comes back, on the same turn
 * everywhere - with the ground the hero covered meanwhile, read on a game clock every machine agrees on.
 *
 * Two of them meeting, a shell hitting a banana or another shell, both die there.
 *
 * A shell hitting a monster of a type with an improved shell (-setMonsterImprovedShellTrigger) turns into it: a monster
 * homing in on the hero just ahead of its thrower in the level. The thrower first, the shell only goes.
 *
 * Almost no immunity: a hero can die of its own banana, and of its own shell once SHELL_THROWER_IMMUNITY is over. Both die where they have killed, unless a shell pierces, and their body goes BODY_DURATION later.
 */

type RaceSkill = 'banana' | 'shell'

const SKILL_IDS: { [skill: string]: number } = { banana: 0, shell: 1 }
const SKILLS: RaceSkill[] = ['banana', 'shell']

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
const AURA_PERIOD = 0.02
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
    /**
     * While one skill that can be used is ready. On every machine, with an empty model but for its player: the
     * handle is game state
     */
    aura?: effect
}

const states: SkillState[] = []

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
}

const objectsByLevelId: { [levelId: number]: SkillObject[] | undefined } = {}

const getState = (escaperId: number) => {
    let state = states[escaperId]

    if (!state) {
        state = { isReady: {}, cooldownTimers: {} }
        states[escaperId] = state
    }

    return state
}

const destroyAura = (state: SkillState) => {
    if (state.aura) {
        DestroyEffect(state.aura)
        state.aura = undefined
    }
}

const resetState = (state: SkillState) => {
    for (const skill of SKILLS) {
        state.cooldownTimers[skill]?.destroy()
        state.cooldownTimers[skill] = undefined
        state.isReady[skill] = false
    }
    destroyAura(state)
}

/** Not ready, every cooldown stopped: a race being prepared, or the race mode off */
export const resetRaceSkills = () => {
    for (let i = 0; i < Constants.NB_ESCAPERS; i++) {
        states[i] && resetState(states[i])
    }
}

const getMonsterOf = (skill: RaceSkill) =>
    skill === 'banana' ? getRaceSkillBananaMonster() : getRaceSkillShellMonster()

/** The aura shows while one of the skills that can be used, its monster set, is ready */
const updateAura = (escaper: Escaper, state: SkillState) => {
    const hasReadySkill = SKILLS.some(skill => state.isReady[skill] && !!getMonsterOf(skill))

    if (!hasReadySkill) {
        destroyAura(state)
    } else if (!state.aura) {
        const isLocal = GetLocalPlayer() === escaper.getPlayer()
        state.aura = AddSpecialEffect(
            isLocal ? getRaceSkillReadyAuraModel() : '',
            escaper.getHeroX(),
            escaper.getHeroY()
        )
    }
}

const setReady = (escaperId: number, skill: RaceSkill) => {
    const escaper = getUdgEscapers().get(escaperId)
    const state = getState(escaperId)

    state.cooldownTimers[skill]?.destroy()
    state.cooldownTimers[skill] = undefined

    if (!escaper) {
        return
    }

    state.isReady[skill] = true

    // a skill without its monster gets ready unseen and unheard: it cannot be used
    if (!getMonsterOf(skill)) {
        return
    }

    updateAura(escaper, state)

    const readySound = getRaceSkillReadySound()

    if (readySound !== '' && escaper.isAlive() && escaper.isSliding()) {
        playRaceSound(readySound, escaper.getPlayer())
    }
}

const startCooldown = (escaper: Escaper, skill: RaceSkill) => {
    const escaperId = escaper.getId()
    const state = getState(escaperId)

    state.cooldownTimers[skill]?.destroy()
    state.isReady[skill] = false
    updateAura(escaper, state)
    state.cooldownTimers[skill] = createTimer(getRaceSkillCooldown(skill), false, () => setReady(escaperId, skill))
}

/** The race starts: every hero waits for each of its skills */
export const startRaceSkillCooldowns = () => {
    for (let i = 0; i < Constants.NB_ESCAPERS; i++) {
        const escaper = getUdgEscapers().get(i)

        if (escaper) {
            resetState(getState(i))

            for (const skill of SKILLS) {
                startCooldown(escaper, skill)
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
    hit: () => void
): SkillObject => ({
    destroy,
    unit,
    radius: RMaxBJ(monsterType.getImmolationRadius(), MIN_MEETING_RADIUS),
    offsetX: monsterType.getHitboxOffsetX(),
    offsetY: monsterType.getHitboxOffsetY(),
    isActive,
    hit,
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

/** Read from synced state only: asked on every machine on the same turn, they all answer alike */
const canUseSkill = (escaper: Escaper | null, skill: RaceSkill): escaper is Escaper =>
    !!escaper &&
    isRaceModeActive() &&
    !!states[escaper.getId()]?.isReady[skill] &&
    !!escaper.getHero() &&
    !!escaper.isAlive() &&
    escaper.isSliding() &&
    !!getMonsterOf(skill)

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
    const bananaX = x + distance * CosBJ(angle) - monsterType.getHitboxOffsetX()
    const bananaY = y + distance * SinBJ(angle) - monsterType.getHitboxOffsetY()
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

    addObject(
        getUdgLevels().getCurrentLevel(escaper).getId(),
        makeSkillObject(monsterType, banana, destroy, () => !isDead && !isDestroyed, hit)
    )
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

    addObject(
        levelId,
        makeSkillObject(improvedType, improvedShellUnit, destroy, () => !isDead && !improvedShell.isDestroyed(), hit)
    )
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

    addObject(
        getUdgLevels().getCurrentLevel(escaper).getId(),
        makeSkillObject(monsterType, shellUnit, destroy, () => !isDead && !shell.isDestroyed(), hit)
    )
}

/** On every machine on the same turn, from synced values: the skill is used and its cooldown starts again */
const useSkill = (
    escaper: Escaper,
    skill: RaceSkill,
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

    startCooldown(escaper, skill)

    if (skill === 'banana') {
        throwBanana(escaper, monsterType, x, y, facing, slideSpeed)
    } else {
        throwShell(escaper, monsterType, x, y, facing, slideSpeed, slideSpeedBase, elapsed)
    }
}

const onSkillKey = (p: player, skill: RaceSkill) => {
    const escaper = getUdgEscapers().get(GetPlayerId(p))

    if (!canUseSkill(escaper, skill)) {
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

    // only its own machine knows where the effect is and how fast it slides
    if (GetLocalPlayer() === p) {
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

    // asked again: the hero may have stopped sliding or died meanwhile, or a packet of a key pressed twice used it
    if (!skill || !canUseSkill(escaper, skill)) {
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

/** The aura follows the hero, the effect of a hero sliding async included, and hides while it is dead */
const moveAuras = () => {
    if (!isRaceModeActive()) {
        resetRaceSkills()
        return
    }

    for (let i = 0; i < Constants.NB_ESCAPERS; i++) {
        const aura = states[i]?.aura
        const escaper = aura && getUdgEscapers().get(i)

        if (!aura || !escaper) {
            continue
        }

        BlzSetSpecialEffectPosition(aura, escaper.getHeroX(), escaper.getHeroY(), escaper.getHeroZ())
        BlzSetSpecialEffectAlpha(aura, escaper.isAlive() ? 255 : 0)
    }
}

export const initRaceSkills = () => {
    for (const skill of SKILLS) {
        createEvent({
            events: [
                t => {
                    for (let i = 0; i < Constants.NB_PLAYERS_MAX; i++) {
                        BlzTriggerRegisterPlayerKeyEvent(
                            t,
                            Natives.UPlayer(i),
                            skill === 'banana' ? OSKEY_NUMPAD0 : OSKEY_NUMPAD1,
                            0,
                            true
                        )
                    }
                },
            ],
            actions: [() => onSkillKey(Natives.UGetTriggerPlayer(), skill)],
        })
    }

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

    createTimer(AURA_PERIOD, true, moveAuras)
    createTimer(MEETING_PERIOD, true, checkSkillObjectsMeeting)
}
