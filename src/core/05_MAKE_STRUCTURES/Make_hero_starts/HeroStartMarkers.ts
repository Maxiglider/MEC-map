import { globals } from '../../../../globals'
import { Constants } from '../../01_libraries/Constants'
import type { Level } from '../../04_STRUCTURES/Level/Level'
import type { HeroStart } from '../../04_STRUCTURES/Level/LevelHeroStarts'
import { Natives } from '../../wc3_natives_unsecured/Natives'

/** Half transparent, the alpha of their vertex colour */
const MARKER_ALPHA = 127
const LOCUST_ABILITY_ID = FourCC('Aloc')
/** A font size, as SetTextTagTextBJ takes it, as the other text tags of MEC */
const NUMBER_FONT_SIZE = 6
const NUMBER_HEIGHT = 200

/**
 * The start positions of a level shown while -placeHeroesForStart places or deletes them: a fake hero at each, of the
 * neutral passive player, half transparent, facing the way its hero will, its number over its head. Made on every
 * machine, as the clicks that change them are synced; out of the game when the making stops.
 */
export class HeroStartMarkers {
    private level: Level
    private units: unit[] = []
    private numbers: texttag[] = []

    constructor(level: Level) {
        this.level = level
        this.refresh()
    }

    getLevel = () => this.level

    /** The fake heroes made again from the positions of the level */
    refresh = () => {
        this.clear()

        const starts = this.level.heroStarts.getAll()

        for (let i = 0; i < starts.length; i++) {
            this.show(starts[i], i + 1)
        }
    }

    private show = (start: HeroStart, number: number) => {
        const u = Natives.UCreateUnit(
            Natives.UPlayer(PLAYER_NEUTRAL_PASSIVE),
            Constants.HERO_TYPE_ID,
            start.x,
            start.y,
            start.facing
        )

        if (u) {
            // not to be selected, hit nor pushed: only seen
            UnitAddAbility(u, LOCUST_ABILITY_ID)
            SetUnitInvulnerable(u, true)
            SetUnitPathing(u, false)
            SetUnitX(u, start.x)
            SetUnitY(u, start.y)
            PauseUnit(u, true)
            SetUnitVertexColor(u, 255, 255, 255, MARKER_ALPHA)
            // as big as the heroes are: the scale -setHeroBaseScale gives them, or the one of their type
            const scale = globals.customHeroBaseScale
            scale !== undefined && SetUnitScale(u, scale, scale, scale)
            this.units.push(u)
        }

        const tag = CreateTextTag()

        if (tag) {
            SetTextTagTextBJ(tag, I2S(number) ?? '', NUMBER_FONT_SIZE)
            SetTextTagPos(tag, start.x, start.y, NUMBER_HEIGHT)
            SetTextTagPermanent(tag, true)
            SetTextTagVisibility(tag, true)
            this.numbers.push(tag)
        }
    }

    private clear = () => {
        for (const u of this.units) {
            RemoveUnit(u)
        }

        for (const tag of this.numbers) {
            DestroyTextTag(tag)
        }

        this.units = []
        this.numbers = []
    }

    destroy = () => {
        this.clear()
    }
}
