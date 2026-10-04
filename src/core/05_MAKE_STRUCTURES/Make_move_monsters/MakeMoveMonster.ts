import { createEvent } from '../../../Utils/mapUtils'
import { DrawLine, setLineAlpha } from '../../01_libraries/Draw_lines'
import { Text } from '../../01_libraries/Text'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { MONSTER_NEAR_DIFF_MAX } from '../../04_STRUCTURES/Monster/MonsterArray'
import { Natives } from '../../wc3_natives_unsecured/Natives'
import { Make } from '../Make/Make'
import { MakeMoveMonsterAction } from '../MakeLastActions/MakeMoveMonsterAction'

/** How much of the ghost the maker sees through: 60% */
const GHOST_ALPHA = 102
const ABILITY_LOCUST = FourCC('Aloc')
const ABILITY_FORME_CORBEAU = FourCC('Amrf')
/** The copy of its patrol under the mouse: as the red lines of -debugRegions, in yellow */
const PATROL_LINE_COLOR = 'yellow'
const PATROL_LINE_WIDTH = 2

/**
 * -moveMonster: a first click picks a monster of the making level, which freezes where it stands; a second one is
 * where it goes. Every place it stands or goes to is shifted by as much as from where it froze to that click - an
 * immobile monster is put right there. Then the next monster. -cancel between the two clicks lets the monster go on.
 *
 * Between the two clicks, a ghost of the monster follows the mouse of the maker: a unit of the same type and skin,
 * facing the same way, seen only by the maker. It is a unit, and units are the same on every machine: it is made
 * and moved on all of them, moved by the mouse of the maker as the game carries it to everybody - only its
 * transparency is told apart, which nothing of the game reads.
 *
 * A monster that patrols has a copy of its patrol following the mouse with its ghost, in yellow: where its legs will
 * be once moved. Lines made and moved on every machine as the ghost is, and seen by the maker only.
 */
export class MakeMoveMonster extends Make {
    private monster: Monster | null = null
    /** Where its model was seen when it froze: what the clicks move, a hitbox offset putting it off its unit */
    private frozenX = 0
    private frozenY = 0
    /** That hitbox offset, by which the ghost unit stands off the cursor so that its model is under it */
    private offsetX = 0
    private offsetY = 0
    private ghost: unit | null = null
    private tMouseMove: trigger | null = null
    /** The legs of its patrol as they are, and the yellow copy drawn of each, shifted with the mouse */
    private patrolSegments: number[][] = []
    private patrolLines: lightning[] = []

    constructor(maker: unit) {
        super(maker, 'monsterMove')
    }

    doActions = () => {
        if (super.doBaseActions()) {
            if (!this.monster) {
                this.select()
                return
            }

            const monster = this.monster
            const level = this.escaper.getMakingLevel()
            const dx = this.orderX - this.frozenX
            const dy = this.orderY - this.frozenY

            this.release()

            if (monster.isDeleted() || !monster.u) {
                Text.erP(this.makerOwner, 'that monster is no longer on the map: click another one')
                return
            }

            monster.unfreeze()
            monster.moveBy(dx, dy)
            this.escaper.newAction(new MakeMoveMonsterAction(level, monster, dx, dy))
            Text.mkP(this.makerOwner, `monster moved by ${R2I(dx)} ${R2I(dy)}: click the next monster`)
        }
    }

    private select = () => {
        const monster = this.escaper.getMakingLevel().monsters.getMonsterNear(this.orderX, this.orderY)

        if (!monster || !monster.u) {
            Text.erP(this.makerOwner, 'no monster found near click location (max range: ' + MONSTER_NEAR_DIFF_MAX + ')')
            return
        }

        if (!monster.isMovable()) {
            Text.erP(this.makerOwner, 'this monster turns around another one: move that one instead')
            return
        }

        this.escaper.destroyCancelledActions()
        this.monster = monster
        const monsterType = monster.getMonsterType()
        this.offsetX = monsterType?.getHitboxOffsetX() ?? 0
        this.offsetY = monsterType?.getHitboxOffsetY() ?? 0
        this.frozenX = GetUnitX(monster.u) + this.offsetX
        this.frozenY = GetUnitY(monster.u) + this.offsetY
        monster.freeze()
        this.createGhost(monster.u)
        Text.mkP(this.makerOwner, 'click where the monster goes, -cancel to let it go')
    }

