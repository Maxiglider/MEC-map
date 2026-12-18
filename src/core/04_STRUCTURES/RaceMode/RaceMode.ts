import { getUdgLevels, getUdgMonsterTypes, getUdgTerrainTypes } from '../../../../globals'
import { ReplaceBackslahsesInLinks } from '../../01_libraries/Basic_functions'
import type { MonsterType } from '../Monster/MonsterType'
import type { TerrainTypeDeath } from '../TerrainType/TerrainTypeDeath'

/**
 * The race mode: at each level start and each team revival, the slide leaving the start is death for a few seconds (levelStartTimer),
 * counted down at the start, so that every hero sets off at once (see LevelRaceStart). Saved by -smic.
 */
export const raceMode: {
    enabled: boolean
    deathTerrain?: TerrainTypeDeath
    startSound?: string
    autoreviveDelay?: number
    levelStartTimer?: number
    skillBananaMonster?: MonsterType
    skillShellMonster?: MonsterType
    skillBananaLifeTime?: number
    skillShellSpeed?: number
    skillShellMinimumSpeed?: number
    skillShellLifeTime?: number
    skillShellCanPierce?: boolean
    skillReflectShieldDuration?: number
    skillPassiveShieldDuration?: number
    skillBananaCooldown?: number
    skillShellCooldown?: number
    skillDefenseCooldownFromActive?: number
    skillDefenseCooldownFromPassive?: number
    heroesAreObstacles?: boolean
} = {
    enabled: false,
    /** undefined: the first death terrain registered, and -smic saves nothing for it */
    deathTerrain: undefined,
    /** The sound at "Go!". undefined: the engine's own (RACE_DEFAULT_START_SOUND), and -smic saves nothing for it */
    startSound: undefined,
    /**
     * In coop, how long after its death a hero revives by itself, as if another one had saved it. undefined: the
     * engine's own (RACE_DEFAULT_AUTOREVIVE_DELAY), and -smic saves nothing for it
     */
    autoreviveDelay: undefined,
    /**
     * In seconds, how long the countdown of a race start lasts, as many rings of slide as seconds, 0 for none: the
     * race starts at once. undefined: the engine's own (RACE_DEFAULT_LEVEL_START_TIMER), and -smic saves nothing for it
     */
    levelStartTimer: undefined,
    /**
     * The skills, Mario Kart style (see RaceSkills): every setting undefined is the engine's own, which -smic saves
     * nothing for. A skill whose monster is undefined cannot be used.
     */
    skillBananaMonster: undefined,
    skillShellMonster: undefined,
    /** In seconds, how long a banana stays when it kills nobody */
    skillBananaLifeTime: undefined,
    /** The speed of a shell, as a ratio of the speed its hero slides at */
    skillShellSpeed: undefined,
    /**
     * The slowest a shell flies, as a ratio of the normal speed of the slide its hero is on, however slow the
     * hero slides. undefined: RACE_DEFAULT_SKILL_SHELL_MINIMUM_SPEED
     */
    skillShellMinimumSpeed: undefined,
    /** In seconds */
    skillShellLifeTime: undefined,
    /** Whether a shell carries on after killing a hero */
    skillShellCanPierce: undefined,
    /** In seconds, how long the shield of the reflect skill lasts */
    skillReflectShieldDuration: undefined,
    /** In seconds, how long the shield of the passive skill lasts */
    skillPassiveShieldDuration: undefined,
    /**
     * In seconds, the cooldown of each skill. The skillCooldown of a save made when one cooldown was shared by the
     * skills is ignored
     */
    skillBananaCooldown: undefined,
    skillShellCooldown: undefined,
    /**
     * In seconds, the defense cooldown, which the reflect shield and the passive shield share: its length depends on the
     * shield that started it, the reflect one cast (FromActive) or the passive one raised by a touch (FromPassive)
     */
    skillDefenseCooldownFromActive: undefined,
    skillDefenseCooldownFromPassive: undefined,
    /**
     * Whether the heroes block each other as the obstacle monsters block them: sliding or walking, a hero is put back
     * at the edge of every other one. undefined: RACE_DEFAULT_HEROES_ARE_OBSTACLES
     */
    heroesAreObstacles: undefined,
}

