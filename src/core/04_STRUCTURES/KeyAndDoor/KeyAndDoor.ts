import { MemoryHandler } from 'Utils/MemoryHandler'
import { getUdgEscapers } from '../../../../globals'
import { Constants } from '../../01_libraries/Constants'
import { DrawLine } from '../../01_libraries/Draw_lines'
import {
    isAnyoneDisplayingCollisionLandmarks,
    isLocallyDisplayingCollisionLandmarks,
} from '../../07_TRIGGERS/CollisionLandmarks/CollisionLandmarkEffect'
import type { Level } from '../Level/Level'
import { DoorType, KeyForDoorType } from './KeyAndDoorTypes'

/**
 * How near to its door a hero carrying the key opens it: measured from the door's long sides (its kill rect's),
 * across the door only. Past its ends, it doesn't open.
 */
export const DOOR_OPEN_DISTANCE = 128 * 3
/** How near to a door or a key a click picks it (to delete it) */
export const KEY_AND_DOOR_NEAR_DISTANCE = 128
const CHECK_PERIOD = 0.05
/** How its kill rect is drawn by -debugCollisions: as the kill rects of the immobile monsters */
const KILL_RECT_LINE_COLOR = 'green'
const KILL_RECT_LINE_WIDTH = 1

type Rect = { minX: number; minY: number; maxX: number; maxY: number }
const inside = (r: Rect, x: number, y: number) => x >= r.minX && x <= r.maxX && y >= r.minY && y <= r.maxY
/** Where a hero carrying the key opens the door: as long as the door, and DOOR_OPEN_DISTANCE out from its long sides */
const openZoneOf = (killRect: Rect, runsAlongY: boolean): Rect =>
    !runsAlongY
        ? { ...killRect, minY: killRect.minY - DOOR_OPEN_DISTANCE, maxY: killRect.maxY + DOOR_OPEN_DISTANCE }
        : { ...killRect, minX: killRect.minX - DOOR_OPEN_DISTANCE, maxX: killRect.maxX + DOOR_OPEN_DISTANCE }

/** The angle doors are made with: the one the World Editor gives gates (their fixed rotation shows them anyway) */
const DOOR_FACING = 270

/**
 * Where a door blocks the ground, from its pathing alone: gates have a fixed rotation (an iron gate stands horizontal
 * or vertical whatever angle it is made with), so doors have no angle of their own, and the terrain around them
 * doesn't tell. An item is put on the ground every PROBE_STEP along x and along y through the door's centre, before
 * the door is made and after: where it is pushed away after only, the door blocks. The door stands along the axis
 * where it blocks the most, and its footprint gives its kill rect when its kind has no dimensions.
 */
const PROBE_STEP = 16
const PROBE_REACH = 512
const PROBE_ITEM_TYPE = FourCC('wolg')
/** The smallest side of a measured kill rect */
const MIN_KILL_RECT_SIDE = 32
let probe: item | null = null

const isBlockedGround = (x: number, y: number) => {
    probe = probe ?? CreateItem(PROBE_ITEM_TYPE, x, y) ?? null
    if (!probe) return false
    SetItemVisible(probe, true)
    SetItemPosition(probe, x, y)
    const dx = GetItemX(probe) - x
    const dy = GetItemY(probe) - y
    SetItemVisible(probe, false)
    return dx * dx + dy * dy > 16 * 16
}

type GroundCross = { alongX: boolean[]; alongY: boolean[] }

/** Whether the ground is blocked every PROBE_STEP along x and along y through a point, from -PROBE_REACH */
const probeCross = (x: number, y: number): GroundCross => {
    const alongX: boolean[] = []
    const alongY: boolean[] = []
    for (let t = -PROBE_REACH; t <= PROBE_REACH; t += PROBE_STEP) {
        alongX.push(isBlockedGround(x + t, y))
        alongY.push(isBlockedGround(x, y + t))
    }
    return { alongX, alongY }
}

