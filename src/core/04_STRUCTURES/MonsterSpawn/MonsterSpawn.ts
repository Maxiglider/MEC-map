import { MemoryHandler } from 'Utils/MemoryHandler'
import { createTimer, errorHandler } from 'Utils/mapUtils'
import { Constants } from 'core/01_libraries/Constants'
import { CombineHooks } from 'core/API/MecHookArray'
import { Timer } from 'w3ts'
import { registerSpawnedMonster, unregisterSpawnedMonster } from '../../../../globals'
import { arrayPush, formatReal } from '../../01_libraries/Basic_functions'
import { udg_colorCode } from '../../01_libraries/Init_colorCodes'
import { Text } from '../../01_libraries/Text'
import { hooks } from '../../API/GeneralHooks'
import { Natives } from '../../wc3_natives_unsecured/Natives'
import type { ToggleEventCondition, ToggleEventPeriodicInterval } from '../Events/ToggleEvent'
import { Level } from '../Level/Level'
import { registerSpawnedUnitInChunks, unregisterSpawnedUnitFromChunks } from '../Monster/ContactChunks'
import { hitboxCenter } from '../Monster/HitboxOffset'
import { IssueMoveOrderForLongDistance, LongDistanceMoveOrder } from '../Monster/LongDistanceMoveOrder'
import { Monster } from '../Monster/Monster'
import { MONSTER_NEAR_DIFF_MAX } from '../Monster/MonsterArray'
import { MonsterType } from '../Monster/MonsterType'
import { onMonsterTypeUnitAppears } from '../Monster/Monster_animation'
import { NewImmobileMonster } from '../Monster/Monster_functions'
import { MECRegion, StartAndEndPoints } from '../Region/MECRegion'
import type { MonsterSpawnEvent, MonsterSpawnEventAction } from './MonsterSpawnEvent'
import { MonsterSpawnEventArray } from './MonsterSpawnEventArray'
import { initSimpleUnitRecycler } from './SimpleUnitRecycler'
import { SpawnWalkOwner, SpawnWalkWatch } from './SpawnWalkWatch'

export type MonsterDirectionMode = 'straight' | 'random'
type FixedSpawnOffset = number | 'auto' | undefined

const MAXIMUM_SPANWED_MONSTERS_SIMULTANEOUSLY = 500

/**
 * The shortest part of a walk -setMonsterSpawnMoveSpeeds accepts. The parts used to be found by looking at every
 * monster every 0.05 s, which a shorter part could be gone through between; their ends are crossings planned on the
 * line now (SpawnWalkWatch), never missed.
 */
export const MOVE_SPEEDS_MIN_PART_LENGTH = Constants.LARGEUR_CASE

/** The speed factors of a spawn as typed (formatReal), comma separated */
export const formatMoveSpeeds = (moveSpeeds: number[]) => moveSpeeds.map(factor => formatReal(factor)).join(', ')

const HIDE_REGION_DEBUG_COLOR = 'green'