export const RACE_DEFAULT_SKILL_BANANA_LIFE_TIME = 60
export const RACE_DEFAULT_SKILL_SHELL_SPEED = 1.5
export const RACE_MIN_SKILL_SHELL_SPEED = 1.1
/** As a ratio of the normal speed of the slide: a shell never slower than that slide */
export const RACE_DEFAULT_SKILL_SHELL_MINIMUM_SPEED = 1
export const RACE_DEFAULT_SKILL_SHELL_LIFE_TIME = 3
export const RACE_DEFAULT_SKILL_SHELL_CAN_PIERCE = false
export const RACE_DEFAULT_SKILL_REFLECT_SHIELD_DURATION = 3
export const RACE_DEFAULT_SKILL_PASSIVE_SHIELD_DURATION = 2
export const RACE_DEFAULT_SKILL_COOLDOWN = 20
export const RACE_DEFAULT_HEROES_ARE_OBSTACLES = false

/** A monster type still registered: one removed since it was set is undefined */
const registeredMonsterType = (monsterType: MonsterType | undefined) =>
    monsterType && getUdgMonsterTypes().getByLabel(monsterType.label) === monsterType ? monsterType : undefined

export const getRaceSkillBananaMonster = () => registeredMonsterType(raceMode.skillBananaMonster)
export const getRaceSkillShellMonster = () => registeredMonsterType(raceMode.skillShellMonster)
export const getRaceSkillBananaLifeTime = () => raceMode.skillBananaLifeTime ?? RACE_DEFAULT_SKILL_BANANA_LIFE_TIME
export const getRaceSkillShellSpeed = () => raceMode.skillShellSpeed ?? RACE_DEFAULT_SKILL_SHELL_SPEED
/** As a ratio of the normal speed of the slide */
export const getRaceSkillShellMinimumSpeed = () =>
    raceMode.skillShellMinimumSpeed ?? RACE_DEFAULT_SKILL_SHELL_MINIMUM_SPEED
export const getRaceSkillShellLifeTime = () => raceMode.skillShellLifeTime ?? RACE_DEFAULT_SKILL_SHELL_LIFE_TIME
export const getRaceSkillShellCanPierce = () => raceMode.skillShellCanPierce ?? RACE_DEFAULT_SKILL_SHELL_CAN_PIERCE
export const getRaceSkillReflectShieldDuration = () =>
    raceMode.skillReflectShieldDuration ?? RACE_DEFAULT_SKILL_REFLECT_SHIELD_DURATION
export const getRaceSkillPassiveShieldDuration = () =>
    raceMode.skillPassiveShieldDuration ?? RACE_DEFAULT_SKILL_PASSIVE_SHIELD_DURATION
/** The defense cooldown is shared by both shields, its length set apart for each: the one that starts it chooses */
export type RaceSkillWithCooldown = 'banana' | 'shell' | 'defenseFromActive' | 'defenseFromPassive'

const COOLDOWN_SETTINGS = {
    banana: 'skillBananaCooldown',
    shell: 'skillShellCooldown',
    defenseFromActive: 'skillDefenseCooldownFromActive',
    defenseFromPassive: 'skillDefenseCooldownFromPassive',
} as const

export const getRaceSkillCooldown = (skill: RaceSkillWithCooldown) =>
    raceMode[COOLDOWN_SETTINGS[skill]] ?? RACE_DEFAULT_SKILL_COOLDOWN

/**
 * false when the label is no monster type, or one made with a destructable: those are thrown units, which a
 * destructable laid on them would not follow. undefined: none, the skill cannot be used
 */
