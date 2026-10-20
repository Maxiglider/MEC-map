import { MemoryHandler } from 'Utils/MemoryHandler'
import { getUdgVisibilityTypes } from '../../../../globals'
import { arrayPush } from '../../01_libraries/Basic_functions'
import { log } from '../../Log/log'
import { tileIndexOf as indexOf, tileIndexTx as txOf, tileIndexTy as tyOf } from './TileCoordinates'
import { TileMask, partitionTiles } from './VisibilityPartition'
import { VisibilityType } from './VisibilityType'

type TileBox = {
    minTx: number
    minTy: number
    maxTx: number
    maxTy: number
}

/**
 * What one level says about the visibility of the terrain tiles, the level's own source of truth at runtime.
 *
 * A tile holds a VisibilityType reference, not an object of its own: one Lua table per painted tile would cost far
 * more than the reference for nothing. A tile nothing was painted on simply has no entry, which is what "untouched"
 * means - so painting "untouched" deletes rather than stores.
 *
 * The serialized form is not the tiles but the rectangles they partition into, grouped by type: far smaller, and the
 * compositor wants rectangles anyway.
 */

/** The rectangles of one type, as toJson writes them */
type RectsOfType = { visibilityType: VisibilityType; rects: number[][] }

export class VisibilityTileArray {
    private types: { [index: number]: VisibilityType | undefined } = {}
    private nbTiles = 0

    private box: TileBox = { minTx: 0, minTy: 0, maxTx: -1, maxTy: -1 }
    /** Deletions can only ever leave the box too wide, which costs a wider sweep but never a wrong result */
    private boxDirty = false

    /**
     * The rectangles toJson writes, kept until a tile changes: partitioning tens of thousands of tiles took most of a
     * -smic. Given by the game data the tiles were loaded from, or by the last partition.
     */
    private jsonCache: RectsOfType[] | undefined = undefined

    isEmpty = () => this.nbTiles === 0

    count = () => this.nbTiles

    get = (tx: number, ty: number): VisibilityType | null => this.types[indexOf(tx, ty)] ?? null

    /**
     * Paints one tile and gives back what was there before, which is what the make actions need to undo a stroke.
     * Painting an "untouched" type erases the tile.
     */
    set = (tx: number, ty: number, visibilityType: VisibilityType): VisibilityType | null => {
        const index = indexOf(tx, ty)
        const previous = this.types[index] ?? null

        if (visibilityType.isUntouched()) {
            if (previous !== null) {
                delete this.types[index]
                this.nbTiles--
                this.boxDirty = true
                this.jsonCache = undefined
            }

            return previous
        }

        if (previous === null) {
            this.nbTiles++
            this.growBox(tx, ty)
        }

        if (previous !== visibilityType) {
            this.jsonCache = undefined
        }

        this.types[index] = visibilityType

        return previous
    }

    /**
     * Paints a tile only if nothing is there yet. This is how the compositor stacks the levels: it walks them from
     * the highest active one down, so the first type to claim a tile is the one that wins.
     */
    setIfAbsent = (tx: number, ty: number, visibilityType: VisibilityType) => {
        const index = indexOf(tx, ty)

        if (this.types[index] !== undefined || visibilityType.isUntouched()) {
            return
        }

        this.types[index] = visibilityType
        this.nbTiles++
        this.growBox(tx, ty)
        this.jsonCache = undefined
    }

    /**
     * Walks every painted tile. pairs again: a tile index appears once and only once here, so a caller that treats
     * each tile on its own - which is all any caller does - cannot depend on the order they arrive in.
     */
    forEachTile = (cb: (tx: number, ty: number, visibilityType: VisibilityType) => void) => {
        for (const [index, visibilityType] of pairs(this.types)) {
            cb(txOf(index), tyOf(index), visibilityType)
        }
    }

    setRect = (tx1: number, ty1: number, tx2: number, ty2: number, visibilityType: VisibilityType) => {
        const fromTx = tx1 < tx2 ? tx1 : tx2
        const toTx = tx1 < tx2 ? tx2 : tx1
        const fromTy = ty1 < ty2 ? ty1 : ty2
        const toTy = ty1 < ty2 ? ty2 : ty1

        for (let ty = fromTy; ty <= toTy; ty++) {
            for (let tx = fromTx; tx <= toTx; tx++) {
                this.set(tx, ty, visibilityType)
            }
        }
    }

    clear = () => {
        this.types = {}
        this.nbTiles = 0
        this.box = { minTx: 0, minTy: 0, maxTx: -1, maxTy: -1 }
        this.boxDirty = false
        this.jsonCache = undefined
    }

    countByType = (visibilityType: VisibilityType) => {
        let n = 0

        // pairs is safe here and in the walks below: a count, a min/max and a set of deletions are all the same
        // whatever order the tiles come in. Nothing that feeds the partition depends on this order.
        for (const [_, type] of pairs(this.types)) {
            if (type === visibilityType) {
                n++
            }
        }

        return n
    }

    /** Used by "-delvt <label> --force", which has to take the tiles of a deleted type away from every level */
    removeAllOfType = (visibilityType: VisibilityType) => {
        let removed = 0

        for (const [index, type] of pairs(this.types)) {
            if (type === visibilityType) {
                delete this.types[index]
                removed++
            }
        }

        if (removed > 0) {
            this.nbTiles -= removed
            this.boxDirty = true
            this.jsonCache = undefined
        }

        return removed
    }

    getBox = (): TileBox | null => {
        if (this.nbTiles === 0) {
            return null
        }

        this.refreshBox()

        return this.box
    }

