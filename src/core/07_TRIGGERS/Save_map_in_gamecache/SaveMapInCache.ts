import { Constants } from 'core/01_libraries/Constants'
import { SaveLoad } from 'core/04_STRUCTURES/Escaper/Escaper_StartCommands'
import { MemoryHandler } from 'Utils/MemoryHandler'
import {
    getUdgCasterTypes,
    getUdgLevels,
    getUdgMonsterTypes,
    getUdgTerrainSaves,
    getUdgTerrainTypes,
    getUdgVisibilityTypes,
    globals,
} from '../../../../globals'
import { jsonEncode } from '../../01_libraries/Basic_functions'
import { Text } from '../../01_libraries/Text'
import { gameConstantsToJson } from '../../04_STRUCTURES/GameConstants/GameConstants'
import { doorTypes, keyForDoorTypes } from '../../04_STRUCTURES/KeyAndDoor/KeyAndDoorTypes'
import { raceModeToJson } from '../../04_STRUCTURES/RaceMode/RaceMode'
import { getFavouriteMinimap } from '../../04_STRUCTURES/TerrainSave/TerrainSaveMinimaps'
import { Gravity } from '../Slide_and_CheckTerrain_triggers/Gravity'
import { PushTerrainDataIntoJson } from './Save_terrain'
import { logSmicStep, smicLevelPartsText, smicLog, startSmicSteps } from './smicLog'

export class SaveMapInCache {
    public static lastSaveFile = ''

    private static gameAsJsonString = (withTerrainData = true) => {
        //old
        const jsonTerrain = MemoryHandler.getEmptyObject<any>()
        const jsonGameData = MemoryHandler.getEmptyObject<any>()

        //FOR TERRAIN FILE W3E
        //terrain types, order, height
        if (withTerrainData) {
            PushTerrainDataIntoJson(jsonTerrain)
            logSmicStep('map terrain saved')
        }

        //FOR GAME DATA
        jsonGameData.gameData = MemoryHandler.getEmptyObject<any>()
        jsonGameData.gameData.USE_VTOTO_SLIDE_LOGIC = globals.USE_VTOTO_SLIDE_LOGIC
        jsonGameData.gameData.coopCircles = globals.coopCircles
        jsonGameData.gameData.coopModeChoice = globals.coopModeChoice
        jsonGameData.gameData.autoSpawnHeroes = globals.autoSpawnHeroes
        jsonGameData.gameData.isHub = globals.isHub
        jsonGameData.gameData.mortarAreaShift = globals.mortarAreaShift
        jsonGameData.gameData.lifeBonusMessageDuration = globals.lifeBonusMessageDuration
        jsonGameData.gameData.terrainSaveMobTransparency = globals.terrainSaveMobTransparency
        jsonGameData.gameData.CAN_TURN_IN_AIR = globals.CAN_TURN_IN_AIR
        jsonGameData.gameData.slideSpeedControl = globals.slideSpeedControl
        jsonGameData.gameData.slideSpeedControlMax = globals.slideSpeedControlMax
        jsonGameData.gameData.slideSpeedControlMin = globals.slideSpeedControlMin
        jsonGameData.gameData.slideSpeedControlAcceleration = globals.slideSpeedControlAcceleration
        jsonGameData.gameData.slideSpeedControlBraking = globals.slideSpeedControlBraking
        // only the ones set: a map keeps following the engine's own
        jsonGameData.gameData.slideAnimations = globals.slideAnimations
        jsonGameData.gameData.canSlideOverPathingBlockers = globals.canSlideOverPathingBlockers
        jsonGameData.gameData.animOnRevive = globals.animOnRevive
        jsonGameData.gameData.wanderMinTime = globals.wanderMinTime
        jsonGameData.gameData.wanderExtraTime = globals.wanderExtraTime
        jsonGameData.gameData.gravity = Gravity.GetRealGravity()
        jsonGameData.gameData.heroBaseCollisionSize = globals.heroBaseCollisionSize
        jsonGameData.gameData.heroModelPath = globals.heroModelPath
        // only when set: a map keeps the scale of its hero type otherwise
        jsonGameData.gameData.heroBaseScale = globals.customHeroBaseScale
        // only when set: the heroes keep their collision circle otherwise
        jsonGameData.gameData.heroBaseHitbox = globals.heroBaseHitbox
        jsonGameData.gameData.mainTileset = getUdgTerrainTypes().getMainTileset()
        jsonGameData.gameData.favouriteMinimap = getFavouriteMinimap()

        //terrain config
        jsonGameData.terrainTypesMec = getUdgTerrainTypes().toJson()
        logSmicStep('MEC terrain configuration saved')

        //race mode, its death terrain by label
        jsonGameData.raceMode = raceModeToJson()

        //game constants, only the ones set
        jsonGameData.gameConstants = gameConstantsToJson()

        //visibility types, before the levels whose tiles reference them by label
        jsonGameData.visibilityTypes = getUdgVisibilityTypes().toJson()

        //monster types
        jsonGameData.monsterTypes = getUdgMonsterTypes().toJson()

        //door and key types
        jsonGameData.doorTypes = doorTypes.toJson()
        jsonGameData.keyForDoorTypes = keyForDoorTypes.toJson()
        logSmicStep('monster types saved')

        //caster types
        jsonGameData.casterTypes = getUdgCasterTypes().toJson()
        logSmicStep('caster types saved')

        //save levels
        jsonGameData.levels = getUdgLevels().toJson()
        logSmicStep('levels saved', smicLevelPartsText())

        //terrain saves
        // typed: TSTL turns .length into # only on an array it knows, on an any it reads a field length, nil
        const terrainSavesJson: unknown[] = getUdgTerrainSaves().toJson()
        jsonGameData.terrainSaves = terrainSavesJson
        logSmicStep(
            'terrain saves saved',
            terrainSavesJson.length + ' terrain saves, ' + smicLog.nbTerrainSavesEncoded + ' encoded'
        )

        //output
        const objData = MemoryHandler.getEmptyObject<{ [x: string]: any }>()
        objData['terrain'] = jsonTerrain
        objData['gameData'] = jsonGameData

        const output = jsonEncode(objData)
        MemoryHandler.destroyObject(objData)
        logSmicStep('JSON encoded')

        return output
    }

