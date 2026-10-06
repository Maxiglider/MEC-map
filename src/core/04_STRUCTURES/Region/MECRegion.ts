import { globals } from '../../../../globals'
import { IDestroyable, MemoryHandler } from '../../../Utils/MemoryHandler'
import { emptyOject } from '../../01_libraries/Basic_functions'
import { Constants } from '../../01_libraries/Constants'
import { DefineDrawLineType, DrawLine, setLineAlpha } from '../../01_libraries/Draw_lines'
import type { MonsterSpawn } from '../MonsterSpawn/MonsterSpawn'

export const OFFSET_FOR_START_LINE_NOT_SPAWNED_MONSTERS_TO_BE_CONSIDERED_OUT = 4
export const END_POINT_OFFSET_AFTER_END_OF_REGION = 200 // to be sure the monster ends their movement out of the region and doesn't reach the end point

export type StartAndEndPoints = {
    startX: number
    startY: number
    endX: number
    endY: number
    ephemeral: boolean
}

const WATCH_TIMER_PERIOD = 0.05

/**
 * The time the watch of every region takes, summed while enabled (-debugWaypointWatchBench). Read from os.clock,
 * each machine its own: displayed only, never deciding anything.
 */
export const regionWatchTiming = { enabled: false, seconds: 0, ticks: 0 }

const WatchForEventsTimerCallback = () => {
    const start = regionWatchTiming.enabled ? os.clock() : 0

    for (const [_, mecRegion] of pairs(MECRegion.allMecRegions)) {
        mecRegion.watchForEventsTimerCallback()
    }

    if (regionWatchTiming.enabled) {
        regionWatchTiming.seconds += os.clock() - start
        regionWatchTiming.ticks++
    }
}

// One single timer for all MECRegions for optimization, instead of one timer per MECRegion
export const init_MECRegions = () => {
    TimerStart(CreateTimer(), WATCH_TIMER_PERIOD, true, WatchForEventsTimerCallback)
}

/**
 * Where the last segment given to getSegmentInsideInterval is inside its region, as fractions of it from its start:
 * written over by each call, read right after it.
 */
export const segmentInsideInterval = { tIn: 0, tOut: 0 }

export abstract class MECRegion {
    private static lastId = -1

    static allMecRegions: { [x: number]: MECRegion } = {}

    private id: number
    private watchForEventsEnabled = false
    /**
     * The watched units, keyed by the order they started being watched in: that key decides the
     * order they are walked in, and so the order their callbacks fire. Every machine goes through
     * that order alike, unlike handle ids, which Lua recycles on each machine at its own pace.
     */
    private watchedUnits: { [watchSequence: number]: unit } = MemoryHandler.getEmptyObject()
    /** Where each watched unit sits in watchedUnits, by handle id: looked up on this machine, never walked */
    private watchSequenceByHandleId: { [handleId: number]: number } = MemoryHandler.getEmptyObject()
    private lastWatchSequence = 0
    private unitsConsideredInRegion: { [x: number]: unit } = MemoryHandler.getEmptyObject()

    private unitEntersCallbacks: { [x: number]: (unit: unit) => void } = MemoryHandler.getEmptyObject()
    private unitLeavesCallbacks: { [x: number]: (unit: unit) => void } = MemoryHandler.getEmptyObject()

    private lastUnitEntersOrLeavesCallbackId: number = 0

    private currentlyDebugging = false
    /**
     * Whether its debug lines are hidden on this machine: a local value, which only says how they are drawn - they
     * are made and destroyed on every machine alike
     */
    private isDebugHiddenLocally = false
    /** Whether this machine's player asked to see them at all, for lines made for some players only: local too */
    private isDebugShownLocally = true
    protected debugLightnings: lightning[] = MemoryHandler.getEmptyArray<lightning>()
    protected debugEffects: effect[] = MemoryHandler.getEmptyArray<effect>()

    protected withEnterAndLeaveZone = false
    protected isLeaveZoneEnabled = true

    private defaultDebugLineColor = 'yellow'
    private defaultDebugLineWidth = 2

    protected constructor() {
        this.id = ++MECRegion.lastId
        MECRegion.allMecRegions[this.id] = this
    }

    abstract areCoordsInRegion(x: number, y: number): boolean

    /**
     * Whether the segment from (x1, y1) to (x2, y2) goes through the region, and if so where, into
     * segmentInsideInterval. Every region is convex, so what of a segment is inside is a single stretch.
     */
    abstract getSegmentInsideInterval(x1: number, y1: number, x2: number, y2: number): boolean

    isUnitInRegion(unit: unit): boolean {
        return this.areCoordsInRegion(GetUnitX(unit), GetUnitY(unit))
    }

    enableWatchUnits(enabled: boolean): void {
        if (enabled === this.watchForEventsEnabled) {
            return
        }
        this.watchForEventsEnabled = enabled
    }

    watchForEventsTimerCallback() {
        if (!this.watchForEventsEnabled) {
            return
        }

        for (const [_, unit] of pairs(this.watchedUnits)) {
            this.watchForEventsOneUnit(unit)
        }
    }