/** From the door's centre, the farthest offsets it blocks on each side along one axis, and how many points */
const extentOf = (before: boolean[], after: boolean[]) => {
    let min = 0
    let max = 0
    let count = 0
    for (let i = 0; i < after.length; i++) {
        if (after[i] && !before[i]) {
            const t = -PROBE_REACH + i * PROBE_STEP
            min = Math.min(min, t)
            max = Math.max(max, t)
            count++
        }
    }
    // at least MIN_KILL_RECT_SIDE, centred on the door when it blocks nothing there
    if (max - min < MIN_KILL_RECT_SIDE) {
        const middle = (min + max) / 2
        min = middle - MIN_KILL_RECT_SIDE / 2
        max = middle + MIN_KILL_RECT_SIDE / 2
    }
    return { min, max, count }
}

const footprintOf = (before: GroundCross, after: GroundCross) => {
    const x = extentOf(before.alongX, after.alongX)
    const y = extentOf(before.alongY, after.alongY)
    return { runsAlongY: y.count > x.count, x, y }
}

/** The key and door pairs standing on the map, by id: gone through in id order, the same on every machine */
const standing: { [id: number]: KeyAndDoor } = {}

/**
 * Whether a destructable is a door standing on the map. A click on a door is taken as a click on the ground there
 * (a hero doesn't go and "use" it): doors can't be made unselectable without object data.
 */
export const isDoor = (d: destructable) => {
    for (const [_, keyAndDoor] of pairs(standing)) {
        if (keyAndDoor.isDoorDestructable(d)) return true
    }
    return false
}
let checkTimer: timer | null = null

const checkAll = () => {
    const ids: number[] = []
    for (const [id] of pairs(standing)) {
        ids.push(id)
    }
    ids.sort((a, b) => a - b)
    for (const id of ids) {
        standing[id]?.check()
    }
}

let lastId = 0

/**
 * A door and the one key that opens it, as the old Polar Escape maps had them. The key is an item a hero picks up
 * and carries; carried near its door, it opens it (the door's opening animation, as a gate) and is used up. A
 * hero who dies carrying it drops it back where it was. While the door stands closed, its kill rect kills the
 * heroes in it, and the door blocks the way as any gate does. Both are made again, the door closed and the key in
 * place, each time the level starts.
 *
 * A door can also have no key (-createDoor): it stands closed until something opens it, a map's trigger say
 * (open()).
 *
 * Heroes are read from their units, which every machine places alike, and gone through by id.
 */
export class KeyAndDoor {
    private id: number
    level?: Level

    doorType: DoorType
    /** null for a door without a key */
    keyType: KeyForDoorType | null
    doorX: number
    doorY: number
    keyX: number
    keyY: number

    private door: destructable | null = null
    private key: item | null = null
    private killRect: Rect | null = null
    /** Its kill rect drawn while the door stands closed, by -debugCollisions */
    private killRectLines: lightning[] = []
    private openZone: Rect | null = null
    private opened = false
    /** The escaper carrying the key, shown in its hand as a meteor is */
    private carrierId: number | null = null

    constructor(
        doorType: DoorType,
        keyType: KeyForDoorType | null,
        doorX: number,
        doorY: number,
        keyX: number,
        keyY: number,
        forceId: number | null = null
    ) {
        this.id = forceId ?? ++lastId
        lastId = Math.max(lastId, this.id)
        this.doorType = doorType
        this.keyType = keyType
        this.doorX = doorX
        this.doorY = doorY
        this.keyX = keyX
        this.keyY = keyY
    }

    getId = () => this.id

    isOnMap = () => this.door !== null

    isDoorDestructable = (d: destructable) => this.door === d

