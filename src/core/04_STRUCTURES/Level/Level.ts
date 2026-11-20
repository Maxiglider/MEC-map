import { ServiceManager } from 'Services'
import { IDestroyable, MemoryHandler } from 'Utils/MemoryHandler'
import { SlideAfterDarkUtils } from 'Utils/SlideAfterDarkUtils'
import { ThemeUtils } from 'Utils/ThemeUtils'
import { createTimer } from 'Utils/mapUtils'
import { arrayPush } from 'core/01_libraries/Basic_functions'
import { Text } from 'core/01_libraries/Text'
import { hooks } from 'core/API/GeneralHooks'
import { Timer } from 'w3ts'
import { getUdgEscapers, getUdgLevels, getUdgTerrainTypes } from '../../../../globals'
import { DefineDrawLineType, DrawLine } from '../../01_libraries/Draw_lines'
import { createDiagonalRegions } from '../../01_libraries/Regions_functions'
import { ChangeTerrainType } from '../../07_TRIGGERS/Modify_terrain_Functions/Modify_terrain_functions'
import { timeSmicLevelPart } from '../../07_TRIGGERS/Save_map_in_gamecache/smicLog'
import { getStartZoneHintsLevelId, refreshStartZoneHints } from '../../08_GAME/Init_game/Start_zone_hints'
import { MecHookArray } from '../../API/MecHookArray'
import type { CasterType } from '../Caster/CasterType'
import type { Escaper } from '../Escaper/Escaper'
import { KeyAndDoorArray } from '../KeyAndDoor/KeyAndDoorArray'
import { MeteorArray } from '../Meteor/MeteorArray'
import { MonsterArray } from '../Monster/MonsterArray'
import type { MonsterType } from '../Monster/MonsterType'
import { MonsterSpawnArray } from '../MonsterSpawn/MonsterSpawnArray'
import { CircleMobArray } from '../Monster_properties/CircleMobArray'
import { ClearMobArray } from '../Monster_properties/ClearMobArray'
import { PortalMobArray } from '../Monster_properties/PortalMobArray'
import { LevelRaceStart } from '../RaceMode/LevelRaceStart'
import { RegionArray } from '../Region/RegionArray'
import { LevelTerrainBurns } from '../TerrainType/TerrainBurn/LevelTerrainBurns'
import { LevelTextTagArray } from '../TextTag/LevelTextTagArray'
import { VisibilityTileArray } from '../Visibility/VisibilityTileArray'
import { LevelHeroStarts } from './LevelHeroStarts'
import { calculateProgressionLevelMap, clearProgressionLevelMap } from './Progression/ProgressionLevelMap'
import { End, Start, TpForEnd } from './StartAndEnd'
import { StaticSlideArray } from './StaticSlideArray'
import { TriggerArray } from './Triggers'
import { VisibilityModifierArray } from './VisibilityModifierArray'
import { checkPointReviveHeroes } from './checkpointReviveHeroes_function'

type ITempTerrainTypeMap = {
    [x_y: string]:
        | ({
              x?: number
              y?: number
              terrainTypeId?: number
              effectOnShow?: effect
              effectOnHide?: effect
              tempTerrainTimer?: Timer
          } & IDestroyable)
        | null
}

export class Level {
    public static earningLivesActivated = true

    private isActivatedB: boolean
    private startMessage: string
    private livesEarnedAtBeginning: number
    private start?: Start
    private end?: End
    private tpForEnd?: TpForEnd
    private triggers: TriggerArray
    public id: number = -1
    private lights: lightning[] = []
    debugRegionsVisible: 'on' | 'off' | 'on_monsters' = 'off'
    /**
     * What "-debugRegions" last asked for, kept for every level: a level draws its own lines, and
     * loses them when it ends, so the next one to start draws them again from this - rather than
     * waiting for the command to be typed again.
     */
    static debugRegionsMode: 'on' | 'off' | 'on_monsters' = 'off'