export const setRaceSkillMonster = (skill: 'banana' | 'shell', label: string | undefined): boolean => {
    const monsterType = label === undefined ? undefined : (getUdgMonsterTypes().getByLabel(label) ?? undefined)

    if (label !== undefined && (!monsterType || monsterType.isDestructable())) {
        return false
    }

    if (skill === 'banana') {
        raceMode.skillBananaMonster = monsterType
    } else {
        raceMode.skillShellMonster = monsterType
    }

    return true
}

/** false under RACE_MIN_SKILL_SHELL_SPEED */
export const setRaceSkillShellSpeed = (ratio: number | undefined): boolean => {
    if (ratio !== undefined && ratio < RACE_MIN_SKILL_SHELL_SPEED) {
        return false
    }

    raceMode.skillShellSpeed = ratio
    return true
}

/** As a ratio of the normal speed of the slide; false when not above 0 */
export const setRaceSkillShellMinimumSpeed = (ratio: number | undefined): boolean => {
    if (ratio !== undefined && ratio <= 0) {
        return false
    }

    raceMode.skillShellMinimumSpeed = ratio
    return true
}

/** false when not above 0 */
export const setRaceSkillBananaLifeTime = (lifeTime: number | undefined): boolean => {
    if (lifeTime !== undefined && lifeTime <= 0) {
        return false
    }

    raceMode.skillBananaLifeTime = lifeTime
    return true
}

/** false when not above 0 */
export const setRaceSkillShellLifeTime = (lifeTime: number | undefined): boolean => {
    if (lifeTime !== undefined && lifeTime <= 0) {
        return false
    }

    raceMode.skillShellLifeTime = lifeTime
    return true
}

export const setRaceSkillShellCanPierce = (canPierce: boolean | undefined) => {
    raceMode.skillShellCanPierce = canPierce
}

/** false when not above 0. Applies from the next shield */
export const setRaceSkillReflectShieldDuration = (duration: number | undefined): boolean => {
    if (duration !== undefined && duration <= 0) {
        return false
    }

    raceMode.skillReflectShieldDuration = duration
    return true
}

/** false when not above 0. Applies from the next shield */
export const setRaceSkillPassiveShieldDuration = (duration: number | undefined): boolean => {
    if (duration !== undefined && duration <= 0) {
        return false
    }

    raceMode.skillPassiveShieldDuration = duration
    return true
}

/** false when negative. Applies from the next cooldown */
export const setRaceSkillCooldown = (skill: RaceSkillWithCooldown, cooldown: number | undefined): boolean => {
    if (cooldown !== undefined && cooldown < 0) {
        return false
    }

    raceMode[COOLDOWN_SETTINGS[skill]] = cooldown
    return true
}

export const RACE_DEFAULT_AUTOREVIVE_DELAY = 1

/** Played in the all level progression only, never allied nor solo */
export const isRaceModeActive = () => raceMode.enabled && getUdgLevels().getLevelProgression() === 'all'

/** While the race mode is played, the heroes blocking each other (see SlideObstacles) */
export const isRaceHeroesAreObstaclesActive = () =>
    isRaceModeActive() && (raceMode.heroesAreObstacles ?? RACE_DEFAULT_HEROES_ARE_OBSTACLES)

export const setRaceHeroesAreObstacles = (areObstacles: boolean | undefined) => {
    raceMode.heroesAreObstacles = areObstacles
}

/** The race mode, coop or solo alike: no revive by another hero, every dead hero revives by itself */
export const isRaceAutoreviveActive = () => isRaceModeActive()

export const getRaceModeAutoreviveDelay = () => raceMode.autoreviveDelay ?? RACE_DEFAULT_AUTOREVIVE_DELAY

/** undefined: back to the engine's own. false when the delay is negative */
export const setRaceModeAutoreviveDelay = (delay: number | undefined): boolean => {
    if (delay !== undefined && delay < 0) {
        return false
    }

    raceMode.autoreviveDelay = delay
    return true
}

