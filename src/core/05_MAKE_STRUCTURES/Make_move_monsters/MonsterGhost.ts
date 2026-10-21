import { GetLocZ } from '../../../Utils/LocationUtils'
import { DrawLine, setLineAlpha } from '../../01_libraries/Draw_lines'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import type { MonsterType } from '../../04_STRUCTURES/Monster/MonsterType'
import { getMonsterWidgetFacing } from '../../04_STRUCTURES/Monster/MonsterWidget'
import { turned, turnPointAround } from '../../04_STRUCTURES/Monster/TurnAround'
import { Natives } from '../../wc3_natives_unsecured/Natives'

/** How much of the ghost the maker sees through: 60% */
const GHOST_ALPHA = 102
const ABILITY_LOCUST = FourCC('Aloc')
const ABILITY_FORME_CORBEAU = FourCC('Amrf')
/** The copy of its patrol under the mouse: as the red lines of -debugRegions, in yellow */
export const PATROL_LINE_COLOR = 'yellow'
export const PATROL_LINE_WIDTH = 2

/**
 * Where a monster stands on the map, its unit or its destructable: undefined when it has neither. A destructable is
 * where it was asked to stand, not where the game laid it: its ghost, made from there, is then laid by the game where
 * the destructable will be once moved, both rounded alike to the grid of pathing.
 */
export const getMonsterWidgetPlace = (monster: Monster) => {
    const widget = monster.getWidget()
    if (!widget) {
        return undefined
    }

    const asked = monster.d ? monster.getDestructableAskedPlace() : undefined
    return {
        x: asked ? asked.x : GetWidgetX(widget),
        y: asked ? asked.y : GetWidgetY(widget),
        facing: getMonsterWidgetFacing(widget),
    }
}

/**
 * What a ghost looks like: a monster of the map (-moveMonster), its unit copied, or a monster type, for a monster about
 * to be made (-createMonster...)
 */
export type GhostModel = {
    mt: MonsterType | undefined
    /** The unit of the monster, copied: its type, skin, colour and flying height */
    unit: unit | undefined
    isDestructable: boolean
    destructableVariation: number
    /** A unit of that type, neither a monster nor a monster type: a hero (-placeHeroesForStart) */
    unitTypeId?: number
    /** The scale of that unit, undefined for the one of its type */
    unitScale?: number
}

export const ghostModelOfMonster = (monster: Monster): GhostModel => ({
    mt: monster.getMonsterType(),
    unit: monster.u,
    isDestructable: !monster.u && !!monster.d,
    destructableVariation: monster.getDestructableVariation(),
})

/** A unit of that type as it will be made, a hero say */
export const ghostModelOfUnitType = (unitTypeId: number, unitScale?: number): GhostModel => ({
    mt: undefined,
    unit: undefined,
    isDestructable: false,
    destructableVariation: 0,
    unitTypeId,
    unitScale,
})

/** A monster of that type as it will be made: its first variation for a destructable, drawn at random then */
export const ghostModelOfMonsterType = (mt: MonsterType): GhostModel => ({
    mt,
    unit: undefined,
    isDestructable: mt.isDestructable(),
    destructableVariation: 0,
})

/**
 * A ghost of a monster (-moveMonster), or of one about to be made (-createMonster...), seen only by the maker and
 * through. It is made and moved on every machine alike - only its transparency is told apart, which nothing of the game
 * reads:
 * - for a monster standing as a unit, a unit of the same type and skin, facing the same way;
 * - for one standing as a destructable, a destructable of the same type, variation, scale and height. A destructable
 *   can neither move nor turn: it is made again each time the ghost goes elsewhere or turns.
 */
export class MonsterGhost {
    private model: GhostModel
    private makerOwner: player
    private u: unit | null = null
    private d: destructable | null = null
    private x: number
    private y: number
    private facing: number

    constructor(model: GhostModel, x: number, y: number, facing: number, makerOwner: player) {
        this.model = model
        this.makerOwner = makerOwner
        this.x = x
        this.y = y
        this.facing = facing

        if (model.isDestructable) {
            this.d = this.createDestructable()
        } else if (model.unit || model.mt || model.unitTypeId !== undefined) {
            this.u = this.createUnit()
        }
    }