    /** The old, reveal-only rectangles. Read only now: loaded and saved as they are, but nothing creates any more */
    visibilities: VisibilityModifierArray
    /** What this level says about the visibility of the terrain tiles, composed with the other levels' at runtime */
    visibilityTiles: VisibilityTileArray
    private resetVisiblitiesAtStart: boolean // if true, all visibilities from previous levels are disabled at level start
    monsters: MonsterArray
    monsterSpawns: MonsterSpawnArray
    meteors: MeteorArray
    clearMobs: ClearMobArray
    portalMobs: PortalMobArray
    circleMobs: CircleMobArray
    staticSlides: StaticSlideArray
    regions: RegionArray
    keyAndDoors: KeyAndDoorArray
    textTags: LevelTextTagArray
    terrainBurns: LevelTerrainBurns
    raceStart: LevelRaceStart
    /** The start positions placed with -placeHeroesForStart */
    heroStarts = new LevelHeroStarts()

    //hooks
    public hooks_onStart = new MecHookArray<(level: Level) => void>()
    public hooks_onEnd = new MecHookArray<(level: Level) => void>()

    constructor() {
        this.visibilities = new VisibilityModifierArray(this)
        this.visibilityTiles = new VisibilityTileArray()
        this.resetVisiblitiesAtStart = false
        this.triggers = new TriggerArray()
        this.monsters = new MonsterArray(this)
        this.monsterSpawns = new MonsterSpawnArray(this)
        this.meteors = new MeteorArray(this)
        this.clearMobs = new ClearMobArray(this)
        this.portalMobs = new PortalMobArray(this)
        this.circleMobs = new CircleMobArray(this)
        this.staticSlides = new StaticSlideArray(this)
        this.regions = new RegionArray(this)
        this.keyAndDoors = new KeyAndDoorArray(this)
        this.textTags = new LevelTextTagArray(this)
        this.terrainBurns = new LevelTerrainBurns(this)
        this.raceStart = new LevelRaceStart(this)
        this.livesEarnedAtBeginning = 1
        this.isActivatedB = false
        this.startMessage = ''
    }

    activate(activ: boolean) {
        if (this.isActivatedB == activ) return

        this.end && this.end.activate(activ)
        this.tpForEnd && this.tpForEnd.activate(activ)

        this.triggers.activate(activ)

        if (activ) {
            if (this.startMessage && Level.earningLivesActivated) {
                Text.A(this.startMessage)
            }

            this.monsters.createMonstersUnits()
            this.monsterSpawns.activate()
            this.meteors.createMeteorsItems()
            this.clearMobs.initializeClearMobs()
            this.portalMobs.initializePortalMobs()
            this.circleMobs.activate(true)
            this.staticSlides.activate(true)
            this.regions.activate(true)
            this.keyAndDoors.activate(true)
            this.textTags.activate(true)
            this.removeTempTerrainTypes()
            this.terrainBurns.activate(true)

            if (getUdgLevels().getLevelProgression() === 'all') {
                if (Level.earningLivesActivated && this.getId() > 0) {
                    ServiceManager.getService('Lives').add(this.livesEarnedAtBeginning)
                }
            }

            if (!!this.hooks_onStart) {
                for (const hook of this.hooks_onStart.getHooks()) {
                    hook.execute(this)
                }
            }

            if (!!hooks.hooks_onStartLevelAny) {
                for (const hook of hooks.hooks_onStartLevelAny.getHooks()) {
                    hook.execute(this)
                }
            }

            // once the start hooks loaded their terrain saves: the terrain is read as the level starts
            calculateProgressionLevelMap(this)
        } else {
            this.monsters.removeMonstersUnits()
            this.monsterSpawns.deactivate()
            this.meteors.removeMeteorsItems()
            this.circleMobs.activate(false)
            this.staticSlides.activate(false)
            this.regions.activate(false)
            this.keyAndDoors.activate(false)
            this.textTags.activate(false)
            this.removeTempTerrainTypes()
            this.raceStart.stop()
            this.terrainBurns.activate(false)
            getUdgEscapers().deleteSpecificActionsForLevel(this)
            this.setDebugRegionsVisible('off')
            clearProgressionLevelMap(this)

            if (!!this.hooks_onEnd) {
                for (const hook of this.hooks_onEnd.getHooks()) {
                    hook.execute(this)
                }
            }

            if (!!hooks.hooks_onEndLevelAny) {
                for (const hook of hooks.hooks_onEndLevelAny.getHooks()) {
                    hook.execute(this)
                }
            }
        }

        this.isActivatedB = activ

        // the hints under the start zone of the first level are only shown while it is played
        if (this.id === getStartZoneHintsLevelId()) {
            refreshStartZoneHints()
        }

        // once its monsters stand on the map, which "on_monsters" draws the paths of
        if (activ) {
            this.setDebugRegionsVisible(Level.debugRegionsMode)
        }

        ThemeUtils.applyGameTheme()
        SlideAfterDarkUtils.applyToLevel(this.id)
    }

