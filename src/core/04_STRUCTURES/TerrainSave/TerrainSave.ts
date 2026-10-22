import { MemoryHandler } from 'Utils/MemoryHandler'
import { Constants } from 'core/01_libraries/Constants'
import { getUdgTerrainSaves, getUdgTerrainTypes, globals } from '../../../../globals'
import { Ascii2String } from '../../01_libraries/Ascii'
import { I2CustomBase64String } from '../../01_libraries/Functions_on_numbers'
import { decodeTerrainTiles, encodeTerrainTiles, isShortenedTerrainTiles } from '../../01_libraries/TerrainTilesString'
import { ChangeTerrainType } from '../../07_TRIGGERS/Modify_terrain_Functions/Modify_terrain_functions'
import { TerrainTypeMax } from '../../07_TRIGGERS/Modify_terrain_Functions/Terrain_type_max'
import { smicLog } from '../../07_TRIGGERS/Save_map_in_gamecache/smicLog'
import type { Level } from '../Level/Level'
import { HorizontalRectangleRegion } from '../Region/HorizontalRectangleRegion'
import { getBurningTileOriginal } from '../TerrainType/TerrainBurn/BurningTiles'
import { refreshTerrainBurnsOfActiveLevels } from '../TerrainType/TerrainBurn/LevelTerrainBurns'
import type { TerrainType } from '../TerrainType/TerrainType'
import { backupWholeMapTerrain } from './GlobalTerrainBackups'
import type {
    TerrainSaveEvent,
    TerrainSaveEventAction,
    TerrainSaveEventCondition,
    TerrainSaveEventOnLvlEnd,
    TerrainSaveEventPeriodicInterval,
} from './TerrainSaveEvent'
import { TerrainSaveEventArray } from './TerrainSaveEventArray'
import { onTerrainSaveApplied, onTerrainSaveRemoved, onTerrainSaveUnapplied } from './TerrainSaveMinimaps'

type Bounds = { minX: number; maxX: number; minY: number; maxY: number }

/** The most terrain save backups kept per terrain save, the oldest dropped first */
const MAX_TERRAIN_SAVE_BACKUPS = 20

export class TerrainSave {
    private label: string
    private level: Level | null
    private zone: HorizontalRectangleRegion | null

    private capturedTerrain: TerrainType[] = []
    private originX = 0
    private originY = 0
    private width = 0
    private height = 0

    /**
     * capturedTerrain as toJson writes it, shortened, with the terrain types its characters index: written again as it
     * is until the terrain is captured again, instead of encoding every tile at each -smic. Given by the game data, or
     * by the first toJson.
     */
    private capturedTerrainJsonCache: { capturedTerrain: string; terrainTypes: TerrainType[] } | undefined = undefined

    private previousTerrain: TerrainType[] | null = null
    private applied = false

    private events: TerrainSaveEventArray = new TerrainSaveEventArray()

    /**
     * The terrains captured before, the most recent first, one more each time the terrain is captured again: session
     * only, not written by -smic. Each one is a TerrainSave of its own, kept out of the terrain saves array, which
     * -loadTerrain <label> b<backupNumber> applies.
     */
    private terrainSaveBackups: TerrainSave[] = []

    /**
     * The minimap mec-smic-loader made for it, shown while it is applied over the whole map (see TerrainSaveMinimaps):
     * named once, from the label it had when the game data was loaded - renamed, it keeps it; made in the game, it has
     * none until it goes through mec-smic-loader
     */
    private minimapPath: string | undefined = undefined

    constructor(label: string, level: Level | null, zone: HorizontalRectangleRegion | null) {
        this.label = label
        this.level = level
        this.zone = zone
    }

    getLabel = (): string => this.label
    // false if newLabel is already used at this TerrainSave's own (label, level) scope by a different save.
    setLabel = (newLabel: string): boolean => {
        if (!getUdgTerrainSaves().canAssignLevel(newLabel, this.level, this)) {
            return false
        }

        this.label = newLabel
        return true
    }

    getLevel = (): Level | null => this.level
    setLevel = (newLevel: Level | null): boolean => {
        if (!getUdgTerrainSaves().canAssignLevel(this.label, newLevel, this)) {
            return false
        }

        this.level = newLevel
        return true
    }

    getZone = (): HorizontalRectangleRegion | null => this.zone

    // Only swaps the reference - does not destroy the old zone. Callers that redraw a zone (updateTerrainSave)
    // need to keep the old one alive until captureTerrain() over the new one succeeds, so they can revert
    // (setZone back to it) without a dangling reference if the capture fails.
    setZone = (newZone: HorizontalRectangleRegion | null) => {
        this.zone = newZone
    }