    create = () => {
        this.remove()

        const groundBefore = probeCross(this.doorX, this.doorY)
        this.door =
            CreateDestructable(FourCC(this.doorType.destructableTypeId), this.doorX, this.doorY, DOOR_FACING, 1, 0) ??
            null
        const footprint = footprintOf(groundBefore, probeCross(this.doorX, this.doorY))
        this.key = this.keyType ? (CreateItem(FourCC(this.keyType.itemTypeId), this.keyX, this.keyY) ?? null) : null
        this.opened = false

        // the kill rect along the door (width along it, height across it), the way the door blocks the ground: the
        // kind's dimensions centred on it, else the door's own footprint
        const { runsAlongY } = footprint
        const { killRectWidth, killRectHeight } = this.doorType
        const along = runsAlongY ? footprint.y : footprint.x
        const across = runsAlongY ? footprint.x : footprint.y
        const [alongMin, alongMax] =
            killRectWidth !== null ? [-killRectWidth / 2, killRectWidth / 2] : [along.min, along.max]
        const [acrossMin, acrossMax] =
            killRectHeight !== null ? [-killRectHeight / 2, killRectHeight / 2] : [across.min, across.max]
        this.killRect = runsAlongY
            ? {
                  minX: this.doorX + acrossMin,
                  maxX: this.doorX + acrossMax,
                  minY: this.doorY + alongMin,
                  maxY: this.doorY + alongMax,
              }
            : {
                  minX: this.doorX + alongMin,
                  maxX: this.doorX + alongMax,
                  minY: this.doorY + acrossMin,
                  maxY: this.doorY + acrossMax,
              }

        this.openZone = openZoneOf(this.killRect, runsAlongY)
        this.refreshKillRectLandmark()

        standing[this.id] = this
        if (!checkTimer) {
            checkTimer = CreateTimer()
            TimerStart(checkTimer, CHECK_PERIOD, true, checkAll)
        }
    }

    /** The key in the hand of the one carrying it, as a meteor: the key item's own model */
    private setCarrier = (escaperId: number | null) => {
        if (escaperId === this.carrierId) return

        const escapers = getUdgEscapers()
        this.carrierId !== null && escapers.get(this.carrierId)?.removeEffectMeteor()
        this.carrierId = escaperId

        if (escaperId !== null && this.key) {
            const model = BlzGetItemStringField(this.key, ITEM_SF_MODEL_USED)
            model && escapers.get(escaperId)?.addEffectMeteor(model)
        }
    }

    remove = () => {
        this.setCarrier(null)
        this.door && RemoveDestructable(this.door)
        this.key && RemoveItem(this.key)
        this.door = null
        this.key = null
        this.killRect = null
        this.openZone = null
        this.refreshKillRectLandmark()
        delete standing[this.id]
    }

    /**
     * Its kill rect drawn in green while the door stands closed and -debugCollisions is on. The lines are made on every
     * machine as soon as one player shows the landmarks, a handle made on some machines only desyncing the game, and
     * seen only where they are shown.
     */
    refreshKillRectLandmark = () => {
        for (const line of this.killRectLines) {
            DestroyLightning(line)
        }
        this.killRectLines = []

        const r = this.getKillRect()
        if (!r || !isAnyoneDisplayingCollisionLandmarks()) {
            return
        }

        const isShownHere = isLocallyDisplayingCollisionLandmarks()
        const xs = [r.minX, r.maxX, r.maxX, r.minX]
        const ys = [r.minY, r.minY, r.maxY, r.maxY]

        for (let i = 0; i < 4; i++) {
            const next = (i + 1) % 4
            const line = DrawLine(xs[i], ys[i], xs[next], ys[next], KILL_RECT_LINE_COLOR, KILL_RECT_LINE_WIDTH)
            if (line) {
                !isShownHere && SetLightningColor(line, 1, 1, 1, 0)
                this.killRectLines.push(line)
            }
        }
    }

    /** Made again with what its types say now (after a type changed) */
    refresh = () => {
        if (this.isOnMap()) {
            this.create()
        }
    }

    isOpened = () => this.opened

    /** The escaper carrying the key, if any */
    getCarrierId = () => this.carrierId

    /** The key item on the map (or in a hero's hands), null for a door without a key or off the map */
    getKeyItem = () => this.key

    /** The rect killing heroes while the door stands closed (-debugCollisions draws it), null once opened or off the map */
    getKillRect = () => (this.opened ? null : this.killRect)

    /** Opens the door as a gate opens (its key, if any, used up): from its key, or from a map's trigger */
    open = () => {
        if (!this.door || this.opened) return

        ModifyGateBJ(bj_GATEOPERATION_OPEN, this.door)
        this.setCarrier(null)
        this.key && RemoveItem(this.key)
        this.key = null
        this.opened = true
        this.refreshKillRectLandmark()

        const sound = CreateSound('Sound\\Interface\\BattleNetDoorsStereo2.wav', false, true, true, 10, 10, 'SpellsEAX')
        if (sound) {
            SetSoundParamsFromLabel(sound, 'GlueScreenBNetSlam')
            SetSoundPosition(sound, this.doorX, this.doorY, 0)
            StartSound(sound)
            KillSoundWhenDone(sound)
        }
    }

