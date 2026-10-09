import { DrawLine, setLineAlpha } from '../../01_libraries/Draw_lines'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { turned, turnPointAround } from '../../04_STRUCTURES/Monster/TurnAround'
import { Natives } from '../../wc3_natives_unsecured/Natives'

/** How much of the ghost the maker sees through: 60% */
const GHOST_ALPHA = 102
const ABILITY_LOCUST = FourCC('Aloc')
const ABILITY_FORME_CORBEAU = FourCC('Amrf')
/** The copy of its patrol under the mouse: as the red lines of -debugRegions, in yellow */
const PATROL_LINE_COLOR = 'yellow'
const PATROL_LINE_WIDTH = 2

/**
 * A ghost of the unit u of a monster at x, y (-moveMonster, -massMoveMonsters): a unit of the same type and skin, facing
 * the same way, seen only by the maker. It is a unit, and units are the same on every machine: it is made and moved on
 * all of them - only its transparency is told apart, which nothing of the game reads.
 */
export const createMonsterGhost = (monster: Monster, u: unit, x: number, y: number, makerOwner: player) => {
    const ghost = Natives.UCreateUnit(Natives.UPlayer(PLAYER_NEUTRAL_PASSIVE), GetUnitTypeId(u), x, y, GetUnitFacing(u))
    BlzSetUnitSkin(ghost, BlzGetUnitSkin(u))
    SetUnitColor(ghost, GetPlayerColor(GetOwningPlayer(u)))
    UnitAddAbility(ghost, ABILITY_LOCUST)
    SetUnitPathing(ghost, false)
    SetUnitInvulnerable(ghost, true)
    PauseUnit(ghost, true)

    const scale = monster.getMonsterType()?.getScale() ?? -1
    if (scale !== -1) {
        SetUnitScale(ghost, scale, scale, scale)
    }

    const flyHeight = GetUnitFlyHeight(u)
    if (flyHeight > 0) {
        UnitAddAbility(ghost, ABILITY_FORME_CORBEAU)
        SetUnitFlyHeight(ghost, flyHeight, 0)
    }

    // the one thing told apart between the machines: only the maker sees it, and through it
    SetUnitVertexColor(ghost, 255, 255, 255, GetLocalPlayer() === makerOwner ? GHOST_ALPHA : 0)

    return ghost
}

/**
 * The copy of the patrol of a monster that follows its ghost, in yellow: the legs of its patrol as they are, and a line
 * drawn of each. Lines made and moved on every machine as the ghost is, and seen by the maker only.
 */
export class GhostPatrolLines {
    private segments: number[][] = []
    private lines: lightning[] = []

    constructor(monster: Monster, makerOwner: player) {
        const isMaker = GetLocalPlayer() === makerOwner

        monster.forEachPatrolSegment((x1, y1, x2, y2) => {
            const line = DrawLine(x1, y1, x2, y2, PATROL_LINE_COLOR, PATROL_LINE_WIDTH)
            if (line) {
                !isMaker && setLineAlpha(line, 0)
                this.segments.push([x1, y1, x2, y2])
                this.lines.push(line)
            }
        })
    }

    /** Mirrored if asked, turned by angle around cx, cy, then shifted by dx, dy, as the monster would be */
    place = (cx: number, cy: number, angle: number, mirrored: boolean, dx: number, dy: number) => {
        for (let i = 0; i < this.lines.length; i++) {
            const [x1, y1, x2, y2] = this.segments[i]
            turnPointAround(x1, y1, cx, cy, angle, mirrored)
            const tx1 = turned.x
            const ty1 = turned.y
            turnPointAround(x2, y2, cx, cy, angle, mirrored)
            MoveLightning(this.lines[i], false, tx1 + dx, ty1 + dy, turned.x + dx, turned.y + dy)
        }
    }

    destroy = () => {
        for (const line of this.lines) {
            DestroyLightning(line)
        }
        this.lines = []
        this.segments = []
    }
}