    /**
     * One box per visibility type id, so each type's partition sweeps its own tiles rather than the whole level.
     * Indexed by VisibilityType.id, holes included.
     */
    collectBoxes = (): (TileBox | null)[] => {
        const boxes: (TileBox | null)[] = []

        for (let id = 0; id < getUdgVisibilityTypes().getIdLimit(); id++) {
            boxes[id] = null
        }

        for (const [index, type] of pairs(this.types)) {
            const tx = txOf(index)
            const ty = tyOf(index)
            const box = boxes[type.id]

            if (!box) {
                boxes[type.id] = { minTx: tx, minTy: ty, maxTx: tx, maxTy: ty }
                continue
            }

            if (tx < box.minTx) box.minTx = tx
            if (tx > box.maxTx) box.maxTx = tx
            if (ty < box.minTy) box.minTy = ty
            if (ty > box.maxTy) box.maxTy = ty
        }

        return boxes
    }

    maskFor = (visibilityType: VisibilityType, box: TileBox): TileMask => ({
        minTx: box.minTx,
        minTy: box.minTy,
        maxTx: box.maxTx,
        maxTy: box.maxTy,
        has: (tx: number, ty: number) => this.types[indexOf(tx, ty)] === visibilityType,
    })

    /**
     * Rectangles grouped by type, in visibility type id order, so the same level always serializes the same way, or
     * in the order of the game data the tiles were loaded from
     */
    private partition = (): RectsOfType[] => {
        const rectsOfTypes: RectsOfType[] = []

        if (this.nbTiles === 0) {
            return rectsOfTypes
        }

        const visibilityTypes = getUdgVisibilityTypes()
        const boxes = this.collectBoxes()

        for (let id = 0; id < visibilityTypes.getIdLimit(); id++) {
            const visibilityType = visibilityTypes.get(id)
            const box = boxes[id]

            if (!visibilityType || !box) {
                continue
            }

            const rects = partitionTiles(this.maskFor(visibilityType, box))

            if (rects.length > 0) {
                rectsOfTypes.push({
                    visibilityType,
                    rects: rects.map(rect => [rect.tx1, rect.ty1, rect.tx2, rect.ty2]),
                })
            }
        }

        return rectsOfTypes
    }

    /** Rectangles grouped by type, in tile coordinates (partition), partitioned again only after a tile changed */
    toJson = () => {
        const output = MemoryHandler.getEmptyArray()

        if (this.jsonCache === undefined) {
            this.jsonCache = this.partition()
        }

        for (const { visibilityType, rects } of this.jsonCache) {
            // copies: the export may give its tables back to the pool, the cache keeps its own
            const rectsJson = MemoryHandler.getEmptyArray()

            for (const rect of rects) {
                arrayPush(rectsJson, [rect[0], rect[1], rect[2], rect[3]])
            }

            const group = MemoryHandler.getEmptyObject<any>()
            // the label it has now: a type renamed since is written under its new one
            group['type'] = visibilityType.label
            group['rects'] = rectsJson

            arrayPush(output, group)
        }

        return output
    }

    newFromJson = (tilesJson: { [x: string]: any }[]) => {
        // loaded into no tiles, the rectangles given are the tiles: they are what toJson writes until one changes
        let isLoadedAlone = this.nbTiles === 0
        const loaded: RectsOfType[] = []

        for (const group of tilesJson) {
            const visibilityType = getUdgVisibilityTypes().getByLabel(group.type)

            if (!visibilityType) {
                log(`VisibilityTileArray: unknown visibility type "${group.type}", its tiles are dropped`)
                continue
            }

            // The annotation is not cosmetic: typescript-to-lua only shifts an index to Lua's 1 based tables when
            // it knows the value is an array. Read straight off the "any" the json decoder gives, rect[0] would stay
            // rect[0] in Lua and come back nil.
            const rects: number[][] = group.rects

            for (const rect of rects) {
                this.setRect(rect[0], rect[1], rect[2], rect[3], visibilityType)
            }

            // an untouched one erases the tiles of the groups before it: they would not be the tiles any more
            if (visibilityType.isUntouched()) {
                isLoadedAlone = false
            }
            loaded.push({ visibilityType, rects: rects.map(rect => [rect[0], rect[1], rect[2], rect[3]]) })
        }

        if (isLoadedAlone) {
            this.jsonCache = loaded
        }
    }

    destroy = () => {
        this.clear()
    }

    private growBox = (tx: number, ty: number) => {
        if (this.nbTiles === 1) {
            this.box = { minTx: tx, minTy: ty, maxTx: tx, maxTy: ty }
            this.boxDirty = false
            return
        }

        if (tx < this.box.minTx) this.box.minTx = tx
        if (tx > this.box.maxTx) this.box.maxTx = tx
        if (ty < this.box.minTy) this.box.minTy = ty
        if (ty > this.box.maxTy) this.box.maxTy = ty
    }

    private refreshBox = () => {
        if (!this.boxDirty) {
            return
        }

        let first = true

        for (const [index, _] of pairs(this.types)) {
            const tx = txOf(index)
            const ty = tyOf(index)

            if (first) {
                this.box = { minTx: tx, minTy: ty, maxTx: tx, maxTy: ty }
                first = false
                continue
            }

            if (tx < this.box.minTx) this.box.minTx = tx
            if (tx > this.box.maxTx) this.box.maxTx = tx
            if (ty < this.box.minTy) this.box.minTy = ty
            if (ty > this.box.maxTy) this.box.maxTy = ty
        }

        this.boxDirty = false
    }
}