    private createGhost = (u: unit) => {
        const ghost = Natives.UCreateUnit(
            Natives.UPlayer(PLAYER_NEUTRAL_PASSIVE),
            GetUnitTypeId(u),
            this.orderX - this.offsetX,
            this.orderY - this.offsetY,
            GetUnitFacing(u)
        )
        BlzSetUnitSkin(ghost, BlzGetUnitSkin(u))
        SetUnitColor(ghost, GetPlayerColor(GetOwningPlayer(u)))
        UnitAddAbility(ghost, ABILITY_LOCUST)
        SetUnitPathing(ghost, false)
        SetUnitInvulnerable(ghost, true)
        PauseUnit(ghost, true)

        const scale = this.monster?.getMonsterType()?.getScale() ?? -1
        if (scale !== -1) {
            SetUnitScale(ghost, scale, scale, scale)
        }

        const flyHeight = GetUnitFlyHeight(u)
        if (flyHeight > 0) {
            UnitAddAbility(ghost, ABILITY_FORME_CORBEAU)
            SetUnitFlyHeight(ghost, flyHeight, 0)
        }

        // the one thing told apart between the machines: only the maker sees it, and through it
        SetUnitVertexColor(ghost, 255, 255, 255, GetLocalPlayer() === this.makerOwner ? GHOST_ALPHA : 0)

        this.ghost = ghost
        this.createPatrolLines()

        // the mouse of the maker travels to every machine while this event is listened to, and only then
        this.tMouseMove = createEvent({
            events: [t => TriggerRegisterPlayerEvent(t, this.makerOwner, EVENT_PLAYER_MOUSE_MOVE)],
            actions: [() => this.followMouse()],
        })
    }

    private followMouse = () => {
        const x = BlzGetTriggerPlayerMouseX()
        const y = BlzGetTriggerPlayerMouseY()

        // the cursor is not over the terrain (UI, minimap...)
        if (!this.ghost || (x === 0 && y === 0)) {
            return
        }

        SetUnitX(this.ghost, x - this.offsetX)
        SetUnitY(this.ghost, y - this.offsetY)
        this.placePatrolLines(x, y)
    }

    private createPatrolLines = () => {
        const isMaker = GetLocalPlayer() === this.makerOwner

        this.monster?.forEachPatrolSegment((x1, y1, x2, y2) => {
            const line = DrawLine(x1, y1, x2, y2, PATROL_LINE_COLOR, PATROL_LINE_WIDTH)
            if (line) {
                !isMaker && setLineAlpha(line, 0)
                this.patrolSegments.push([x1, y1, x2, y2])
                this.patrolLines.push(line)
            }
        })

        this.placePatrolLines(this.orderX, this.orderY)
    }

    /** Shifted by as much as the monster would be, the ghost standing at x, y */
    private placePatrolLines = (x: number, y: number) => {
        const dx = x - this.frozenX
        const dy = y - this.frozenY

        for (let i = 0; i < this.patrolLines.length; i++) {
            const [x1, y1, x2, y2] = this.patrolSegments[i]
            MoveLightning(this.patrolLines[i], false, x1 + dx, y1 + dy, x2 + dx, y2 + dy)
        }
    }

    /** The ghost and the mouse let go of; the monster is the caller's business */
    private release = () => {
        this.tMouseMove && DestroyTrigger(this.tMouseMove)
        this.tMouseMove = null
        this.ghost && RemoveUnit(this.ghost)
        this.ghost = null
        for (const line of this.patrolLines) {
            DestroyLightning(line)
        }
        this.patrolLines = []
        this.patrolSegments = []
        this.monster = null
    }

    cancelLastAction = () => {
        if (!this.monster) {
            return false
        }
        this.monster.unfreeze()
        this.release()
        Text.mkP(this.makerOwner, 'monster unselected')
        return true
    }

    /** Stopped between the two clicks: the monster goes on from where it froze */
    destroy() {
        super.destroy()
        this.monster?.unfreeze()
        this.release()
    }
}