    checkpointReviveHeroes(finisher: Escaper | undefined, finished?: boolean) {
        checkPointReviveHeroes(this, finisher, finished)
    }

    getStart = () => {
        return this.start
    }

    getStartRandomX = () => {
        return this.start ? this.start.getRandomX() : 0
    }

    getStartRandomY = () => {
        return this.start ? this.start.getRandomY() : 0
    }

    newStart(x1: number, y1: number, x2: number, y2: number, facing?: number) {
        this.start && this.start.destroy()
        this.start = new Start(x1, y1, x2, y2, facing)

        this.updateDebugRegions()

        // the hints written under the start zone of the first level follow it
        if (this.id === getStartZoneHintsLevelId()) {
            refreshStartZoneHints()
        }
    }

    newStartFromJson(data: { [x: string]: number }) {
        this.newStart(data.minX, data.minY, data.maxX, data.maxY, data.facing)
    }

    newEnd(x1: number, y1: number, x2: number, y2: number) {
        this.end && this.end.destroy()
        this.end = new End(this.id, x1, y1, x2, y2)
        if (this.isActivatedB) {
            this.end.activate(true)
        }

        this.updateDebugRegions()
    }

    newEndFromJson(data: { [x: string]: number }) {
        this.newEnd(data.minX, data.minY, data.maxX, data.maxY)
    }

    getEnd = () => {
        return this.end
    }

    /** The end and the tp for end know their level by its id: made again where they are once it changed (-moveLevel) */
    refreshEndsLevelId = () => {
        this.end && this.newEnd(this.end.minX, this.end.minY, this.end.maxX, this.end.maxY)
        this.tpForEnd &&
            this.newTpForEnd(this.tpForEnd.minX, this.tpForEnd.minY, this.tpForEnd.maxX, this.tpForEnd.maxY)
    }

    newTpForEnd(x1: number, y1: number, x2: number, y2: number) {
        this.tpForEnd && this.tpForEnd.destroy()
        this.tpForEnd = new TpForEnd(this.id, x1, y1, x2, y2)
        if (this.isActivatedB) {
            this.tpForEnd.activate(true)
        }

        this.updateDebugRegions()
    }

    newTpForEndFromJson(data: { [x: string]: number }) {
        this.newTpForEnd(data.minX, data.minY, data.maxX, data.maxY)
    }

    getTpForEnd = () => {
        return this.tpForEnd
    }

    getNbMonsters(mode: string) {
        //modes : all, moving, not moving
        return this.monsters.count(mode)
    }

    destroy = () => {
        this.start && this.start.destroy()
        this.end && this.end.destroy()
        this.visibilities.destroy()
        this.visibilityTiles.destroy()
        this.triggers.destroy()
        this.monsters.destroy()
        this.monsterSpawns.destroy()
        this.keyAndDoors.destroy()
        this.textTags.destroy()
        this.destroyDebugRegions()
        this.removeTempTerrainTypes()
        this.raceStart.stop()
        this.terrainBurns.activate(false)
    }