    place = (x: number, y: number, facing: number) => {
        const moved = x !== this.x || y !== this.y
        const turned = facing !== this.facing
        this.x = x
        this.y = y
        this.facing = facing

        if (this.u) {
            if (moved) {
                SetUnitX(this.u, x)
                SetUnitY(this.u, y)
            }
            turned && BlzSetUnitFacingEx(this.u, facing)
        } else if (this.d && (moved || turned)) {
            RemoveDestructable(this.d)
            this.d = this.createDestructable()
        }
    }

    destroy = () => {
        this.u && RemoveUnit(this.u)
        this.u = null
        this.d && RemoveDestructable(this.d)
        this.d = null
    }

    private alpha = () => (GetLocalPlayer() === this.makerOwner ? GHOST_ALPHA : 0)

    private createUnit = () => {
        const { mt, unit: u } = this.model
        const ghost = Natives.UCreateUnit(
            Natives.UPlayer(PLAYER_NEUTRAL_PASSIVE),
            u ? GetUnitTypeId(u) : mt ? mt.getUnitTypeId() : this.model.unitTypeId!,
            this.x,
            this.y,
            this.facing
        )
        if (u) {
            // a switch of skin takes its shadow from the unit, as from a monster without one: through a skin of
            // another model first, the one of the monster then. Before its scale, which a switch of skin gives back to
            // its model's.
            const skin = BlzGetUnitSkin(u)
            BlzSetUnitSkin(ghost, skin === FourCC('hpea') ? FourCC('hfoo') : FourCC('hpea'))
            BlzSetUnitSkin(ghost, skin)
            SetUnitColor(ghost, GetPlayerColor(GetOwningPlayer(u)))
        } else {
            // a monster about to be made: without shadow, which a switch of skin takes away as above
            const skin = BlzGetUnitSkin(ghost)
            BlzSetUnitSkin(ghost, skin === FourCC('hpea') ? FourCC('hfoo') : FourCC('hpea'))
            BlzSetUnitSkin(ghost, skin)

            // the colour of its type, which the monster will wear
            if (mt && mt.getBaseColorId() >= 0) {
                SetUnitColor(
                    ghost,
                    mt.getBaseColorId() === 0 ? PLAYER_COLOR_RED : Natives.UConvertPlayerColor(mt.getBaseColorId())
                )
            }
        }
        UnitAddAbility(ghost, ABILITY_LOCUST)
        SetUnitPathing(ghost, false)
        SetUnitInvulnerable(ghost, true)
        PauseUnit(ghost, true)

        const scale = mt?.getScale() ?? this.model.unitScale ?? -1
        if (scale !== -1) {
            SetUnitScale(ghost, scale, scale, scale)
        }

        const flyHeight = u ? GetUnitFlyHeight(u) : mt && mt.getHeight() !== -1 ? mt.getHeight() : 0
        if (flyHeight > 0) {
            UnitAddAbility(ghost, ABILITY_FORME_CORBEAU)
            SetUnitFlyHeight(ghost, flyHeight, 0)
        }

        // the one thing told apart between the machines: only the maker sees it, and through it
        SetUnitVertexColor(ghost, 255, 255, 255, this.alpha())
        return ghost
    }

    /** As Monster.createDestructable makes the one of the monster */
    private createDestructable = () => {
        const mt = this.model.mt
        if (!mt) {
            return null
        }

        const scale = mt.getScale() === -1 ? 1 : mt.getScale()
        const height = mt.getHeight() === -1 ? 0 : mt.getHeight()
        const variation = this.model.destructableVariation
        const facing = this.facing === -1 ? 0 : this.facing
        const d =
            height === 0
                ? CreateDestructable(mt.getUnitTypeId(), this.x, this.y, facing, scale, variation)
                : CreateDestructableZ(
                      mt.getUnitTypeId(),
                      this.x,
                      this.y,
                      GetLocZ(this.x, this.y) + height,
                      facing,
                      scale,
                      variation
                  )

        if (!d) {
            return null
        }
        SetDestructableInvulnerable(d, true)
        // the one thing told apart between the machines: only the maker sees it, and through it
        SetDestructableVertexColor(d, 255, 255, 255, this.alpha())
        return d
    }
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