    check = () => {
        if (this.opened || !this.door || !this.killRect || !this.openZone) {
            return
        }

        const escapers = getUdgEscapers()

        // the key: in the hand of its carrier, back where it was when its carrier died, and its door opened when
        // brought near it
        if (this.key) {
            let carrierId: number | null = null
            for (let id = 0; id < Constants.NB_ESCAPERS; id++) {
                const escaper = escapers.get(id)
                const hero = escaper?.getHero()
                if (!escaper || !hero || !UnitHasItem(hero, this.key)) continue

                if (!escaper.isAlive()) {
                    SetItemPosition(this.key, this.keyX, this.keyY)
                } else if (inside(this.openZone, GetUnitX(hero), GetUnitY(hero))) {
                    this.open()
                    return
                } else {
                    carrierId = id
                }
            }
            this.setCarrier(carrierId)
        }

        // the closed door kills the heroes in its kill rect
        for (let id = 0; id < Constants.NB_ESCAPERS; id++) {
            const escaper = escapers.get(id)
            const hero = escaper?.getHero()
            if (
                escaper &&
                hero &&
                escaper.isAlive() &&
                !escaper.isGodModeOn() &&
                inside(this.killRect, GetUnitX(hero), GetUnitY(hero))
            ) {
                escaper.kill()
            }
        }
    }

    distanceToDoor = (x: number, y: number) =>
        SquareRoot((this.doorX - x) * (this.doorX - x) + (this.doorY - y) * (this.doorY - y))

    /** Infinite for a door without a key */
    distanceToKey = (x: number, y: number) =>
        this.keyType ? SquareRoot((this.keyX - x) * (this.keyX - x) + (this.keyY - y) * (this.keyY - y)) : Infinity

    distanceTo = (x: number, y: number) => Math.min(this.distanceToDoor(x, y), this.distanceToKey(x, y))

    /** Where the door stands (-moveDoor), made again there if it is on the map */
    moveDoor = (x: number, y: number) => {
        this.doorX = x
        this.doorY = y
        this.refresh()
    }

    /**
     * Its key and where it lies at start (-createDoorAndKey's second click, -moveKey): only the key is made again, so
     * that a door with a random angle keeps the one it has
     */
    setKey = (keyType: KeyForDoorType, x: number, y: number) => {
        this.keyType = keyType
        this.keyX = x
        this.keyY = y
        if (this.isOnMap() && !this.opened) {
            this.setCarrier(null)
            this.key && RemoveItem(this.key)
            this.key = CreateItem(FourCC(keyType.itemTypeId), x, y) ?? null
        }
    }

    moveKey = (x: number, y: number) => {
        this.keyType && this.setKey(this.keyType, x, y)
    }

    isBetweenLocs = (x1: number, y1: number, x2: number, y2: number) => {
        const r = { minX: Math.min(x1, x2), minY: Math.min(y1, y2), maxX: Math.max(x1, x2), maxY: Math.max(y1, y2) }
        return inside(r, this.doorX, this.doorY) || (!!this.keyType && inside(r, this.keyX, this.keyY))
    }

    /** Gone for good: off the map and its level, and its kill rect no longer drawn (-debugCollisions) */
    destroy = () => {
        this.remove()
        this.level?.keyAndDoors.removeKeyAndDoor(this.id)
    }

    toJson = () => {
        const output = MemoryHandler.getEmptyObject<any>()
        output['id'] = this.id
        output['doorTypeLabel'] = this.doorType.label
        output['keyForDoorTypeLabel'] = this.keyType ? this.keyType.label : null
        output['doorX'] = R2I(this.doorX)
        output['doorY'] = R2I(this.doorY)
        if (this.keyType) {
            output['keyX'] = R2I(this.keyX)
            output['keyY'] = R2I(this.keyY)
        }
        return output
    }
}