    isWholeMap = (): boolean => this.zone === null

    isApplied = (): boolean => this.applied

    // From the captured grid, not the zone: a backup of a terrain save has none, whatever it covers
    private coversWholeMap = (): boolean =>
        this.originX === globals.MAP_MIN_X &&
        this.originY === globals.MAP_MIN_Y &&
        this.width === Math.floor((globals.MAP_MAX_X - globals.MAP_MIN_X) / Constants.LARGEUR_CASE) + 1 &&
        this.height === Math.floor((globals.MAP_MAX_Y - globals.MAP_MIN_Y) / Constants.LARGEUR_CASE) + 1

    getMinimapPath = () => this.minimapPath

    setMinimapPath = (minimapPath: string | undefined) => {
        this.minimapPath = minimapPath
    }

    getEvents = (): TerrainSaveEventArray => this.events

    /** The backup number backupNumber, from 1 for the most recent, or undefined */
    getBackup = (backupNumber: number): TerrainSave | undefined => this.terrainSaveBackups[backupNumber - 1]

    getNbBackups = (): number => this.terrainSaveBackups.length

    // The terrain as captured until now, as a TerrainSave of its own: the captured terrain arrays are never changed
    // in place, only replaced, so they are shared, not copied
    private makeBackup = (): TerrainSave => {
        const backup = new TerrainSave(this.label, this.level, null)
        backup.originX = this.originX
        backup.originY = this.originY
        backup.width = this.width
        backup.height = this.height
        backup.capturedTerrain = this.capturedTerrain
        backup.capturedTerrainJsonCache = this.capturedTerrainJsonCache
        return backup
    }

    private addBackup = (backup: TerrainSave) => {
        const newBackups: TerrainSave[] = [backup]
        for (let i = 0; i < this.terrainSaveBackups.length; i++) {
            if (newBackups.length < MAX_TERRAIN_SAVE_BACKUPS) {
                newBackups.push(this.terrainSaveBackups[i])
            } else {
                this.terrainSaveBackups[i].destroy()
            }
        }
        this.terrainSaveBackups = newBackups
    }

    addEvent = (
        condition: TerrainSaveEventCondition,
        action: TerrainSaveEventAction,
        actionDelay?: number,
        periodicInterval?: TerrainSaveEventPeriodicInterval,
        duration?: number,
        onLvlEnd?: TerrainSaveEventOnLvlEnd,
        resetDelay?: number
    ): TerrainSaveEvent =>
        this.events.new(this, condition, action, actionDelay, periodicInterval, duration, onLvlEnd, true, resetDelay)

    removeEvent = (eventId: number): boolean => this.events.destroyOne(eventId)

    private getBounds(): Bounds {
        if (this.zone) {
            // The zone's own minX/maxX/minY/maxY are true tile edges (see MakeTerrainSaveZoneBase), so
            // they always exactly edge the tiles they cover - but the capture loop below (like every other
            // tile-grid sample point in this codebase, e.g. MAP_MIN_X/MAP_MAX_X below) expects tile
            // *centers*. Shift each edge inward by half a tile to get back to that convention.
            const half = Constants.LARGEUR_CASE / 2
            return {
                minX: this.zone.getMinX() + half,
                maxX: this.zone.getMaxX() - half,
                minY: this.zone.getMinY() + half,
                maxY: this.zone.getMaxY() - half,
            }
        }

        return {
            minX: globals.MAP_MIN_X,
            maxX: globals.MAP_MAX_X,
            minY: globals.MAP_MIN_Y,
            maxY: globals.MAP_MAX_Y,
        }
    }

    // Walks the already-captured (originX, originY, width, height) grid - not the live zone/whole-map bounds,
    // so it stays valid for apply()/unapply() even if the zone was destroyed/changed since capture.
    private forEachTile(cb: (x: number, y: number, index: number) => void) {
        let index = 0
        for (let row = 0; row < this.height; row++) {
            const y = this.originY + row * Constants.LARGEUR_CASE
            for (let col = 0; col < this.width; col++) {
                const x = this.originX + col * Constants.LARGEUR_CASE
                cb(x, y, index)
                index++
            }
        }
    }

    /** The terrain applying the save paints, tile by tile, at tile centres */
    forEachCapturedTerrain = (cb: (x: number, y: number, terrainType: TerrainType) => void) => {
        this.forEachTile((x, y, index) => {
            const terrainType = this.capturedTerrain[index]
            terrainType !== undefined && cb(x, y, terrainType)
        })
    }

