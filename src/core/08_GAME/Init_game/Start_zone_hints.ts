import { getUdgLevels, globals } from '../../../../globals'
import { Natives } from '../../wc3_natives_unsecured/Natives'

/**
 * Two lines of text on the ground, centered under the start zone of the first level, for every player: how to get
 * the follow mouse mode, and, while the slide speed control is on, how to use it. Shown only while the first level
 * is being played: hidden at its end, shown again when it starts again. The first level is level 0, or level 1 when
 * level 0 is a hub (-setHub).
 *
 * The text tags are made once, the same on every machine, and only moved, rewritten or hidden afterwards. A text tag
 * is drawn from its left end, so a line is centered by an estimate of its width: close enough to read as centered.
 */
const FOLLOW_MOUSE_LINE = 'Type "-sm a" for follow mouse mode'
const SLIDE_SPEED_CONTROL_LINE = 'Hold the right click to speed up, the left click to brake'

const FONT_SIZE = 10
/** The estimated width of a character at that font size, in world units */
const CHAR_WIDTH = 11
/** How far under the start zone the first line stands, and the second under the first */
const MARGIN_UNDER_ZONE = 32
const LINE_HEIGHT = 48
const SPACE_BETWEEN_TAGS = 16

const lines: { followMouse?: texttag; slideSpeedControl?: texttag } = {}

/** The level the hints stand under: the first real one, level 1 when level 0 is a hub */
export const getStartZoneHintsLevelId = () => (globals.isHub ? 1 : 0)

const placeLine = (textTag: texttag, text: string, x: number, y: number) => {
    SetTextTagTextBJ(textTag, text, FONT_SIZE)
    SetTextTagPos(textTag, x, y, 0)
}

const makeLine = () => {
    const textTag = Natives.UCreateTextTag()
    SetTextTagPermanent(textTag, true)
    return textTag
}

/**
 * Puts the lines where the start zone of the first level is, and shows the second one according to the slide speed
 * control. Called whenever one of those changes: the game start, the first level started or ended, the start zone
 * made again, -slideSpeedControl, -setHub.
 */
export const refreshStartZoneHints = () => {
    const firstLevel = getUdgLevels()?.get(getStartZoneHintsLevelId())
    const start = firstLevel?.getStart()

    if (!start || !firstLevel?.isActivated()) {
        lines.followMouse && SetTextTagVisibility(lines.followMouse, false)
        lines.slideSpeedControl && SetTextTagVisibility(lines.slideSpeedControl, false)
        return
    }

    const y = start.minY - MARGIN_UNDER_ZONE

    lines.followMouse = lines.followMouse ?? makeLine()
    placeLine(lines.followMouse, FOLLOW_MOUSE_LINE, start.minX, y)
    SetTextTagVisibility(lines.followMouse, true)

    lines.slideSpeedControl = lines.slideSpeedControl ?? makeLine()
    placeLine(lines.slideSpeedControl, SLIDE_SPEED_CONTROL_LINE, start.minX, y - LINE_HEIGHT * 2 - SPACE_BETWEEN_TAGS)
    SetTextTagVisibility(lines.slideSpeedControl, globals.slideSpeedControl)
}