const MonsterSpawn_Actions = errorHandler(() => {
    const monsterSpawn = MonsterSpawn.anyTrigId2MonsterSpawn.get(GetHandleId(Natives.UGetTriggeringTrigger()))

    if (!monsterSpawn?.monsters) {
        return
    }
    if (
        BlzGroupGetSize(monsterSpawn.monsters) + monsterSpawn.getSpawnAmount() >
        MAXIMUM_SPANWED_MONSTERS_SIMULTANEOUSLY
    ) {
        return
    }

    const mecRegion = monsterSpawn.getMecRegion()
    if (!mecRegion) {
        return
    }

    const unspawnTime = monsterSpawn.getTimedUnspawn()
    if (unspawnTime !== undefined) {
        // at the fastest it is told to walk, so that it is never stopped before its time
        const monsterSpeed = monsterSpawn.getMonsterType().getUnitMoveSpeed() * monsterSpawn.getMaxMoveSpeedFactor()
        monsterSpawn.setForcedDistance(monsterSpeed * (unspawnTime + 2)) // the 2s added to unspawn time are here to be sure that the monster will be unspawned before reaching the end of their movement
    }

    for (let spawnIndex = 0; spawnIndex < monsterSpawn.getSpawnAmount(); spawnIndex++) {
        monsterSpawn.setSpawnIndex(spawnIndex)

        const startAndEndPoints = mecRegion.generateStartAndEndPoints(monsterSpawn)

        // The points of the spawn are where its monsters are seen, their model, and so their hitbox: their unit stands
        // back by the hitbox offset of their type (-setMonsterHitboxOffset), at its start as at its end
        const mobUnit = monsterSpawn.createMob(startAndEndPoints)
        const offsetX = monsterSpawn.getMonsterType().getHitboxOffsetX()
        const offsetY = monsterSpawn.getMonsterType().getHitboxOffsetY()

        if (mobUnit) {
            // Everywhere it can be touched, told once: it never leaves the line it is about to walk
            const walkEnd = clampWalkToSpawnRegion(
                mecRegion,
                startAndEndPoints.startX,
                startAndEndPoints.startY,
                startAndEndPoints.endX,
                startAndEndPoints.endY
            )

            registerSpawnedUnitInChunks(
                mobUnit,
                monsterSpawn.getMonsterType().getImmolationRadius(),
                startAndEndPoints.startX - offsetX,
                startAndEndPoints.startY - offsetY,
                walkEnd.x - offsetX,
                walkEnd.y - offsetY
            )

            // the speed of its first part, and where it goes through the others: to the end of the zone, or as far
            // as it is sent when its time is what unspawns it
            const timedUnspawn = monsterSpawn.getTimedUnspawn() !== undefined
            const walkLength = monsterSpawn.startWalk(
                mobUnit,
                startAndEndPoints.startX,
                startAndEndPoints.startY,
                timedUnspawn ? startAndEndPoints.endX : walkEnd.x,
                timedUnspawn ? startAndEndPoints.endY : walkEnd.y
            )

            // Make the unit move
            const moveOrder = IssueMoveOrderForLongDistance(
                mobUnit,
                startAndEndPoints.endX - offsetX,
                startAndEndPoints.endY - offsetY,
                false
            )
            if (moveOrder instanceof LongDistanceMoveOrder) {
                MonsterSpawn.anyMonsterUnitId2MoveOrder.set(GetHandleId(mobUnit), moveOrder)
            }

            const unspawnTime = monsterSpawn.getTimedUnspawn()
            if (unspawnTime !== undefined) {
                const unspawnTimer = CreateTimer()
                MonsterSpawn.anyTimedUnspawnTimerId2Unit.set(GetHandleId(unspawnTimer), mobUnit)
                MonsterSpawn.anyUnit2TimedUnspawnTimer.set(GetHandleId(mobUnit), unspawnTimer)
                TimerStart(unspawnTimer, unspawnTime, false, MonsterUnspawn)
            }

            // last: the regions it already starts out of or in are dealt with at once, removing it maybe
            monsterSpawn.watchWalk(mobUnit, startAndEndPoints.endX, startAndEndPoints.endY, walkLength)

            if (startAndEndPoints.ephemeral) {
                MemoryHandler.destroyObject(startAndEndPoints)
            }
        }
    }
})

const MonsterUnspawn = errorHandler(() => {
    const unspawnTimer = GetExpiredTimer()
    if (!unspawnTimer) {
        return
    }

    const mobUnit = MonsterSpawn.anyTimedUnspawnTimerId2Unit.get(GetHandleId(unspawnTimer))

    if (mobUnit) {
        const monsterSpawn = MonsterSpawn.anyMonsterUnitId2MonsterSpawn.get(GetHandleId(mobUnit))
        monsterSpawn?.removeMonsterUnit(mobUnit)
    }
})

/**
 * How far past the zone a mob is allowed to be remembered walking. It is removed as it leaves, but
 * the zone is only watched every few frames, so it always gets a step or two further.
 */
const SPAWN_EXIT_MARGIN = Constants.LARGEUR_CASE

/** The end of the walk, reused for every mob rather than given back to the garbage collector */
const clampedEnd = { x: 0, y: 0 }

/**
 * The part of the line a mob was told to walk that it can really be found on. A mob is removed as
 * soon as it leaves the zone of its spawn, and the order it is given reaches well past it - by the
 * offset that guarantees it does leave, and by much more when a timed unspawn sends it towards a
 * point it never reaches.
 *
 * The zones are convex, so what stays inside is a single stretch: its far end is worth finding.
 */
