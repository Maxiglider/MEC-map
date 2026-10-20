/**
 * The tiles of a terrain grid, one custom base64 character each (I2CustomBase64String), rows from the south, as a
 * string shortened by elements of three kinds, each one going on until the next +, ^ or : (none of them a custom base64
 * character):
 *
 *  - `+<count><tile>`: count times that tile, count in decimal: the tile is the last character
 *  - `^<count>`: count tiles copied from the row below, the tile one width earlier (a track going north)
 *  - `:<tiles>`: the tiles one by one
 *
 * A string starting with none of them is read as if it started with ":": the tiles one by one, the format before.
 */

/** Shorter than this, a run of the same tile or copied from the row below is written as its tiles */
const MIN_RUN = 4
const MIN_COPY = 3

const isMarker = (char: string) => char === '+' || char === '^' || char === ':'

/**
 * Greedy: at each tile, the longest of the run of the same tile and of the copy of the row below, as tiles one by one if
 * both are too short. Each tile is compared at most twice: the shorter one stops before the longer one, which the walk
 * then jumps over.
 */
export const encodeTerrainTiles = (tiles: string[], width: number): string => {
    const parts: string[] = []
    const nbTiles = tiles.length
    let isInTiles = false
    let i = 0

    while (i < nbTiles) {
        const tile = tiles[i]

        let run = 1
        while (i + run < nbTiles && tiles[i + run] === tile) {
            run++
        }

        let copy = 0
        if (i >= width) {
            while (i + copy < nbTiles && tiles[i + copy] === tiles[i + copy - width]) {
                copy++
            }
        }

        if (copy >= MIN_COPY && copy > run) {
            parts.push('^' + copy)
            isInTiles = false
            i += copy
        } else if (run >= MIN_RUN) {
            parts.push('+' + run + tile)
            isInTiles = false
            i += run
        } else {
            if (!isInTiles) {
                parts.push(':')
                isInTiles = true
            }
            parts.push(tile)
            i++
        }
    }

    return parts.join('')
}

/** Whether a string is one of encodeTerrainTiles, not one character per tile: it starts with an element */
export const isShortenedTerrainTiles = (encoded: string) => isMarker(encoded.substring(0, 1))

/** The tiles of a string of encodeTerrainTiles, or of one character per tile */
export const decodeTerrainTiles = (encoded: string, width: number): string[] => {
    const tiles: string[] = []
    const length = encoded.length
    let nbTiles = 0
    let marker = ':'
    let i = 0

    while (i < length) {
        const char = encoded.substring(i, i + 1)

        if (isMarker(char)) {
            marker = char
            i++
            continue
        }

        if (marker === ':') {
            tiles[nbTiles] = char
            nbTiles++
            i++
            continue
        }

        // a count, up to the next marker
        let end = i + 1
        while (end < length && !isMarker(encoded.substring(end, end + 1))) {
            end++
        }

        if (marker === '+') {
            const count = S2I(encoded.substring(i, end - 1))
            const tile = encoded.substring(end - 1, end)

            if (count <= 0) {
                throw `decodeTerrainTiles: bad run "+${encoded.substring(i, end)}"`
            }

            for (let k = 0; k < count; k++) {
                tiles[nbTiles] = tile
                nbTiles++
            }
        } else {
            const count = S2I(encoded.substring(i, end))

            if (count <= 0 || nbTiles < width) {
                throw `decodeTerrainTiles: bad copy "^${encoded.substring(i, end)}" at tile ${nbTiles}`
            }

            for (let k = 0; k < count; k++) {
                tiles[nbTiles] = tiles[nbTiles - width]
                nbTiles++
            }
        }

        i = end
    }

    return tiles
}