    /** The terrain unapplying the save paints back, tile by tile: none while it is not applied */
    forEachPreviousTerrain = (cb: (x: number, y: number, terrainType: TerrainType) => void) => {
        const previousTerrain = this.previousTerrain

        if (!this.applied || !previousTerrain) {
            return
        }

        this.forEachTile((x, y, index) => {
            const terrainType = previousTerrain[index]
            terrainType !== undefined && cb(x, y, terrainType)
        })
    }

    captureTerrain = () => {
        const bounds = this.getBounds()

        const newOriginX = bounds.minX
        const newOriginY = bounds.minY
        const newWidth = Math.floor((bounds.maxX - bounds.minX) / Constants.LARGEUR_CASE) + 1
        const newHeight = Math.floor((bounds.maxY - bounds.minY) / Constants.LARGEUR_CASE) + 1

        const newCapturedTerrain: TerrainType[] = []

        let index = 0
        for (let row = 0; row < newHeight; row++) {
            const y = newOriginY + row * Constants.LARGEUR_CASE
            for (let col = 0; col < newWidth; col++) {
                const x = newOriginX + col * Constants.LARGEUR_CASE

                // a burning tile is captured as the slide it really is: the fire is not part of the map
                const burningTileOriginal = getBurningTileOriginal(x, y)
                const terrainType =
                    burningTileOriginal !== undefined
                        ? getUdgTerrainTypes().getByTerrainTypeId(burningTileOriginal)
                        : getUdgTerrainTypes().getTerrainType(x, y)
                if (terrainType === null) {
                    throw `TerrainSave: captureTerrain: no TerrainType found at (${x}, ${y})`
                }

                newCapturedTerrain[index] = terrainType
                index++
            }
        }

        // captured again, not created: the terrain captured until now kept as the most recent backup
        if (this.width > 0) {
            this.addBackup(this.makeBackup())
        }

        this.originX = newOriginX
        this.originY = newOriginY
        this.width = newWidth
        this.height = newHeight
        this.capturedTerrain = newCapturedTerrain
        this.capturedTerrainJsonCache = undefined
    }

    apply = (): boolean => {
        this.coversWholeMap() && backupWholeMapTerrain()

        if (!this.applied) {
            const newPreviousTerrain: TerrainType[] = []
            this.forEachTile((x, y, index) => {
                // a burning tile is kept as the slide it really is, or unloading would paint the fire for good
                const burningTileOriginal = getBurningTileOriginal(x, y)
                const terrainType =
                    burningTileOriginal !== undefined
                        ? getUdgTerrainTypes().getByTerrainTypeId(burningTileOriginal)
                        : getUdgTerrainTypes().getTerrainType(x, y)
                if (terrainType !== null) {
                    newPreviousTerrain[index] = terrainType
                }
            })
            this.previousTerrain = newPreviousTerrain
        }

        this.forEachTile((x, y, index) => {
            const terrainType = this.capturedTerrain[index]
            if (terrainType !== undefined) {
                ChangeTerrainType(x, y, terrainType.getTerrainTypeId())
            }
        })

        this.applied = true
        refreshTerrainBurnsOfActiveLevels()
        onTerrainSaveApplied(this)
        return true
    }

    unapply = (): boolean => {
        if (!this.applied || !this.previousTerrain) {
            return false
        }

        this.coversWholeMap() && backupWholeMapTerrain()

        const previousTerrain = this.previousTerrain
        this.forEachTile((x, y, index) => {
            const terrainType = previousTerrain[index]
            if (terrainType !== undefined) {
                ChangeTerrainType(x, y, terrainType.getTerrainTypeId())
            }
        })

        this.applied = false
        this.previousTerrain = null
        refreshTerrainBurnsOfActiveLevels()
        onTerrainSaveUnapplied(this)
        return true
    }