const clampWalkToSpawnRegion = (mecRegion: MECRegion, startX: number, startY: number, endX: number, endY: number) => {
    clampedEnd.x = endX
    clampedEnd.y = endY

    if (mecRegion.areCoordsInRegion(endX, endY) || !mecRegion.areCoordsInRegion(startX, startY)) {
        return clampedEnd
    }

    const deltaX = endX - startX
    const deltaY = endY - startY
    let insideRatio = 0
    let outsideRatio = 1

    for (let i = 0; i < 12; i++) {
        const middleRatio = (insideRatio + outsideRatio) / 2

        if (mecRegion.areCoordsInRegion(startX + deltaX * middleRatio, startY + deltaY * middleRatio)) {
            insideRatio = middleRatio
        } else {
            outsideRatio = middleRatio
        }
    }

    const length = SquareRoot(deltaX * deltaX + deltaY * deltaY)
    const ratio = length > 0 ? RMinBJ(1, insideRatio + SPAWN_EXIT_MARGIN / length) : insideRatio

    clampedEnd.x = startX + deltaX * ratio
    clampedEnd.y = startY + deltaY * ratio

    return clampedEnd
}

/**
 * class MonsterSpawn
 */
export class MonsterSpawn implements SpawnWalkOwner {
    static anyTrigId2MonsterSpawn = new Map<number, MonsterSpawn>()
    static anyMonsterUnitId2MonsterSpawn = new Map<number, MonsterSpawn>()
    static anyMonsterUnitId2MoveOrder = new Map<number, LongDistanceMoveOrder>()

    static anyUnit2TimedUnspawnTimer = new Map<number, timer>()
    static anyTimedUnspawnTimerId2Unit = new Map<number, unit>()

    private static lastInstanceId = -1

    public static getNextId = () => {
        return ++MonsterSpawn.lastInstanceId
    }

    // Properties that determine the spawn behavior and should be saved
    private label: string
    private mt: MonsterType
    private mecRegion?: MECRegion
    private frequency: number
    private spawnAmount = 1
    private initialDelay = 0
    private timedUnspawn: number | undefined
    private monsterDirectionMode: MonsterDirectionMode
    private fixedSpawnOffset: FixedSpawnOffset
    private spawnOffset = 0
    private fixedSpawnOffsetBounce = false
    /** Goes on, with its monsters, through the next level, rather than stopping when its own level ends */
    private keepAliveForNextLevel = false
    /** Paused at each start of its level (-setMonsterSpawnPausedByDefault): only a trigger resumes it (resume) */
    private pausedByDefault = false
    private fixedSpawnOffsetMirrored = false
    private hideRegions: { [x: number]: MECRegion } = MemoryHandler.getEmptyObject()
    /**
     * The speeds its monsters walk at, as factors of their type's (-setMonsterSpawnMoveSpeeds): their walk is cut into
     * as many equal parts, each walked at its own: a single one for the whole of it. Empty for the speed of their type.
     */
    private moveSpeeds: number[] = []
    /** What pauses or resumes it: a level starting or ending, a monster touched or killed (-createMonsterSpawnEvent) */
    private events = new MonsterSpawnEventArray()

    // Properties for runtime use only
    private tSpawn?: trigger
    monsters?: group
    private lastSpawnVal: number | undefined
    private bouncing = false
    private mirrored = false
    private spawnIndex = 0
    private forcedDistance: number | undefined
    /** What each of its monsters crosses on its walk, by unit handle - looked up, never walked through */
    private walkWatches = new Map<number, SpawnWalkWatch>()

    level?: Level
    id: number

    private initialDelayTimer: Timer | undefined

    /** Makes no monster while true, its monsters already walking going on: set from `pausedByDefault` at its level's start */
    private paused = false

    private simpleUnitRecycler = initSimpleUnitRecycler()
    private _active = false

    constructor(
        label: string,
        mt: MonsterType,
        mecRegion: MECRegion,
        frequence: number,
        monsterDirectionMode: MonsterDirectionMode
    ) {
        this.monsterDirectionMode = monsterDirectionMode

        this.id = MonsterSpawn.getNextId()
        this.label = label
        this.mt = mt
        this.frequency = frequence
        this.setMECRegion(mecRegion)
    }

    getId() {
        return this.id
    }

    getLabel = (): string => {
        return this.label
    }

    getMonsterType = () => {
        return this.mt
    }

    getMecRegion = () => {
        return this.mecRegion
    }

    setMECRegion = (newMecRegion: MECRegion) => {
        this.mecRegion && this.mecRegion.destroy()
        this.mecRegion = newMecRegion
        this._active && this.refresh()
    }

