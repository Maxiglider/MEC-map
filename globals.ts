import { Constants } from './src/core/01_libraries/Constants'
import type { CasterTypeArray } from './src/core/04_STRUCTURES/Caster/CasterTypeArray'
import type { EscaperArray } from './src/core/04_STRUCTURES/Escaper/EscaperArray'
import type { HeroHitboxSize } from './src/core/04_STRUCTURES/Escaper/HeroHitbox'
import type { LevelArray } from './src/core/04_STRUCTURES/Level/LevelArray'
import type { Monster } from './src/core/04_STRUCTURES/Monster/Monster'
import type { MonsterType } from './src/core/04_STRUCTURES/Monster/MonsterType'
import type { MonsterTypeArray } from './src/core/04_STRUCTURES/Monster/MonsterTypeArray'
import { detachSlideSpeedAlterEffect } from './src/core/04_STRUCTURES/Monster/SlideSpeedAlterEffects'
import type { TerrainSaveArray } from './src/core/04_STRUCTURES/TerrainSave/TerrainSaveArray'
import type { TerrainTypeArray } from './src/core/04_STRUCTURES/TerrainType/TerrainTypeArray'
import type { VisibilityTypeArray } from './src/core/04_STRUCTURES/Visibility/VisibilityTypeArray'
import { Natives } from './src/core/wc3_natives_unsecured/Natives'

//GLOBALS

export const globals: {
    escapers?: EscaperArray
    levels?: LevelArray
    terrainTypes?: TerrainTypeArray
    visibilityTypes?: VisibilityTypeArray
    casterTypes?: CasterTypeArray
    monsterTypes?: MonsterTypeArray
    terrainSaves?: TerrainSaveArray
    coopModeActive?: boolean
    /** Whether the first player chooses coop or solo at the start (-coopModeChoice, saved by -smic); else solo */
    coopModeChoice: boolean
    /**
     * Whether the heroes appear by themselves at the start of the game (-autoSpawnHeroes, saved by -smic); else they
     * wait for MEC_core.spawnHeroes(), which a map's own intro calls when it ends
     */
    autoSpawnHeroes: boolean
    /**
     * Added to every mortar area as MEC judges the heroes (gameData.mortarAreaShift, saved by -smic): for a map made
     * for heroes of another collision than MEC's, its shells reach them as far as they used to
     */
    mortarAreaShift: number
    /**
     * How long the message "<player> has earned n lives for the team!" of a monster giving lives stays, in seconds
     * (-setLifeBonusMessageDuration, saved by -smic)
     */
    lifeBonusMessageDuration: number
    /**
     * How transparent (0 opaque - 100 invisible) the monster of a mobTouch terrain save event becomes while its event
     * is triggered, the cue that touching it again does nothing (-setTerrainSaveMobTransparency, saved by -smic)
     */
    terrainSaveMobTransparency: number
    autoreviveDelay?: number
    logStrings: string[]

    // Map rects data
    MAP_MIN_X: number
    MAP_MAX_X: number
    MAP_MIN_Y: number
    MAP_MAX_Y: number
    ENTIRE_MAP_RECT?: rect
    WORLD_BOUNDS_RECT?: rect

    CAN_TURN_IN_AIR: boolean
    /** Whether a hero sliding async speeds up by holding the right click and slows down holding the left one */
    slideSpeedControl: boolean
    /** The fastest a controlled slide goes, as a ratio of the base slide speed. At least 1 */
    slideSpeedControlMax: number
    /** The slowest a controlled slide goes, as a ratio of the base slide speed. Between 0 and 1 */
    slideSpeedControlMin: number
    /** How much a held right click adds to the slide speed each second, as a ratio of the base slide speed */
    slideSpeedControlAcceleration: number
    /** How much a held left click takes off the slide speed each second, as a ratio of the base slide speed */
    slideSpeedControlBraking: number
    /**
     * The animations of a hero's effect while it slides with the slide speed control (-setAnimation), by name as a
     * unit's would be. Each one undefined is the engine's own: walk to accelerate, spell channel to brake, stand to
     * slide
     */
    slideAnimations: { accelerate?: string; brake?: string; slide?: string }
    USE_VTOTO_SLIDE_LOGIC: boolean
    coopCircles: boolean
    heroToEscaperHandles: { [heroId: number]: number }
    canSlideOverPathingBlockers: boolean
    animOnRevive: string
    wanderMinTime: number
    wanderExtraTime: number
    forceReviveAtStart: boolean
    killAfkHeroes: boolean
    wanderEffectStr: string
    wanderEffectFacing: boolean
    scoreboardLabel: string
    heroBaseCollisionSize: number
    heroModelPath: string
    heroBaseScale?: number // hero base scale from unit type ID (Worleditor value)
    /** The base scale of every hero set by -setHeroBaseScale, over the editor's one; undefined: the editor's */
    customHeroBaseScale?: number
    /**
     * The hitbox every hero has instead of its collision circle (-setHeroBaseHitboxSize): a rectangle turned with
     * it, see HeroHitbox. undefined: the circle
     */
    heroBaseHitbox?: HeroHitboxSize
    debugLongDistanceMoves: boolean
} = {
    logStrings: [],

    // Map rects data
    MAP_MIN_X: 0,
    MAP_MAX_X: 0,
    MAP_MIN_Y: 0,
    MAP_MAX_Y: 0,
    ENTIRE_MAP_RECT: undefined,
    WORLD_BOUNDS_RECT: undefined,

    coopModeActive: true,
    coopModeChoice: true,
    autoSpawnHeroes: true,
    mortarAreaShift: 0,
    lifeBonusMessageDuration: 3,
    terrainSaveMobTransparency: 60,
    CAN_TURN_IN_AIR: false,
    slideSpeedControl: false,
    slideSpeedControlMax: 1.5,
    slideSpeedControlMin: 0.5,
    slideSpeedControlAcceleration: 0.2,
    slideSpeedControlBraking: 0.4,
    slideAnimations: {},
    USE_VTOTO_SLIDE_LOGIC: true,
    coopCircles: true,
    heroToEscaperHandles: {},
    canSlideOverPathingBlockers: true,
    animOnRevive: 'channel',
    wanderMinTime: 5,
    wanderExtraTime: 7,
    forceReviveAtStart: false,
    killAfkHeroes: true,
    wanderEffectStr: 'AbilitiesSpellsOtherTalkToMeTalkToMe.mdl',
    wanderEffectFacing: false,
    scoreboardLabel: 'Scoreboard',

    // For old maps retrocompatibility, the MEC_core.setGameData applied won't contain an heroBaseCollisionSize value,
    //    this will be detected and set heroBaseCollisionSize to 0 to keep the same behavior as before
    // Very new maps won't have a MEC_core.setGameData call, so heroBaseCollisionSize will be kept to the value bellow
    // For other maps, those smiced on the version of the add of heroBaseCollisionSize or later, the value set by MEC_core.setGameData will be used
    heroBaseCollisionSize: Constants.RECOMMANDED_HERO_BASE_COLLISION_SIZE,

    // The model the hero is drawn with while an effect stands in for its unit. A map saved before
    // this was saved with it keeps the model of the engine, which is the hero's own.
    heroModelPath: Constants.HERO_MODEL_PATH,
    heroBaseScale: undefined,
    customHeroBaseScale: undefined,
    heroBaseHitbox: undefined,
    debugLongDistanceMoves: false,
}

