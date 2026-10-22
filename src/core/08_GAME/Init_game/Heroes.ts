import { EffectUtils } from 'Utils/EffectUtils'
import { IPoint, createPoint } from 'Utils/Point'
import { createEvent, createTimer, runInTrigger } from 'Utils/mapUtils'
import { Constants } from 'core/01_libraries/Constants'
import { udg_doubleHeroesEnabled } from 'core/Double_heroes/double_heroes_config'
import { getUdgEscapers, getUdgLevels, globals } from '../../../../globals'

const startPositions: location[] = []
const startPositionsRandomized: location[] = []
const playerIdsRandomized: number[] = []

export const HERO_START_ANGLE = 90

const TIME_BEFORE_HERO_SPAWN = 3
/** When the start sound plays by itself, before the heroes appear (it had a trigger of its own, Start_sound) */
const TIME_BEFORE_START_SOUND = 2
/** From the start sound to the first hero, when MEC_core.spawnHeroes() starts them */
const TIME_FROM_START_SOUND_TO_SPAWN = 1
const TIME_BETWEEN_EACH_HERO_SPAWN = 0.1
let EFFECT_FOR_MISSING_HEROES = 'Abilities\\Spells\\Undead\\DeathPact\\DeathPactTarget.mdl'

const staticSpawns: IPoint[] = []

export const heroes = {
    setEffectForMissingHeroes: (effectStr: string) => {
        EFFECT_FOR_MISSING_HEROES = effectStr
    },
    setStaticSpawnPositions: (spawns: rect[]) => {
        for (const spawn of spawns) {
            staticSpawns.push(createPoint(GetRectCenterX(spawn), GetRectCenterY(spawn)))
        }

        if (spawns.length > 0) {
            let i = 0

            while (staticSpawns.length < Constants.NB_ESCAPERS) {
                const spawn = spawns[i++]
                staticSpawns.push(createPoint(GetRectCenterX(spawn), GetRectCenterY(spawn)))

                if (i >= spawns.length) {
                    i = 0
                }
            }
        }
    },
}

const RandomizeStartPositionsAndHeroSpawnOrder = () => {
    let alreadyAdded: boolean[] = []
    let n: number
    let i: number

    //randomize start positions
    i = 0
    while (true) {
        if (i >= Constants.NB_ESCAPERS) break
        while (true) {
            n = GetRandomInt(0, Constants.NB_ESCAPERS - 1)
            if (!alreadyAdded[n]) break
        }
        startPositionsRandomized[i] =
            staticSpawns.length > 0 ? Location(staticSpawns[n].x, staticSpawns[n].y) : startPositions[n]
        alreadyAdded[n] = true
        i = i + 1
    }

    //reinit alreadyAdded to false
    i = 0
    while (true) {
        if (i >= Constants.NB_ESCAPERS) break
        alreadyAdded[i] = false
        i = i + 1
    }

    //randomize hero spawn order
    i = 0
    while (true) {
        if (i >= Constants.NB_PLAYERS_MAX) break
        while (true) {
            n = GetRandomInt(0, Constants.NB_PLAYERS_MAX - 1)
            if (!alreadyAdded[n]) break
        }
        playerIdsRandomized[i] = n
        alreadyAdded[n] = true
        i = i + 1
    }

    if (udg_doubleHeroesEnabled) {
        while (true) {
            if (i >= Constants.NB_ESCAPERS) break
            while (true) {
                n = GetRandomInt(Constants.NB_PLAYERS_MAX, Constants.NB_ESCAPERS - 1)
                if (!alreadyAdded[n]) break
            }
            playerIdsRandomized[i] = n
            alreadyAdded[n] = true
            i = i + 1
        }
    }
}