    // remove monster unit without destroying it but just hiding it with the simpleUnitRecycler
    removeMonsterUnit(monsterUnit: unit) {
        this.monsters && GroupRemoveUnit(this.monsters, monsterUnit)

        const walkWatch = this.walkWatches.get(GetHandleId(monsterUnit))
        if (walkWatch) {
            walkWatch.stop()
            this.walkWatches.delete(GetHandleId(monsterUnit))
        }

        UnitRemoveAbility(monsterUnit, FourCC('Aloc'))
        this.simpleUnitRecycler.removeUnit(monsterUnit)
        unregisterSpawnedMonster(monsterUnit)
        unregisterSpawnedUnitFromChunks(monsterUnit)

        const timer = MonsterSpawn.anyUnit2TimedUnspawnTimer.get(GetHandleId(monsterUnit))
        if (timer) {
            MonsterSpawn.anyTimedUnspawnTimerId2Unit.delete(GetHandleId(timer))
            MonsterSpawn.anyUnit2TimedUnspawnTimer.delete(GetHandleId(monsterUnit))
            DestroyTimer(timer)
        }
        MonsterSpawn.anyMonsterUnitId2MonsterSpawn.delete(GetHandleId(monsterUnit))

        const moveOrder = MonsterSpawn.anyMonsterUnitId2MoveOrder.get(GetHandleId(monsterUnit))
        if (moveOrder) {
            moveOrder.destroy()
            MonsterSpawn.anyMonsterUnitId2MoveOrder.delete(GetHandleId(monsterUnit))
        }
    }

    deactivate = () => {
        this._active = false
        this.stopSpawning()

        if (this.monsters) {
            this.removeAllMonsterUnits()
            DestroyGroup(this.monsters)
            delete this.monsters
        }
    }

    activate = () => {
        this._active = true
        this.monsters = Natives.UCreateGroup()

        this.paused || this.startSpawning()
    }

    /** Its first monsters after its initial delay, then 1 / frequency seconds apart */
    private startSpawning() {
        this.initialDelayTimer = createTimer(this.initialDelay, false, () => {
            this.initialDelayTimer?.pause().destroy()
            this.initialDelayTimer = undefined

            this.startSpawnTrigger()
        })
    }

    private startSpawnTrigger() {
        this.tSpawn = CreateTrigger()
        MonsterSpawn.anyTrigId2MonsterSpawn.set(GetHandleId(this.tSpawn), this)
        TriggerRegisterTimerEvent(this.tSpawn, 1 / this.frequency, true)
        TriggerAddAction(this.tSpawn, MonsterSpawn_Actions)

        // Additionally launch very now
        TriggerExecute(this.tSpawn)
    }

    private stopSpawnTrigger() {
        if (this.tSpawn) {
            MonsterSpawn.anyTrigId2MonsterSpawn.delete(GetHandleId(this.tSpawn))
            DestroyTrigger(this.tSpawn)
            delete this.tSpawn
        }
    }

    private stopSpawning() {
        this.initialDelayTimer?.pause().destroy()
        this.initialDelayTimer = undefined

        this.stopSpawnTrigger()
    }

    private removeAllMonsterUnits() {
        this.monsters &&
            ForGroup(this.monsters, () => {
                this.removeMonsterUnit(Natives.UGetEnumUnit())
            })
    }

    isActive = () => {
        return this._active
    }

    isPaused = () => {
        return this.paused
    }

    /**
     * No more monsters made, those walking going on to the end of their walk - or removed at once if asked. Kept
     * until resumed or its level starts again.
     */
    pause = (removeMonsters = false) => {
        this.paused = true
        this.stopSpawning()
        removeMonsters && this.removeAllMonsterUnits()
    }

    /** Making monsters again as at its level's start, after its initial delay */
    resume = () => {
        if (!this.paused) {
            return
        }

        this.paused = false
        this._active && this.startSpawning()
    }

    getEvents = () => this.events

    addEvent = (
        condition: ToggleEventCondition,
        action: MonsterSpawnEventAction,
        actionDelay?: number,
        periodicInterval?: ToggleEventPeriodicInterval,
        duration?: number,
        resetDelay?: number
    ): MonsterSpawnEvent =>
        this.events.new(this, condition, action, actionDelay, periodicInterval, duration, resetDelay)

    removeEvent = (eventId: number): boolean => this.events.destroyOne(eventId)

    /** Registered once every level is loaded: registerLoadedMonsterSpawnEvents */
    loadEventsFromJson = (eventsJson: { [x: string]: any }[]) => {
        this.events.newFromJson(this, eventsJson)
    }

    /** Its events' cycles cancelled as it stops with its level: none goes on pausing or resuming it after */
    stopEvents = () => {
        this.events.stopAll()
    }

    /** Paused or not as it is to be at each start of its level, before it is activated */
    resetPause = () => {
        this.paused = this.pausedByDefault
    }