export const RACE_DEFAULT_LEVEL_START_TIMER = 5
export const RACE_MAX_LEVEL_START_TIMER = 15

export const getRaceModeLevelStartTimer = () => raceMode.levelStartTimer ?? RACE_DEFAULT_LEVEL_START_TIMER

/**
 * undefined: back to the engine's own. false when not a whole number of seconds from 0 to RACE_MAX_LEVEL_START_TIMER.
 * Applies from the next level start or team revival
 */
export const setRaceModeLevelStartTimer = (seconds: number | undefined): boolean => {
    if (
        seconds !== undefined &&
        (seconds < 0 || seconds > RACE_MAX_LEVEL_START_TIMER || seconds !== math.floor(seconds))
    ) {
        return false
    }

    raceMode.levelStartTimer = seconds
    return true
}

export const RACE_DEFAULT_START_SOUND = 'Sound\\Interface\\GameFound.wav'

export const getRaceModeStartSound = () => raceMode.startSound ?? RACE_DEFAULT_START_SOUND

/** undefined: back to the engine's own */
export const setRaceModeStartSound = (soundFile: string | undefined) => {
    raceMode.startSound = soundFile === undefined ? undefined : ReplaceBackslahsesInLinks(soundFile)
}

/**
 * A death terrain, burn included: a race tile is marked in BurningTiles, so the fire never reads it as one of its
 * sources and it does not spread. Checked by kind rather than through isDeathTerrain, so as not to import TerrainType.
 */
const isRaceDeathTerrain = (terrainType: unknown): terrainType is TerrainTypeDeath => {
    const kind = terrainType ? (terrainType as TerrainTypeDeath).getKind() : undefined
    return kind === 'death' || kind === 'burn'
}

/**
 * The death terrain the countdown paints: the one set, while it is still registered, else the first death terrain
 * registered - the lowest id, the same on every machine. undefined when there is none.
 */
export const getRaceModeDeathTerrain = (): TerrainTypeDeath | undefined => {
    const terrainTypes = getUdgTerrainTypes()
    const set = raceMode.deathTerrain

    if (set && terrainTypes.getByTerrainTypeId(set.getTerrainTypeId()) === set) {
        return set
    }

    let first: TerrainTypeDeath | undefined
    let firstId = -1

    for (const [id, terrainType] of pairs(terrainTypes.getAll())) {
        if (isRaceDeathTerrain(terrainType) && (firstId === -1 || id < firstId)) {
            first = terrainType
            firstId = id
        }
    }

    return first
}

/** Off, the countdowns going on stop at once, their slide given back */
export const setRaceModeEnabled = (enabled: boolean) => {
    raceMode.enabled = enabled

    if (!enabled) {
        for (let levelId = 0; levelId <= getUdgLevels().getLastLevelId(); levelId++) {
            getUdgLevels().get(levelId)?.raceStart.stop()
        }
    }
}

/** false when the label is no death or burn terrain. undefined: back to the first death terrain registered */
export const setRaceModeDeathTerrain = (label: string | undefined): boolean => {
    if (label === undefined) {
        raceMode.deathTerrain = undefined
        return true
    }

    const terrainType = getUdgTerrainTypes().getByLabel(label)

    if (!isRaceDeathTerrain(terrainType)) {
        return false
    }

    raceMode.deathTerrain = terrainType
    return true
}

type RaceModeJson = {
    enabled?: boolean
    deathTerrain?: string
    startSound?: string
    autoreviveDelay?: number
    levelStartTimer?: number
    skillBananaMonster?: string
    skillShellMonster?: string
    skillBananaLifeTime?: number
    skillShellSpeed?: number
    skillShellMinimumSpeed?: number
    skillShellLifeTime?: number
    skillShellCanPierce?: boolean
    skillReflectShieldDuration?: number
    skillPassiveShieldDuration?: number
    skillBananaCooldown?: number
    skillShellCooldown?: number
    skillDefenseCooldownFromActive?: number
    skillDefenseCooldownFromPassive?: number
    heroesAreObstacles?: boolean
}

