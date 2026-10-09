import { Text } from '../../01_libraries/Text'

const MAX_DISPLAY_LENGTH = 1000
const MIN_LINE_LENGTH = 80

/** The lines of a list of things that tell themselves as text, in the order of the list */
export const linesOf = (
    things: { [x: number]: { toText?: (parameterForToText: any) => string } },
    parameterForToText?: any
): string[] => {
    const lines: string[] = []
    for (const [_, thing] of pairs(things)) {
        const line = thing.toText?.(parameterForToText)
        line !== undefined && lines.push(line)
    }
    return lines
}

/** The lines cut into pages as long as the screen of messages holds */
const paginate = (lines: string[]): string[][] => {
    const pages: string[][] = []
    let currentPage: string[] = []
    let currentPageLength = 0

    for (const line of lines) {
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

    return pages
}

/**
 * The last list cut into pages each player was shown, kept for -page and the keys Home, End, Page Up and Page Down to
 * turn its pages: until the player runs another command (Command_execution). What a command showed then, not the
 * list as it is now.
 */
type PaginatedDisplay = { title: string; pages: string[][]; pageNum: number; displayTime?: number }
const paginatedDisplays: { [playerId: number]: PaginatedDisplay | undefined } = {}

const showPage = (p: player, display: PaginatedDisplay) => {
    const say = (text: string) =>
        display.displayTime === undefined ? Text.P(p, text) : Text.P_timed(p, display.displayTime, text)

    say(
        `|cff00ff00${display.title} (page |cff00ccff${display.pageNum}|r|cff00ff00/|cff00ccff${display.pages.length}|r|cff00ff00)|r`
    )
    for (const line of display.pages[display.pageNum - 1]) {
        say(line)
    }
}

/**
 * Shows a page of a list, under its title, and keeps the list for -page. False, nothing shown, for a list without any
 * line: the caller tells what it is the list of. displayTime: how long its messages stay, the default one without.
 */
export const displayPaginated = (
    p: player,
    title: string,
    lines: string[],
    pageNum: number,
    displayTime?: number
): boolean => {
    const pages = paginate(lines)
    if (pages.length === 0) {
        return false
    }

    const display: PaginatedDisplay = { title, pages, pageNum: 1, displayTime }
    paginatedDisplays[GetPlayerId(p)] = display
    showPaginatedPage(p, pageNum)
    return true
}

/** What -page and its keys ask: a page number, the next, the previous or the last one */
export type PageRequest = number | 'next' | 'previous' | 'last'

/** A page of the last list shown to the player. False if there is none since its last command. */
export const showPaginatedPage = (p: player, request: PageRequest): boolean => {
    const display = paginatedDisplays[GetPlayerId(p)]
    if (!display) {
        return false
    }

    const nbPages = display.pages.length
    let pageNum: number
    if (request === 'next') {
        pageNum = display.pageNum + 1
    } else if (request === 'previous') {
        pageNum = display.pageNum - 1
    } else if (request === 'last') {
        pageNum = nbPages
    } else {
        pageNum = request
    }

    if (pageNum < 1 || pageNum > nbPages) {
        Text.erP(
            p,
            request === 'next'
                ? 'this is the last page'
                : request === 'previous'
                  ? 'this is the first page'
                  : `no page ${pageNum}: ${nbPages} page${nbPages > 1 ? 's' : ''}`
        )
        return true
    }

    display.pageNum = pageNum
    showPage(p, display)
    return true
}

/** The player ran another command: its list is no more to turn the pages of */
export const forgetPaginatedDisplay = (p: player) => {
    paginatedDisplays[GetPlayerId(p)] = undefined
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