    destroy = () => {
        this.deactivate()
        this.events.destroy()
        this.level && this.level.monsterSpawns.removeMonsterSpawn(this.id)
        this.simpleUnitRecycler.destroy()
        this.mecRegion?.destroy()

        for (const [_, hideRegion] of pairs(this.hideRegions)) {
            hideRegion.destroy()
        }
        MemoryHandler.destroyArray(this.hideRegions)
    }

    createMob = (startAndEndPoints: StartAndEndPoints) => {
        const spawnAngle = Rad2Deg(
            Math.atan2(
                startAndEndPoints.endY - startAndEndPoints.startY,
                startAndEndPoints.endX - startAndEndPoints.startX
            )
        )

        // hook onBeforeCreateMonsterUnit
        const hookArray = CombineHooks(
            this.level?.monsters.hooks_onBeforeCreateMonsterUnit,
            hooks.hooks_onBeforeCreateMonsterUnit
        )

        let forceUnitTypeId = 0
        if (!!hookArray) {
            let quit = false

            for (const hook of hookArray) {
                const unitData = MemoryHandler.getEmptyObject<{ mt: MonsterType }>()
                unitData.mt = this.mt
                const output = hook.execute(unitData)
                MemoryHandler.destroyObject(unitData)

                if (output === false) {
                    quit = true
                } else if (output && output.unitTypeId) {
                    forceUnitTypeId = output.unitTypeId
                }
            }

            if (quit) {
                MemoryHandler.destroyArray(hookArray)
                return
            }
        }
        MemoryHandler.destroyArray(hookArray)

        let monster = this.simpleUnitRecycler.getUnit()
        if (!monster) {
            if (forceUnitTypeId > 0) {
                Monster.forceUnitTypeIdForNextMonster = forceUnitTypeId
            }
            monster = NewImmobileMonster(
                this.mt,
                startAndEndPoints.startX - this.mt.getHitboxOffsetX(),
                startAndEndPoints.startY - this.mt.getHitboxOffsetY(),
                spawnAngle
            )
        } else {
            // todo the forceUnitTypeId should be taken into account and change the unit type of the existing unit without recreating it
            BlzSetUnitFacingEx(monster, spawnAngle)
            SetUnitPosition(
                monster,
                startAndEndPoints.startX - this.mt.getHitboxOffsetX(),
                startAndEndPoints.startY - this.mt.getHitboxOffsetY()
            )
            UnitAddAbility(monster, FourCC('Aloc'))
        }

        registerSpawnedMonster(monster, this.mt)
        if (this.monsters) {
            GroupAddUnit(this.monsters, monster)
            MonsterSpawn.anyMonsterUnitId2MonsterSpawn.set(GetHandleId(monster), this)
        }

        // the tag of its type, and its animation played at least once as it appears (-setMonsterAnimation): a spawned
        // unit walks by orders, never frozen
        onMonsterTypeUnitAppears(this.mt, monster, undefined, false)

        //hook after create unit
        const hookArray2 = CombineHooks(
            this.level?.monsters.hooks_onAfterCreateMonsterUnit,
            hooks.hooks_onAfterCreateMonsterUnit
        )

        if (!!hookArray2) {
            for (const hook of hookArray2) {
                const unitData = MemoryHandler.getEmptyObject<{ mt: MonsterType; u: unit }>()
                unitData.mt = this.mt
                unitData.u = monster
                hook.execute(unitData)
                MemoryHandler.destroyObject(unitData)
            }
        }

        MemoryHandler.destroyArray(hookArray2)

        return monster
    }

    addHideRegion(mecRegion: MECRegion) {
        mecRegion.setDefaultDebugLineColor(HIDE_REGION_DEBUG_COLOR)
        this.hideRegions[mecRegion.getId()] = mecRegion
        this.watchWalksAgain()
    }

    removeHideRegion(mecRegion: MECRegion, destroyRegion = true) {
        if (!this.hideRegions[mecRegion.getId()]) {
            return
        }

        delete this.hideRegions[mecRegion.getId()]

        if (destroyRegion) {
            mecRegion.destroy()
        } else {
            mecRegion.disable()
        }

        this.watchWalksAgain()
    }

    removeAllHideRegions(destroyRegions = true) {
        for (const [regionId, hideRegion] of pairs(this.hideRegions)) {
            this.removeHideRegion(hideRegion, destroyRegions)
            delete this.hideRegions[regionId]
        }
    }