export const init_globals = () => {
    globals.ENTIRE_MAP_RECT = Natives.UGetEntireMapRect()
    globals.WORLD_BOUNDS_RECT = Natives.UGetWorldBounds()
}

//SETTERS - GETTERS

//Escapers
export const setUdgEscapers = (escaperArray: EscaperArray) => {
    //print('called setUdgEscapers')
    globals.escapers = escaperArray
}

export const getUdgEscapers = (): EscaperArray => {
    //print('called getUdgEscapers')
    return <EscaperArray>globals.escapers
}

//Levels
export const setUdgLevels = (la: LevelArray) => {
    //print('called setUdgLevels')
    globals.levels = la
}

export const getUdgLevels = (): LevelArray => {
    //print('called getUdgLevels')
    return <LevelArray>globals.levels
}

//Terrain types
export const setUdgTerrainTypes = (tta: TerrainTypeArray) => {
    //print('called setUdgTerrainTypes')
    globals.terrainTypes = tta
}

export const getUdgTerrainTypes = (): TerrainTypeArray => {
    //print('called getUdgTerrainTypes')
    return <TerrainTypeArray>globals.terrainTypes
}

//Visibility types
export const setUdgVisibilityTypes = (vta: VisibilityTypeArray) => {
    globals.visibilityTypes = vta
}

export const getUdgVisibilityTypes = (): VisibilityTypeArray => {
    return <VisibilityTypeArray>globals.visibilityTypes
}

//Caster types
export const setUdgCasterTypes = (cta: CasterTypeArray) => {
    //print('called setUdgCasterTypes')
    globals.casterTypes = cta
}

export const getUdgCasterTypes = (): CasterTypeArray => {
    //print('called getUdgCasterTypes')
    return <CasterTypeArray>globals.casterTypes
}

//Monster types
export const setUdgMonsterTypes = (mta: MonsterTypeArray) => {
    //print('called setUdgMonsterTypes')
    globals.monsterTypes = mta
}