//===========================================================================
export const init_Heroes = () => {
    const NB_COLUMNS = Math.random() > 0.5 ? 6 : 4
    const NB_ROWS = NB_COLUMNS == 4 ? 6 : 4

    //define start positions
    const minX = GetRectMinX(gg_rct_departLvl_0)
    const minY = GetRectMinY(gg_rct_departLvl_0)
    const diffX = (GetRectMaxX(gg_rct_departLvl_0) - minX) / (NB_COLUMNS - 1)
    const diffY = (GetRectMaxY(gg_rct_departLvl_0) - minY) / (NB_ROWS - 1)
    let x = 0
    let y = 0
    let n = 0
    let spawnPeriod = TIME_BEFORE_HERO_SPAWN

    if (udg_doubleHeroesEnabled) {
        spawnPeriod = spawnPeriod / 2
    }

    while (true) {
        if (y > NB_ROWS - 1) break
        while (true) {
            if (x > NB_COLUMNS - 1) break
            startPositions[n] = Location(minX + diffX * x, minY + diffY * y)
            n = n + 1
            x = x + 1
        }
        x = 0
        y = y + 1
    }

    if (udg_doubleHeroesEnabled) {
        x = 0
        y = 0
        while (true) {
            if (y > NB_ROWS - 1) break
            while (true) {
                if (x > NB_COLUMNS - 1) break
                startPositions[n] = Location(minX + diffX * x, minY + diffY * y)
                n = n + 1
                x = x + 1
            }
            x = 0
            y = y + 1
        }
    }

    // by themselves (-autoSpawnHeroes on, the default): the start sound at 2 s, the heroes at 3 s
    createEvent({
        events: [t => TriggerRegisterTimerEvent(t, TIME_BEFORE_START_SOUND, false)],
        actions: [
            () => {
                if (globals.autoSpawnHeroes) {
                    PlaySoundBJ(gg_snd_start)
                }
            },
        ],
    })

    createEvent({
        events: [t => TriggerRegisterTimerEvent(t, spawnPeriod, false)],
        actions: [
            () => {
                if (globals.autoSpawnHeroes) {
                    spawnRequested = true
                    spawnHeroesNow()
                }
            },
        ],
    })
}

let spawnRequested = false
let heroesSpawned = false

/**
 * The start sound, then the heroes appearing at level 0's start 1 s later, one after the other: what the game does by
 * itself at 2 s and 3 s, called by a map when -autoSpawnHeroes is off (its own intro, at its end). Once per game,
 * doing nothing if they already did.
 */
export const spawnHeroes = () => {
    if (spawnRequested) {
        return
    }
    spawnRequested = true
    PlaySoundBJ(gg_snd_start)
    // in a trigger of its own, since it waits between two heroes
    createTimer(TIME_FROM_START_SOUND_TO_SPAWN, false, () => runInTrigger(spawnHeroesNow))
}

const spawnHeroesNow = () => {
    if (heroesSpawned) {
        return
    }
    heroesSpawned = true

    //randomize start positions
    RandomizeStartPositionsAndHeroSpawnOrder()

    //create heroes
    for (let i = 0; i < Constants.NB_ESCAPERS; i++) {
        if (!getUdgEscapers().get(i)?.getHero()) {
            if (GetPlayerId(GetLocalPlayer()) === i) {
                ClearSelection()
            }
        }
    }

    // the positions of -placeHeroesForStart of the first level, given to heroes drawn at random
    const firstLevelHeroStarts = getUdgLevels().get(0)?.heroStarts
    firstLevelHeroStarts?.draw()

    for (let i = 0; i < Constants.NB_ESCAPERS; i++) {
        const n = playerIdsRandomized[i]
        const heroStart = firstLevelHeroStarts?.getOf(n)
        if (getUdgEscapers().get(n) && heroStart) {
            getUdgEscapers().get(n)?.createHero(heroStart.x, heroStart.y, heroStart.facing)
            // the camera on it rather than on the start rect
            getUdgEscapers().get(n)?.moveCameraToHero()
        } else if (getUdgEscapers().get(n)) {
            getUdgEscapers()
                .get(n)
                ?.createHero(
                    GetLocationX(startPositionsRandomized[n]),
                    GetLocationY(startPositionsRandomized[n]),
                    HERO_START_ANGLE
                )
        } else {
            EffectUtils.destroyEffect(
                EffectUtils.addSpecialEffectLoc(EFFECT_FOR_MISSING_HEROES, startPositionsRandomized[n])
            )
        }
        ;(startPositionsRandomized[n] as any) = null
        TriggerSleepAction(TIME_BETWEEN_EACH_HERO_SPAWN)
    }

    // the race start's death tiles were laid with level 0: the countdown starts once the last hero is there
    getUdgLevels().get(0)?.raceStart.startCountdown()

    //call EnableTrigger(gg_trg_anticheat_teleport_and_revive)
    //AnticheatTeleport_justRevived = true
}