    /**
     * Watches what the monster crosses on its way to (endX, endY): its zone's edge, unless a timed unspawn removes it,
     * its hide regions, and the ends of the parts of its walk, walkLength long
     */
    watchWalk(monsterUnit: unit, endX: number, endY: number, walkLength: number) {
        const nbSpeedParts = this.moveSpeeds.length > 1 ? this.moveSpeeds.length : 1
        const walkWatch = new SpawnWalkWatch(this)
        this.walkWatches.set(GetHandleId(monsterUnit), walkWatch)
        walkWatch.watch(
            monsterUnit,
            endX,
            endY,
            walkLength / nbSpeedParts,
            nbSpeedParts,
            this.getWatchedSpawnZone(),
            this.getHideRegionList(),
            this.mt.getHitboxOffsetX(),
            this.mt.getHitboxOffsetY()
        )
    }

    /** Its monsters watched again from where they stand: its hide regions changed */
    private watchWalksAgain() {
        if (!this.monsters) {
            return
        }

        const spawnZone = this.getWatchedSpawnZone()
        const hideRegions = this.getHideRegionList()

        // gathered first: watched again, one may be found out of its zone, and removed from the group
        const monsterUnits: unit[] = []
        ForGroup(this.monsters, () => {
            monsterUnits.push(Natives.UGetEnumUnit())
        })

        for (const monsterUnit of monsterUnits) {
            // shown first: a hide region it may have been hidden by is maybe gone, the ones it is in hide it again
            if (IsUnitHidden(monsterUnit)) {
                this.showWalkingMonster(monsterUnit)
            }
            this.walkWatches.get(GetHandleId(monsterUnit))?.watchAgain(spawnZone, hideRegions)
        }
    }

    private getWatchedSpawnZone() {
        return this.timedUnspawn === undefined ? this.mecRegion : undefined
    }

    private getHideRegionList() {
        const hideRegions: MECRegion[] = []
        for (const [_, hideRegion] of pairs(this.hideRegions)) {
            hideRegions.push(hideRegion)
        }
        return hideRegions
    }

    hideWalkingMonster(monsterUnit: unit) {
        ShowUnit(monsterUnit, false)
        UnitRemoveAbility(monsterUnit, FourCC('Aloc'))
    }

    /** Shown again inside its zone only: a monster of a timed unspawn walking past it stays hidden */
    showWalkingMonster(monsterUnit: unit) {
        if (this.mecRegion?.isUnitInRegion(monsterUnit)) {
            ShowUnit(monsterUnit, true)
            UnitAddAbility(monsterUnit, FourCC('Aloc'))
        }
    }

    onMonsterLeavingSpawnZone(monsterUnit: unit) {
        this.removeMonsterUnit(monsterUnit)
    }

    onMonsterEnteringSpeedPart(monsterUnit: unit, part: number) {
        SetUnitMoveSpeed(monsterUnit, this.speedOfPart(part))
    }

    debugHideRegions(enable: boolean) {
        for (const [_, hideRegion] of pairs(this.hideRegions)) {
            hideRegion.debugRects(enable)
        }
    }

    getMostLittleHideRegionAtPosition(x: number, y: number): MECRegion | null {
        let mostLittleHideRegion: MECRegion | null = null
        let mostLittleArea = -1

        for (const [_, hideRegion] of pairs(this.hideRegions)) {
            if (hideRegion.areCoordsInRegion(x, y)) {
                const area = hideRegion.getArea()
                if (mostLittleArea === -1 || area < mostLittleArea) {
                    mostLittleHideRegion = hideRegion
                    mostLittleArea = area
                }
            }
        }

        return mostLittleHideRegion
    }

    setLabel = (newLabel: string) => {
        this.label = newLabel
    }

    setMonsterType = (mt: MonsterType) => {
        this.mt = mt
        this.refreshUnits()
    }

    /**
     * At once if it is making monsters: paused, inactive or in its initial delay, it starts at that frequency when it
     * does. Its trigger used to be made again whatever it did, so a paused spawn started again.
     */
    setFrequence = (frequence: number) => {
        this.frequency = frequence

        if (this.tSpawn) {
            this.stopSpawnTrigger()
            this.startSpawnTrigger()
        }
    }

    setMonsterDirectionMode(mode: MonsterDirectionMode) {
        this.monsterDirectionMode = mode
    }

    getMonsterDirectionMode() {
        return this.monsterDirectionMode
    }