    // Used by TerrainSaveArray.newFromJson to restore a saved grid without reading live terrain.
    // capturedTerrain is either the current format, one custom base64 character per tile indexing terrainsUsed,
    // shortened by encodeTerrainTiles or not (see toJson() below), or the legacy one, an array of one ASCII-string encoded terrain type id per tile (e.g. "Nsnw").
    // Both go through TerrainTypeMax's tables here (like TerrainTypeArray.newFromJson does), not a raw numeric id,
    // since raw ids aren't guaranteed stable across a terrain-type catalog reload.
    loadCapturedTerrainFromJson = (
        originX: number,
        originY: number,
        width: number,
        height: number,
        capturedTerrain: string | string[],
        terrainsUsed: string[] | undefined
    ) => {
        const newCapturedTerrain: TerrainType[] = []
        let newCapturedTerrainJsonCache: typeof this.capturedTerrainJsonCache = undefined

        const getTerrainTypeFromAsciiString = (terrainTypeAsciiString: string): TerrainType => {
            const terrainTypeId = TerrainTypeMax.TerrainTypeAsciiString2TerrainTypeId(terrainTypeAsciiString)
            const terrainType = getUdgTerrainTypes().getByTerrainTypeId(terrainTypeId)
            if (terrainType === null) {
                throw `TerrainSave: loadCapturedTerrainFromJson: unknown terrainTypeId "${terrainTypeAsciiString}"`
            }
            return terrainType
        }

        if (typeof capturedTerrain === 'string') {
            if (!terrainsUsed) {
                throw 'TerrainSave: loadCapturedTerrainFromJson: terrainsUsed missing'
            }

            const terrainTypeByChar: { [char: string]: TerrainType } = {}
            const terrainTypesUsed: TerrainType[] = []
            for (let i = 0; i < terrainsUsed.length; i++) {
                terrainTypesUsed[i] = getTerrainTypeFromAsciiString(terrainsUsed[i])
                terrainTypeByChar[I2CustomBase64String(i)] = terrainTypesUsed[i]
            }

            const chars = decodeTerrainTiles(capturedTerrain, width)
            for (let i = 0; i < chars.length; i++) {
                const char = chars[i]
                const terrainType = terrainTypeByChar[char]
                if (terrainType === undefined) {
                    throw `TerrainSave: loadCapturedTerrainFromJson: unknown terrain index "${char}"`
                }
                newCapturedTerrain[i] = terrainType
            }

            // one character per tile, as before, is shortened by the next -smic, then cached when loaded again
            newCapturedTerrainJsonCache = isShortenedTerrainTiles(capturedTerrain)
                ? { capturedTerrain, terrainTypes: terrainTypesUsed }
                : undefined
        } else {
            for (let i = 0; i < capturedTerrain.length; i++) {
                newCapturedTerrain[i] = getTerrainTypeFromAsciiString(capturedTerrain[i])
            }
        }

        this.originX = originX
        this.originY = originY
        this.width = width
        this.height = height
        this.capturedTerrain = newCapturedTerrain
        this.capturedTerrainJsonCache = newCapturedTerrainJsonCache
    }

    // Used by TerrainSaveArray.newFromJson - registers each reconstructed event (re-hooks level conditions).
    loadEventsFromJson = (eventsJson: { [x: string]: any }[]) => {
        this.events.newFromJson(this, eventsJson)
    }

    // Like the map terrain of the smic (Save_terrain.ts): the terrain types used, in the order they first appear, and one
    // custom base64 character per tile giving its index among them, shortened by encodeTerrainTiles - a single string,
    // far quicker to build and to encode than a string per tile. NB_MAX_OF_TERRAINS (64) is the most this one character
    // can index. Keyed by terrain type, not by tile: the cache keeps telling each one's tile when it changes.
    private encodeCapturedTerrain = () => {
        const terrainTypes: TerrainType[] = []
        const charByTerrainType = new LuaMap<TerrainType, string>()
        const chars: string[] = []
        for (let i = 0; i < this.capturedTerrain.length; i++) {
            const terrainType = this.capturedTerrain[i]
            let char = charByTerrainType.get(terrainType)
            if (char === undefined) {
                if (terrainTypes.length >= Constants.NB_MAX_OF_TERRAINS) {
                    throw `TerrainSave: toJson: more than ${Constants.NB_MAX_OF_TERRAINS} terrain types in "${this.label}"`
                }
                char = I2CustomBase64String(terrainTypes.length)
                charByTerrainType.set(terrainType, char)
                terrainTypes.push(terrainType)
            }
            chars[i] = char
        }

        return { capturedTerrain: encodeTerrainTiles(chars, this.width), terrainTypes }
    }

    toJson = () => {
        const output = MemoryHandler.getEmptyObject<any>()

        output.label = this.label
        output.level = this.level ? this.level.id : null
        output.zone = this.zone ? this.zone.toJson() : null

        output.originX = this.originX
        output.originY = this.originY
        output.width = this.width
        output.height = this.height

        if (this.capturedTerrainJsonCache === undefined) {
            this.capturedTerrainJsonCache = this.encodeCapturedTerrain()
            smicLog.nbTerrainSavesEncoded++
        }

        const cache = this.capturedTerrainJsonCache
        // the tile each terrain type has now: one given another since is written with it
        output.terrainsUsed = cache.terrainTypes.map(terrainType => Ascii2String(terrainType.getTerrainTypeId()))
        output.capturedTerrain = cache.capturedTerrain
        output.events = this.events.toJson()

        return output
    }

    destroy = () => {
        onTerrainSaveRemoved(this)
        this.zone?.destroy()
        this.events.destroy()
        for (const backup of this.terrainSaveBackups) {
            backup.destroy()
        }
        this.terrainSaveBackups = []
    }
}
