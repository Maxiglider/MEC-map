import { MemoryHandler } from '../../../Utils/MemoryHandler'
import { arrayPush } from '../../01_libraries/Basic_functions'

const MAX_DISPLAY_LENGTH = 1000
const MIN_LINE_LENGTH = 80

export const handlePaginationObj = (
    filtered: {
        [x: number]: { toText?: (parameterForToText: any) => string }
    },
    pageNum: number,
    parameterForToText?: any
) => {
    const arr = MemoryHandler.getEmptyArray<string>()

    for (const [_, v] of pairs(filtered)) {
        arrayPush(arr, v.toText?.(parameterForToText))
    }

    const r = handlePagination(arr, pageNum)

    MemoryHandler.destroyObject(arr)

    return r
}

export const handlePagination = (filtered: string[], pageNum: number) => {
    const pages: string[][] = []
    let currentPage: string[] = []
    let currentPageLength = 0

    for (const line of filtered) {
        const lineLength = Math.max(line.length, MIN_LINE_LENGTH)

        if (currentPageLength + lineLength > MAX_DISPLAY_LENGTH && currentPage.length > 0) {
            pages.push(currentPage)
            currentPage = []
            currentPageLength = 0
        }

        currentPage.push(line)
        currentPageLength += lineLength
    }

    if (currentPage.length > 0) {
        pages.push(currentPage)
    }

    const totalPages = pages.length
    const displayableCmds = pages[Math.max(pageNum, 1) - 1] || []

    return { cmds: displayableCmds, totalPages }
}

/**
 * Whether one of the labels (a label, an alias) holds what was typed in the search of a list, any case: every one does
 * when nothing was typed. The search terms of handlePaginationArgs are lower case already.
 */
export const matchesSearchTerm = (searchTerm: string, ...labels: (string | null | undefined)[]): boolean => {
    if (searchTerm.length === 0) {
        return true
    }

    for (const label of labels) {
        if (label && label.toLowerCase().indexOf(searchTerm) !== -1) {
            return true
        }
    }

    return false
}

/** For a list sorted alphabetically: by label, any case, then as written for two that only differ by their case */
export const compareLabels = (a: string, b: string): number => {
    const lowerA = a.toLowerCase()
    const lowerB = b.toLowerCase()
    if (lowerA !== lowerB) {
        return lowerA < lowerB ? -1 : 1
    }
    return a < b ? -1 : a > b ? 1 : 0
}

export const handlePaginationArgs = (cmd: string) => {
    // Get all params by splitting on space and removing first element (command name)
    const allParts = cmd.split(' ')
    const params = allParts.slice(1).filter(p => p !== '')

    // Separate search terms from page number
    const searchTerms: string[] = []
    let pageNum = 1

    for (const param of params) {
        const paramNum = S2I(param)
        if (paramNum > 0 && I2S(paramNum) === param) {
            // It's a number - use as page
            pageNum = paramNum
        } else {
            // It's a search term
            searchTerms.push(param.toLowerCase())
        }
    }

    return { searchTerms, pageNum }
}