    recreateMonstersUnitsOfType(mt: MonsterType) {
        this.monsters.recreateMonstersUnitsOfType(mt)
    }

    refreshImmolationOfMonsterType(mt: MonsterType, previousSkill: number | null) {
        this.monsters.refreshImmolationOfType(mt, previousSkill)
    }

    playAnimationOfMonsterType(mt: MonsterType) {
        this.monsters.playAnimationOfMonsterType(mt)
    }

    clearMonstersOfType(mt: MonsterType) {
        this.monsters.clearMonstersOfType(mt)
        this.monsterSpawns.clearOfMonsterType(mt)
    }

    refreshCastersOfType(ct: CasterType) {
        this.monsters.refreshCastersOfType(ct)
    }

    removeCastersOfType(ct: CasterType) {
        this.monsters.removeCastersOfType(ct)
    }

    getId = () => {
        return this.id
    }

    isActivated = () => {
        return this.isActivatedB
    }

    setIsActivated(activated: boolean) {
        this.isActivatedB = activated
    }

    setNbLivesEarned(nbLives: number) {
        if (nbLives < 0) {
            return false
        }
        this.livesEarnedAtBeginning = nbLives
        return true
    }

    getNbLives = () => {
        return this.livesEarnedAtBeginning
    }

    /**
     * A level holds either the old rectangles or the tiles, never both: the old ones cannot be created any more, and
     * a level that still has some refuses to be painted until -convertVisibilities or -remv has emptied it.
     */
    isLegacyVisibility = () => this.visibilities.count() > 0

    removeVisibilities = () => {
        this.visibilities.removeAllVisibilityModifiers()
        this.visibilityTiles.clear()
    }

    activateVisibilities(activate: boolean) {
        this.visibilities.activate(activate)
    }

    setStartMessage(str: string) {
        this.startMessage = str
    }

    getStartMessage = () => {
        return this.startMessage
    }

    updateDebugRegions = () => {
        this.destroyDebugRegions()

        if (this.debugRegionsVisible !== 'off') {
            // Rect for start and end of level
            DefineDrawLineType('darkblue', 2)
            this.start && this.drawRegion(this.start.minX, this.start.minY, this.start.maxX, this.start.maxY)
            this.end && this.drawRegion(this.end.minX, this.end.minY, this.end.maxX, this.end.maxY)
            this.tpForEnd &&
                this.drawRegion(this.tpForEnd.minX, this.tpForEnd.minY, this.tpForEnd.maxX, this.tpForEnd.maxY)

            // Static slides
            DefineDrawLineType('teal', 2)
            for (const [_, staticSlide] of pairs(this.staticSlides.getAll())) {
                const isDiagonal = staticSlide.getAngle() % 90 !== 0

                this.drawRegion(
                    staticSlide.getX1(),
                    staticSlide.getY1(),
                    staticSlide.getX2(),
                    staticSlide.getY2(),
                    isDiagonal
                )
                this.drawRegion(
                    staticSlide.getX3(),
                    staticSlide.getY3(),
                    staticSlide.getX4(),
                    staticSlide.getY4(),
                    isDiagonal
                )
            }

            // Regions
            DefineDrawLineType('black', 2)
            for (const [_, region] of pairs(this.regions.getAll())) {
                this.drawRegion(region.getMinX(), region.getMinY(), region.getMaxX(), region.getMaxY())
            }

            // Monster spawns
            for (const [_, monsterSpawn] of pairs(this.monsterSpawns.getAll())) {
                monsterSpawn.getMecRegion()?.debugRects(true) // todo find out when to disable this
                monsterSpawn.debugHideRegions(true) // todo find out when to disable this
            }

            // Monsters
            DefineDrawLineType('red', 2)
            if (this.debugRegionsVisible === 'on_monsters') {
                for (const [_, monster] of pairs(this.monsters.getAll())) {
                    if (monster.isDeleted()) {
                        continue
                    }

                    monster.forEachPatrolSegment((x1, y1, x2, y2) => this.drawLine(x1, y1, x2, y2))
                }
            }
        }
    }