    toText = (detailled = false): string => {
        let text =
            udg_colorCode[Constants.RED] +
            this.label +
            udg_colorCode[Constants.GREY] +
            ' : monster(' +
            this.mt.label +
            ') zone(' +
            this.mecRegion?.toText(detailled) +
            ') freq(' +
            R2S(this.frequency) +
            ')'

        if (this.moveSpeeds.length > 0) {
            text = text + ' speeds(' + formatMoveSpeeds(this.moveSpeeds) + ')'
        }

        if (this.spawnAmount !== 1) {
            text = text + ' spawnAmount(' + this.spawnAmount + ')'
        }

        if (this.keepAliveForNextLevel) {
            text = text + ' keepAliveForNextLevel'
        }

        if (this.pausedByDefault) {
            text = text + ' pausedByDefault'
        }

        if (this._active && this.paused) {
            text = text + ' (paused)'
        }

        if (detailled) {
            text += '\n    '
            if (this.initialDelay !== 0) {
                text = text + ' initialDelay(' + R2S(this.initialDelay) + 's)'
            }
            if (this.timedUnspawn !== undefined) {
                text = text + ' unspawn(' + R2S(this.timedUnspawn) + 's)'
            }
            text += ' dirMode(' + this.monsterDirectionMode + ')'
            if (this.fixedSpawnOffset !== undefined) {
                text = text + ' fixedSpawnOffset(' + this.fixedSpawnOffset + ')'
            }
            if (this.spawnOffset !== 0) {
                text = text + ' spawnOffset(' + this.spawnOffset + ')'
            }
            if (this.fixedSpawnOffsetBounce) {
                text = text + ' boucing'
            }
            if (this.fixedSpawnOffsetMirrored) {
                text = text + ' mirroring'
            }
        }

        return text
    }

    displayForPlayer = (p: player, detailled = false) => {
        Text.P_timed(p, Constants.TERRAIN_DATA_DISPLAY_TIME, this.toText(detailled))
    }

    getFrequency = () => this.frequency

    getForcedDistance = () => this.forcedDistance
    setForcedDistance = (forcedDistance: number) => {
        this.forcedDistance = forcedDistance
    }
    getSpawnAmount = () => this.spawnAmount
    setSpawnAmount = (spawnAmount: number) => {
        this.spawnAmount = spawnAmount
    }

    getSpawnOffset = () => this.spawnOffset
    setSpawnOffset = (spawnOffset: number) => {
        this.spawnOffset = spawnOffset
    }

    getInitialDelay = () => this.initialDelay
    setInitialDelay = (initialDelay: number) => {
        this.initialDelay = initialDelay
    }

    getFixedSpawnOffset = () => this.fixedSpawnOffset
    setFixedSpawnOffset = (fixedSpawnOffset: FixedSpawnOffset) => {
        this.fixedSpawnOffset = fixedSpawnOffset
    }

    getKeepAliveForNextLevel = () => this.keepAliveForNextLevel
    setKeepAliveForNextLevel = (keepAliveForNextLevel: boolean) => {
        this.keepAliveForNextLevel = keepAliveForNextLevel
    }

    getPausedByDefault = () => this.pausedByDefault
    /** Paused or resumed at once too, for the maker to see it */
    setPausedByDefault = (pausedByDefault: boolean) => {
        this.pausedByDefault = pausedByDefault
        pausedByDefault ? this.pause() : this.resume()
    }

    getFixedSpawnOffsetBounce = () => this.fixedSpawnOffsetBounce
    setFixedSpawnOffsetBounce = (fixedSpawnOffsetBounce: boolean) => {
        this.fixedSpawnOffsetBounce = fixedSpawnOffsetBounce
    }

    getFixedSpawnOffsetMirrored = () => this.fixedSpawnOffsetMirrored
    setFixedSpawnOffsetMirrored = (fixedSpawnOffsetMirrored: boolean) => {
        this.fixedSpawnOffsetMirrored = fixedSpawnOffsetMirrored
    }

    getTimedUnspawn = () => this.timedUnspawn
    setTimedUnspawn = (timedUnspawn: number | undefined) => {
        this.timedUnspawn = timedUnspawn
        this.mecRegion?.setIsLeaveZoneEnabled(timedUnspawn === undefined)
        this._active && this.refresh()
    }

    getLastSpawnVal = () => {
        return this.lastSpawnVal
    }
    setLastSpawnVal = (lastSpawnVal: number) => {
        this.lastSpawnVal = lastSpawnVal
    }
    getBouncing = () => {
        return this.bouncing
    }
    setBouncing = (bouncing: boolean) => {
        this.bouncing = bouncing
    }
    getMirrored = () => {
        return this.mirrored
    }
    setMirrored = (mirrored: boolean) => {
        this.mirrored = mirrored
    }
    getSpawnIndex(): number {
        return this.spawnIndex
    }
    setSpawnIndex(value: number) {
        this.spawnIndex = value
    }

