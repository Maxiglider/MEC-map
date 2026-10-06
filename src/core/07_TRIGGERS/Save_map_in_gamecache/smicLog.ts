import { Text } from '../../01_libraries/Text'

/** Whether the export tells its steps: not for an automatic one (-autosmic), which only tells it is done */
export const smicLog = { quiet: false }

/** A step of the export, told to the player exporting - the export runs on their machine alone */
export const logSmicStep = (message: string) => {
    !smicLog.quiet && Text.A(message)
}