export const raceModeToJson = () => {
    // a setting not set is not saved: a map keeps following the engine's own choice
    const json: RaceModeJson = {
        enabled: raceMode.enabled,
        deathTerrain: raceMode.deathTerrain?.label,
        startSound: raceMode.startSound,
        autoreviveDelay: raceMode.autoreviveDelay,
        levelStartTimer: raceMode.levelStartTimer,
        skillBananaMonster: raceMode.skillBananaMonster?.label,
        skillShellMonster: raceMode.skillShellMonster?.label,
        skillBananaLifeTime: raceMode.skillBananaLifeTime,
        skillShellSpeed: raceMode.skillShellSpeed,
        skillShellMinimumSpeed: raceMode.skillShellMinimumSpeed,
        skillShellLifeTime: raceMode.skillShellLifeTime,
        skillShellCanPierce: raceMode.skillShellCanPierce,
        skillReflectShieldDuration: raceMode.skillReflectShieldDuration,
        skillPassiveShieldDuration: raceMode.skillPassiveShieldDuration,
        skillBananaCooldown: raceMode.skillBananaCooldown,
        skillShellCooldown: raceMode.skillShellCooldown,
        skillDefenseCooldownFromActive: raceMode.skillDefenseCooldownFromActive,
        skillDefenseCooldownFromPassive: raceMode.skillDefenseCooldownFromPassive,
        heroesAreObstacles: raceMode.heroesAreObstacles,
    }

    return json
}

/**
 * From a -smic. A save made before the race mode keeps the settings, its death terrain and its monsters found again
 * by label among the types just loaded: so call it after the terrain types and the monster types.
 */
export const raceModeFromJson = (json: RaceModeJson | undefined) => {
    if (json) {
        raceMode.enabled = !!json.enabled
        setRaceModeDeathTerrain(json.deathTerrain)
        setRaceModeStartSound(json.startSound)
        setRaceModeAutoreviveDelay(json.autoreviveDelay)
        setRaceModeLevelStartTimer(json.levelStartTimer) || setRaceModeLevelStartTimer(undefined)
        setRaceSkillMonster('banana', json.skillBananaMonster) || setRaceSkillMonster('banana', undefined)
        setRaceSkillMonster('shell', json.skillShellMonster) || setRaceSkillMonster('shell', undefined)
        setRaceSkillBananaLifeTime(json.skillBananaLifeTime)
        setRaceSkillShellSpeed(json.skillShellSpeed)
        setRaceSkillShellMinimumSpeed(json.skillShellMinimumSpeed)
        setRaceSkillShellLifeTime(json.skillShellLifeTime)
        setRaceSkillShellCanPierce(json.skillShellCanPierce)
        setRaceSkillReflectShieldDuration(json.skillReflectShieldDuration)
        setRaceSkillPassiveShieldDuration(json.skillPassiveShieldDuration)
        setRaceSkillCooldown('banana', json.skillBananaCooldown)
        setRaceSkillCooldown('shell', json.skillShellCooldown)
        setRaceSkillCooldown('defenseFromActive', json.skillDefenseCooldownFromActive)
        setRaceSkillCooldown('defenseFromPassive', json.skillDefenseCooldownFromPassive)
        setRaceHeroesAreObstacles(json.heroesAreObstacles)
        return
    }

    if (raceMode.deathTerrain && !setRaceModeDeathTerrain(raceMode.deathTerrain.label)) {
        raceMode.deathTerrain = undefined
    }

    const banana = raceMode.skillBananaMonster
    const shell = raceMode.skillShellMonster

    banana && !setRaceSkillMonster('banana', banana.label) && setRaceSkillMonster('banana', undefined)
    shell && !setRaceSkillMonster('shell', shell.label) && setRaceSkillMonster('shell', undefined)
}