    watchForEventsOneUnit(unit: unit): void {
        const unitId = GetHandleId(unit)
        const wasInRegion = this.unitsConsideredInRegion[unitId] !== undefined
        const isInRegion = this.isUnitInRegion(unit)

        if (wasInRegion !== isInRegion) {
            if (isInRegion) {
                this.unitsConsideredInRegion[unitId] = unit
                for (const [_, callback] of pairs(this.unitEntersCallbacks)) {
                    callback(unit)
                }
            } else {
                delete this.unitsConsideredInRegion[unitId]
                for (const [_, callback] of pairs(this.unitLeavesCallbacks)) {
                    callback(unit)
                }
            }
        }
    }

    /**
     * Registers a callback to be called when a unit enters the region.
     * @param callback
     * @returns callbackId
     */
    onUnitEnters(callback: (this: any, unit: unit) => void): number {
        const callbackId = ++this.lastUnitEntersOrLeavesCallbackId
        this.unitEntersCallbacks[callbackId] = callback
        return callbackId
    }

    /**
     * Registers a callback to be called when a unit leaves the region.
     * @param callback
     * @returns callbackId
     */
    onUnitLeaves(callback: (this: any, unit: unit) => void): number {
        const callbackId = ++this.lastUnitEntersOrLeavesCallbackId
        this.unitLeavesCallbacks[callbackId] = callback
        return callbackId
    }

    unregisterCallback(callbackId: number): void {
        delete this.unitEntersCallbacks[callbackId]
        delete this.unitLeavesCallbacks[callbackId]
    }

    /**
     * Reimplement in children if needed
     */
    generateDebugLightnings(): lightning[] {
        return this.debugLightnings
    }

    /**
     * Reimplement in children if needed
     */
    generateDebugEffects(): effect[] {
        return this.debugEffects
    }

    // Default: a small "+" at the center. Reimplement in children that have a natural set of corners (e.g.
    // HorizontalRectangleRegion overrides this to draw an X corner-to-corner instead).
    protected generateDebugCross(): void {
        const centerX = this.getCenterX()
        const centerY = this.getCenterY()
        const armLength = Constants.LARGEUR_CASE / 4

        const horizontal = DrawLine(centerX - armLength, centerY, centerX + armLength, centerY)
        if (horizontal) {
            this.debugLightnings.push(horizontal)
        }

        const vertical = DrawLine(centerX, centerY - armLength, centerX, centerY + armLength)
        if (vertical) {
            this.debugLightnings.push(vertical)
        }
    }

    // withCenterCross is opt-in (default off) and, for now, only ever passed by displayTerrainSaveDetail -
    // other debugRects() callers elsewhere in the codebase are unaffected.
    debugRects(enable: boolean, withCenterCross = false): void {
        if (enable === this.currentlyDebugging) {
            return
        }
        this.currentlyDebugging = enable

        if (enable) {
            this.defineDebugLineType()
            this.generateDebugLightnings()
            this.generateDebugEffects()
            ;(this.isDebugHiddenLocally || !this.isDebugShownLocally) && this.applyDebugVisibility()

            if (withCenterCross) {
                this.generateDebugCross()
            }
        } else {
            for (const lightning of this.debugLightnings) {
                DestroyLightning(lightning)
            }
            this.debugLightnings.length = 0

            for (const effect of this.debugEffects) {
                BlzSetSpecialEffectScale(effect, 0) // hide it because an effect doesn't visually instanstly disappear on destroy
                DestroyEffect(effect)
            }
            this.debugEffects.length = 0
        }
    }

    watchUnit(unit: unit, initiallyIn = false): void {
        const handleId = GetHandleId(unit)
        let watchSequence = this.watchSequenceByHandleId[handleId]

        if (watchSequence === undefined) {
            this.lastWatchSequence++
            watchSequence = this.lastWatchSequence
            this.watchSequenceByHandleId[handleId] = watchSequence
        }

        this.watchedUnits[watchSequence] = unit
        if (initiallyIn) {
            this.unitsConsideredInRegion[GetHandleId(unit)] = unit
        }
        this.watchForEventsOneUnit(unit)
    }

    /**
     * Forgets whether a watched unit was inside: the next check sees it enter if it is inside then. For a region
     * moved onto a unit already there, which would otherwise never see it enter.
     */
    forgetUnitPresence(unit: unit): void {
        delete this.unitsConsideredInRegion[GetHandleId(unit)]
    }

    unwatchUnit(unit: unit): void {
        const unitId = GetHandleId(unit)
        const watchSequence = this.watchSequenceByHandleId[unitId]

        if (watchSequence !== undefined) {
            delete this.watchedUnits[watchSequence]
            delete this.watchSequenceByHandleId[unitId]
        }

        delete this.unitsConsideredInRegion[unitId]
    }