    getMoveSpeeds = () => this.moveSpeeds

    /** The factors its monsters walk at, one per equal part of their walk; empty for the speed of their type */
    setMoveSpeeds = (moveSpeeds: number[]) => {
        this.moveSpeeds = moveSpeeds
        // the ones walking were started with the previous ones
        this._active && this.refresh()
    }

    getMaxMoveSpeedFactor = () => {
        let max = 1
        for (const factor of this.moveSpeeds) {
            max = factor > max ? factor : max
        }
        return this.moveSpeeds.length > 0 ? max : 1
    }

    /** The speed of a part of the walk, its type's times its factor, within what the engine allows */
    private speedOfPart = (part: number) => {
        const speed = this.mt.getUnitMoveSpeed() * (this.moveSpeeds[part] ?? 1)
        return speed > Constants.MAX_MOVE_SPEED ? Constants.MAX_MOVE_SPEED : speed
    }

    /**
     * A monster setting off from start to end, at the speed of the first part of its walk - the speed of its type
     * without parts - set every time, a unit of the recycler keeping the one it last walked at. The length of the walk
     * its parts cut, returned.
     */
    startWalk = (monsterUnit: unit, startX: number, startY: number, endX: number, endY: number) => {
        SetUnitMoveSpeed(monsterUnit, this.speedOfPart(0))

        const deltaX = endX - startX
        const deltaY = endY - startY
        return SquareRoot(deltaX * deltaX + deltaY * deltaY)
    }

    refresh = () => {
        this.deactivate()
        this.simpleUnitRecycler.reinit()
        this.activate()
    }

    /**
     * Its units made again from its monster type: the ones on the map and the ones its recycler keeps. A unit handed
     * back is reused as it is, with the unit type, scale and speed it was made with - even across a level ended and
     * started again - so anything that changes them has to come through here.
     */
    refreshUnits = () => {
        if (this._active) {
            this.refresh()
        } else {
            this.simpleUnitRecycler.reinit()
        }
    }

    getActiveMonsterUnitNear = (x: number, y: number): unit | null => {
        if (!this.monsters) {
            return null
        }

        let foundUnit: unit | null = null
        ForGroup(this.monsters, () => {
            if (foundUnit) return

            const monsterUnit = Natives.UGetEnumUnit()
            if (IsUnitHidden(monsterUnit)) return

            // where its model is seen, so that clicking it picks it: a hitbox offset moves it off its unit
            const center = hitboxCenter(monsterUnit, this.mt.getHitboxOffsetX(), this.mt.getHitboxOffsetY())
            const xMob = center.x
            const yMob = center.y

            if (RAbsBJ(x - xMob) < MONSTER_NEAR_DIFF_MAX && RAbsBJ(y - yMob) < MONSTER_NEAR_DIFF_MAX) {
                foundUnit = monsterUnit
            }
        })

        return foundUnit
    }

    toJson = () => {
        const output = MemoryHandler.getEmptyObject<any>()

        output['label'] = this.label
        output['monsterTypeLabel'] = this.mt.label
        output['mecRegion'] = this.mecRegion?.toJson()
        output['frequency'] = this.frequency
        output['spawnAmount'] = this.spawnAmount
        output['initialDelay'] = this.initialDelay
        output['timedUnspawn'] = this.timedUnspawn
        output['monsterDirectionMode'] = this.monsterDirectionMode
        output['fixedSpawnOffset'] = this.fixedSpawnOffset
        output['spawnOffset'] = this.spawnOffset
        output['fixedSpawnOffsetBounce'] = this.fixedSpawnOffsetBounce
        output['keepAliveForNextLevel'] = this.keepAliveForNextLevel
        output['pausedByDefault'] = this.pausedByDefault
        output['fixedSpawnOffsetMirrored'] = this.fixedSpawnOffsetMirrored
        if (this.moveSpeeds.length > 0) {
            output['moveSpeeds'] = this.moveSpeeds
        }

        const hideRegionsJson: any = []
        for (const [_, hideRegion] of pairs(this.hideRegions)) {
            arrayPush(hideRegionsJson, hideRegion.toJson())
        }
        output['hideRegions'] = hideRegionsJson
        output['events'] = this.events.toJson()

        return output
    }
}