export const getUdgMonsterTypes = (): MonsterTypeArray => {
    //print('called getUdgMonsterTypes')
    return <MonsterTypeArray>globals.monsterTypes
}

//Terrain saves
export const setUdgTerrainSaves = (tsa: TerrainSaveArray) => {
    //print('called setUdgTerrainSaves')
    globals.terrainSaves = tsa
}

export const getUdgTerrainSaves = (): TerrainSaveArray => {
    //print('called getUdgTerrainSaves')
    return <TerrainSaveArray>globals.terrainSaves
}

//Monsters
export const udg_monsters: { [x: number]: Monster } = {}

export const udg_spawned_monsters: { [x: number]: MonsterType | null } = {}

/**
 * The units behind udg_spawned_monsters, which only holds their type: a handle id cannot be
 * turned back into a unit, and the contact check of the async slide has to walk them all,
 * wherever they come from. Both tables are written by the two functions below so that they
 * cannot drift apart, and udg_spawned_monsters keeps the shape the public API exposes.
 *
 * Keyed by the order the units were registered in, which every machine goes through alike - not
 * by their handle id. Lua recycles handle ids on each machine at the pace of its own garbage
 * collector, so the same unit soon has another id on another machine, and a contact telling that
 * id to every machine would name another unit on some of them.
 */
export const udg_spawned_monster_units: { [spawnedMonsterId: number]: unit | null } = {}

/** The registration number of every spawned unit, by handle id: looked up on this machine, never walked nor sent */
const spawnedMonsterIdByHandleId: { [handleId: number]: number } = {}
const spawnedMonsterIds = { last: 0 }

/** The number every machine knows this spawned unit by, while it is registered */
export const getSpawnedMonsterId = (monsterUnit: unit): number | undefined =>
    spawnedMonsterIdByHandleId[GetHandleId(monsterUnit)]

export const registerSpawnedMonster = (monsterUnit: unit, monsterType: MonsterType) => {
    const handleId = GetHandleId(monsterUnit)
    // a recycled unit may come back as another type: the effect it wears is the one of the type it appears as
    udg_spawned_monsters[handleId] !== monsterType && detachSlideSpeedAlterEffect(monsterUnit)
    const previousId = spawnedMonsterIdByHandleId[handleId]

    // a recycled unit comes back under the same handle, and under a new number
    if (previousId !== undefined) {
        udg_spawned_monster_units[previousId] = null
    }

    spawnedMonsterIds.last++

    udg_spawned_monsters[handleId] = monsterType
    udg_spawned_monster_units[spawnedMonsterIds.last] = monsterUnit
    spawnedMonsterIdByHandleId[handleId] = spawnedMonsterIds.last
}

export const unregisterSpawnedMonster = (monsterUnit: unit) => {
    const handleId = GetHandleId(monsterUnit)
    detachSlideSpeedAlterEffect(monsterUnit)
    const spawnedMonsterId = spawnedMonsterIdByHandleId[handleId]

    udg_spawned_monsters[handleId] = null

    if (spawnedMonsterId !== undefined) {
        udg_spawned_monster_units[spawnedMonsterId] = null
        delete spawnedMonsterIdByHandleId[handleId]
    }
}

/**
 * The hero effect of every escaper is drawn again, so that the new model is seen at once rather
 * than at the next game. Called from a command, which reaches every machine on the same turn.
 */
export const setHeroModelPath = (newModelPath: string) => {
    globals.heroModelPath = newModelPath

    getUdgEscapers()?.forAll(escaper => {
        escaper.refreshHeroEffectModel()
    })
}

/** The scale of a hero without one of its own: -setHeroBaseScale's, or the one its type has in the editor */
export const getHeroBaseScale = () => globals.customHeroBaseScale ?? globals.heroBaseScale

/**
 * Every hero without a scale of its own grows or shrinks to it at once, unit and effect. undefined gives them back
 * the scale of their type in the editor. Called from a command or a -smic load, on every machine alike.
 */
export const setHeroBaseScale = (scale: number | undefined) => {
    globals.customHeroBaseScale = scale

    getUdgEscapers()?.forAll(escaper => {
        escaper.refreshBaseScale()
    })
}

/** undefined gives every hero its collision circle back. Called from a command or a -smic load, on every machine */
export const setHeroBaseHitbox = (size: HeroHitboxSize | undefined) => {
    globals.heroBaseHitbox = size

    // the landmarks of -debugCollisions take the new shape
    getUdgEscapers()?.forAll(escaper => {
        escaper.refreshCollisionLandmark()
    })
}

export const setHeroBaseCollisionSize = (newCollisionSize: number) => {
    globals.heroBaseCollisionSize = newCollisionSize
    getUdgEscapers().forAll(escaper => {
        escaper.setHeroCollisionSize(newCollisionSize)
    })
}