    protected defineDebugLineTypeForStart() {
        if (this.withEnterAndLeaveZone) {
            DefineDrawLineType('red', 4)
        } else {
            this.defineDebugLineType()
        }
    }

    protected defineDebugLineTypeForEnd() {
        if (this.withEnterAndLeaveZone) {
            DefineDrawLineType('blue', 2)
        } else {
            this.defineDebugLineType()
        }
    }

    protected defineDebugLineType() {
        DefineDrawLineType(this.defaultDebugLineColor, this.defaultDebugLineWidth)
    }

    isWithEnterAndLeaveZone() {
        return this.withEnterAndLeaveZone
    }

    setWithEnterAndLeaveZone(withEnterAndLeaveZone: boolean): void {
        if (withEnterAndLeaveZone === this.withEnterAndLeaveZone) {
            return
        }

        this.withEnterAndLeaveZone = withEnterAndLeaveZone
        this.refreshDebuggingRects()
    }

    disable() {
        this.enableWatchUnits(false)
        this.debugRects(false)

        emptyOject(this.watchedUnits)
        emptyOject(this.watchSequenceByHandleId)
        this.lastWatchSequence = 0
        emptyOject(this.unitsConsideredInRegion)
        emptyOject(this.unitEntersCallbacks)
        emptyOject(this.unitLeavesCallbacks)
    }

    destroy(): void {
        this.disable()

        MemoryHandler.destroyArray(this.debugLightnings)
        MemoryHandler.destroyArray(this.debugEffects)

        MemoryHandler.destroyObject(this.watchedUnits)
        MemoryHandler.destroyObject(this.watchSequenceByHandleId)
        MemoryHandler.destroyObject(this.unitsConsideredInRegion)
        MemoryHandler.destroyObject(this.unitEntersCallbacks)
        MemoryHandler.destroyObject(this.unitLeavesCallbacks)

        delete MECRegion.allMecRegions[this.id]
    }

    generateStartAndEndPoints(monsterSpawn?: MonsterSpawn): StartAndEndPoints & IDestroyable {
        throw new Error('generateStartAndEndPoints method not implemented for this region type')
    }

    refreshDebuggingRects(): void {
        if (this.currentlyDebugging) {
            this.debugRects(false)
            this.debugRects(true)
        }
    }

    setIsLeaveZoneEnabled(enabled: boolean): void {
        if (enabled === this.isLeaveZoneEnabled) {
            return
        }

        this.isLeaveZoneEnabled = enabled
        this.refreshDebuggingRects()
    }

    setDefaultDebugLineColor(color: string): void {
        this.defaultDebugLineColor = color
        this.refreshDebuggingRects()
    }

    getDefaultDebugLineWidth(): number {
        return this.defaultDebugLineWidth
    }

    /** Hides its debug lines on the machine of that player only, or shows them again there */
    setDebugHiddenForPlayer(p: player, hidden: boolean): void {
        if (GetLocalPlayer() !== p) {
            return
        }
        this.isDebugHiddenLocally = hidden
        this.applyDebugVisibility()
    }

    /**
     * Whether its debug lines are seen on this machine, told by every machine with its own answer: lines that only
     * some players asked for are made on every machine, and seen through on the others
     */
    setDebugShownLocally(shown: boolean): void {
        this.isDebugShownLocally = shown
        this.applyDebugVisibility()
    }

    /** Local: draws nothing of the game, a lightning being as solid seen through as not */
    private applyDebugVisibility() {
        const alpha = this.isDebugHiddenLocally || !this.isDebugShownLocally ? 0 : 1
        for (const lightning of this.debugLightnings) {
            setLineAlpha(lightning, alpha)
        }
    }

    setDefaultDebugLineWidth(width: number): void {
        this.defaultDebugLineWidth = width
        this.refreshDebuggingRects()
    }

    getId(): number {
        return this.id
    }

    abstract getArea(): number

    // Surface in tiles (integer). Not every region shape has a clean tile-grid reading - defaults to 0
    // ("not available" for this region type) unless overridden by a subclass.
    getSurface(): number {
        return 0
    }

    // Percentage of the whole map's surface this region covers, rounded to one digit after the comma.
    // Derived from getSurface(), so only that needs overriding per-shape, not this one.
    getSurfacePercent(): number {
        const mapWidthTiles = Math.floor((globals.MAP_MAX_X - globals.MAP_MIN_X) / Constants.LARGEUR_CASE) + 1
        const mapHeightTiles = Math.floor((globals.MAP_MAX_Y - globals.MAP_MIN_Y) / Constants.LARGEUR_CASE) + 1
        const totalMapTiles = mapWidthTiles * mapHeightTiles

        if (totalMapTiles === 0) {
            return 0
        }

        return Math.round((this.getSurface() / totalMapTiles) * 1000) / 10
    }

    abstract getCenterX(): number

    abstract getCenterY(): number

    toJson() {
        const output = MemoryHandler.getEmptyObject<any>()
        output.type = this.constructor.name
        return output
    }

    toText(detailled = false): string {
        return this.constructor.name
    }
}