    /** Drawn again once a monster went elsewhere, came or went: its path is among them with "on_monsters" */
    refreshMonstersDebugLines = () => {
        if (this.debugRegionsVisible === 'on_monsters') {
            this.updateDebugRegions()
        }
    }

    setDebugRegionsVisible = (active: typeof this.debugRegionsVisible) => {
        this.debugRegionsVisible = active
        this.updateDebugRegions()
    }

    drawRectangle = (
        x1: number,
        y1: number,
        x2: number,
        y2: number,
        x3: number,
        y3: number,
        x4: number,
        y4: number
    ) => {
        this.drawLine(x1, y1, x2, y2)
        this.drawLine(x2, y2, x3, y3)
        this.drawLine(x3, y3, x4, y4)
        this.drawLine(x4, y4, x1, y1)
    }

    drawRegion = (x1: number, y1: number, x2: number, y2: number, isDiagonal = false) => {
        if (isDiagonal) {
            const regions = createDiagonalRegions(x1, y1, x2, y2, 32)

            for (const region of regions) {
                const x1 = region.topLeft.x
                const y1 = region.topLeft.y
                const x2 = region.bottomRight.x
                const y2 = region.bottomRight.y

                this.drawLine(x1, y1, x1, y2)
                this.drawLine(x1, y1, x2, y1)
                this.drawLine(x2, y2, x1, y2)
                this.drawLine(x2, y2, x2, y1)
            }

            regions.__destroy(true)
        } else {
            this.drawLine(x1, y1, x1, y2)
            this.drawLine(x1, y1, x2, y1)
            this.drawLine(x2, y2, x1, y2)
            this.drawLine(x2, y2, x2, y1)
        }
    }

    drawLine = (x1: number, y1: number, x2: number, y2: number) => {
        const light = DrawLine(x1, y1, x2, y2)
        arrayPush(this.lights, light)
    }

    destroyDebugRegions = () => {
        for (const light of this.lights) {
            DestroyLightning(light)
        }

        // Monster spawns
        for (const [_, monsterSpawn] of pairs(this.monsterSpawns.getAll())) {
            monsterSpawn.getMecRegion()?.debugRects(false)
            monsterSpawn.debugHideRegions(false)
        }

        this.lights.length = 0
    }

    removeTempTerrainTypes = () => {
        for (const [key, tempTerrainType] of pairs(this.tempTerrainTypeMap)) {
            if (!!tempTerrainType) {
                tempTerrainType.terrainTypeId &&
                    tempTerrainType.x &&
                    tempTerrainType.y &&
                    ChangeTerrainType(tempTerrainType.x, tempTerrainType.y, tempTerrainType.terrainTypeId)

                tempTerrainType.effectOnShow && DestroyEffect(tempTerrainType.effectOnShow)
                tempTerrainType.effectOnHide && DestroyEffect(tempTerrainType.effectOnHide)
                tempTerrainType.tempTerrainTimer?.destroy()
                tempTerrainType.__destroy()
                this.tempTerrainTypeMap[key] = null
            }
        }
    }

    private tempTerrainTypeMap: ITempTerrainTypeMap = {}