    private static smicStringObj = { str: '' }

    /**
     * Writes the whole game as JSON, on the machine of that player alone (null for every machine). Called from a
     * command, so every machine goes through here on the same turn.
     *
     * Nothing of the game is changed for it: the terrain heights are no longer read with GetLocationZ, which a
     * bridge raised, so the destructables no longer have to be hidden - which, on the exporting machine alone,
     * desynced every multiplayer game a -smic was typed in (docs/CAUSES_OF_DESYNCS.md).
     *
     * The export also builds its JSON out of dozens of tables, taken from outside the MemoryHandler pool: taken from
     * the pool, on one machine only, they would offset every machine's pool (docs/CAUSES_OF_DESYNCS.md, cause 6).
     *
     * quiet tells only that it is done, and in how long (-autosmic): not each step.
     */
    public static smic = (p: player | null = null, withTerrain = true, fileName?: string, quiet = false) => {
        SaveMapInCache.exportOnItsMachine(p, withTerrain, fileName, quiet)
    }

    private static exportOnItsMachine = (
        p: player | null,
        withTerrain: boolean,
        fileName: string | undefined,
        quiet: boolean
    ) => {
        if (p === null || GetLocalPlayer() == p) {
            const startTime = os.clock()

            smicLog.quiet = quiet
            startSmicSteps()
            try {
                SaveMapInCache.smicStringObj.str = MemoryHandler.withLocalTables(() =>
                    SaveMapInCache.gameAsJsonString(withTerrain)
                )
                fileName =
                    fileName || Constants.MEC_SMIC_DATA_FILE_DATE_TPL.replace('[date]', os.date('%Y-%m-%d_%H-%M-%S'))

                SaveLoad.saveFile(fileName, p, SaveMapInCache.smicStringObj.str, false)

                SaveMapInCache.lastSaveFile = fileName

                logSmicStep('saving game data to file "' + fileName + '" done')
            } finally {
                smicLog.quiet = false
            }

            const time = os.clock() - startTime

            Text.mkA('SMIC done in ' + time + ' s')
        }
    }
}
