import { Text } from '../../01_libraries/Text'

/**
 * Whether the export tells its steps: not for an automatic one (-autosmic), which only tells it is done. When the last
 * step ended (os.clock, the machine exporting alone reads it), which the next one tells its time from. And how many
 * terrain saves had no cache of their terrain (TerrainSave.toJson), told with them.
 */
export const smicLog = { quiet: false, lastStepTime: 0, nbTerrainSavesEncoded: 0 }

/**
 * The time each part of a level took (Level.toJson), summed over all the levels, told with them. The names in the
 * order they first came: a walk over the times would follow pairs.
 */
let levelPartTimes: { [part: string]: number } = {}
let levelPartNames: string[] = []

/** Where the steps start their time from */
export const startSmicSteps = () => {
    smicLog.lastStepTime = os.clock()
    smicLog.nbTerrainSavesEncoded = 0
    levelPartTimes = {}
    levelPartNames = []
}

/** That part of a level, its time added to the others of its name */
export const timeSmicLevelPart = <T>(part: string, toJson: (this: void) => T): T => {
    const startTime = os.clock()
    const json = toJson()

    if (levelPartTimes[part] === undefined) {
        levelPartTimes[part] = 0
        levelPartNames.push(part)
    }
    levelPartTimes[part] += os.clock() - startTime

    return json
}

/** The parts of the levels that took 1 ms or more, the longest first */
export const smicLevelPartsText = () => {
    const names = levelPartNames.filter(name => levelPartTimes[name] >= 0.001)
    names.sort((a, b) => levelPartTimes[b] - levelPartTimes[a])

    return names.map(name => name + ' ' + smicTimeText(levelPartTimes[name])).join(', ')
}

/** A time to the ms, as the steps tell it */
export const smicTimeText = (seconds: number) => R2I(seconds * 1000) + ' ms'

/**
 * A step of the export, told to the player exporting with its time, and details after it - the export runs on their
 * machine alone
 */
export const logSmicStep = (message: string, details?: string) => {
    const now = os.clock()

    !smicLog.quiet &&
        Text.A(
            message +
                ' (' +
                smicTimeText(now - smicLog.lastStepTime) +
                (details !== undefined ? ', ' + details : '') +
                ')'
        )
    smicLog.lastStepTime = now
}