    setTerrainTypeTemporarily(
        x: number,
        y: number,
        tt: string,
        duration: number,
        effectOnShow?: string,
        effectOnHide?: string
    ) {
        const terrainType = getUdgTerrainTypes().getByLabel(tt)

        if (!terrainType) {
            return
        }

        const oldTerrainType = this.tempTerrainTypeMap[`${x}_${y}`]

        if (oldTerrainType) {
            oldTerrainType.terrainTypeId && ChangeTerrainType(x, y, oldTerrainType.terrainTypeId)
            oldTerrainType.effectOnShow && DestroyEffect(oldTerrainType.effectOnShow)
            oldTerrainType.effectOnHide && DestroyEffect(oldTerrainType.effectOnHide)
            oldTerrainType.tempTerrainTimer?.destroy()
            oldTerrainType.__destroy()
            this.tempTerrainTypeMap[`${x}_${y}`] = null
        }

        const tempTerrainType = MemoryHandler.getEmptyObject<ITempTerrainTypeMap[string]>()
        this.tempTerrainTypeMap[`${x}_${y}`] = tempTerrainType

        tempTerrainType.x = x
        tempTerrainType.y = y

        tempTerrainType.terrainTypeId = GetTerrainType(x, y)
        ChangeTerrainType(x, y, terrainType.getTerrainTypeId())

        if (effectOnShow) {
            tempTerrainType.effectOnShow = AddSpecialEffect(effectOnShow, x, y)
        }

        tempTerrainType.tempTerrainTimer = createTimer(duration, false, () => {
            if (tempTerrainType.terrainTypeId) {
                ChangeTerrainType(x, y, tempTerrainType.terrainTypeId)
            }

            tempTerrainType.effectOnShow && DestroyEffect(tempTerrainType.effectOnShow)

            if (effectOnHide) {
                tempTerrainType.effectOnHide = AddSpecialEffect(effectOnHide, x, y)
            }
        })
    }

    getResetVisiblitiesAtStart() {
        return this.resetVisiblitiesAtStart
    }

    setResetVisiblitiesAtStart(reset: boolean) {
        if (reset === this.resetVisiblitiesAtStart) {
            return
        }

        this.resetVisiblitiesAtStart = reset

        getUdgLevels().refreshVisibilities()
    }

    // each part timed, the -smic telling which take long
    toJson = () => {
        const json = MemoryHandler.getEmptyObject<any>()

        //level id
        json.id = this.id

        //start message
        if (this.getStartMessage() != null && this.getStartMessage() != '') {
            json.startMessage = this.getStartMessage()
        }

        //nb lives earned
        json.nbLives = this.getNbLives()

        //start
        json.start = timeSmicLevelPart('start', () => this.getStart()?.toJson())
        json.heroStarts = this.heroStarts.toJson()

        //end
        json.end = timeSmicLevelPart('end', () => this.getEnd()?.toJson())

        //tpForEnd
        json.tpForEnd = timeSmicLevelPart('tpForEnd', () => this.getTpForEnd()?.toJson())

        //visibilities
        json.visibilities = timeSmicLevelPart('visibilities', () => this.visibilities.toJson())
        json.visibilityTiles = timeSmicLevelPart('visibilityTiles', () => this.visibilityTiles.toJson())
        json.resetVisiblitiesAtStart = this.resetVisiblitiesAtStart

        //monsters
        json.monsters = timeSmicLevelPart('monsters', () => this.monsters.toJson())

        //monsterSpawns
        json.monsterSpawns = timeSmicLevelPart('monsterSpawns', () => this.monsterSpawns.toJson())

        //meteors
        json.meteors = timeSmicLevelPart('meteors', () => this.meteors.toJson())

        //clearMobs
        json.clearMobs = timeSmicLevelPart('clearMobs', () => this.clearMobs.toJson())

        //portalMobs
        json.portalMobs = timeSmicLevelPart('portalMobs', () => this.portalMobs.toJson())

        //key and door pairs
        json.keyAndDoors = timeSmicLevelPart('keyAndDoors', () => this.keyAndDoors.toJson())

        //text tags
        json.textTags = timeSmicLevelPart('textTags', () => this.textTags.toJson())

        //circleMobs
        json.circleMobs = timeSmicLevelPart('circleMobs', () => this.circleMobs.toJson())

        //staticSlides
        json.staticSlides = timeSmicLevelPart('staticSlides', () => this.staticSlides.toJson())

        //regions
        json.regions = timeSmicLevelPart('regions', () => this.regions.toJson())

        return json
    }
}
