import { getUdgLevels, getUdgTerrainTypes, globals } from '../../../../globals'
import { ReplaceBackslahsesInLinks } from '../../01_libraries/Basic_functions'
import type { TerrainTypeDeath } from '../TerrainType/TerrainTypeDeath'

/**
 * The race mode: at each level start and each team revival, the slide leaving the start is death for a few seconds,
 * counted down at the start, so that every hero sets off at once (see LevelRaceStart). Saved by -smic.
 */
export const raceMode: {
    enabled: boolean
    deathTerrain?: TerrainTypeDeath
    startSound?: string
    autoreviveDelay?: number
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
}

export const RACE_DEFAULT_AUTOREVIVE_DELAY = 1

/** Played in the all level progression only, never allied nor solo */
export const isRaceModeActive = () => raceMode.enabled && getUdgLevels().getLevelProgression() === 'all'

/** The race mode in coop: no revive by another hero, every dead hero revives by itself */
export const isRaceAutoreviveActive = () => isRaceModeActive() && globals.coopModeActive

export const getRaceModeAutoreviveDelay = () => raceMode.autoreviveDelay ?? RACE_DEFAULT_AUTOREVIVE_DELAY

/** undefined: back to the engine's own. false when the delay is negative */
export const setRaceModeAutoreviveDelay = (delay: number | undefined): boolean => {
    if (delay !== undefined && delay < 0) {
        return false
    }

    raceMode.autoreviveDelay = delay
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

export const raceModeToJson = () => {
    const json: { enabled: boolean; deathTerrain?: string; startSound?: string; autoreviveDelay?: number } = {
        enabled: raceMode.enabled,
    }

    // not set: nothing saved, a map keeps following the engine's own choice
    if (raceMode.deathTerrain !== undefined) {
        json.deathTerrain = raceMode.deathTerrain.label
    }

    if (raceMode.startSound !== undefined) {
        json.startSound = raceMode.startSound
    }

    if (raceMode.autoreviveDelay !== undefined) {
        json.autoreviveDelay = raceMode.autoreviveDelay
    }

    return json
}

/**
 * From a -smic. A save made before the race mode keeps the setting, its death terrain found again by label among the
 * terrain types just loaded: so call it after them.
 */
export const raceModeFromJson = (
    json: { enabled?: boolean; deathTerrain?: string; startSound?: string; autoreviveDelay?: number } | undefined
) => {
    if (json) {
        raceMode.enabled = !!json.enabled
        setRaceModeDeathTerrain(json.deathTerrain)
        setRaceModeStartSound(json.startSound)
        setRaceModeAutoreviveDelay(json.autoreviveDelay)
    } else if (raceMode.deathTerrain && !setRaceModeDeathTerrain(raceMode.deathTerrain.label)) {
        raceMode.deathTerrain = undefined
    }
}
