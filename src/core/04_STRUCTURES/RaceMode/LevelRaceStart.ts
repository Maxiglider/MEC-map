import { createTimer } from 'Utils/mapUtils'
import { Timer } from 'w3ts'
import { globals } from '../../../../globals'
import { ChangeTerrainType } from '../../07_TRIGGERS/Modify_terrain_Functions/Modify_terrain_functions'
import { Natives } from '../../wc3_natives_unsecured/Natives'
import type { Level } from '../Level/Level'
import { burningTileOriginals, clearBurningTile, setBurningTile } from '../TerrainType/TerrainBurn/BurningTiles'
import { computeBurnZone, computeStartZone, forEachNeighbour, makeKindOf } from '../TerrainType/TerrainBurn/BurnZone'
import { tileIndexTx, tileIndexTy, tileToWorldCenter } from '../Visibility/TileCoordinates'
import {
    getRaceModeDeathTerrain,
    getRaceModeLevelStartTimer,
    getRaceModeStartSound,
    isRaceModeActive,
} from './RaceMode'
import {
    clearRaceSkillObjectsOfLevel,
    resetRaceSkills,
    startRaceSkillCooldowns,
    startRaceSkillsCountdown,
} from './RaceSkills'
import { playRaceSound } from './RaceSounds'

const COUNTDOWN_PERIOD = 1
const GO_DISPLAY_TIME = 2

const TICK_SOUND = 'Sound\\Interface\\BattleNetTick.wav'

const FONT_SIZE = 24
/** The estimated width of a character at that font size, in world units: a text tag is drawn from its left end */
const CHAR_WIDTH = 26
/** How far under the top of the start rect the text stands */
const MARGIN_UNDER_TOP = 96

/**
 * The countdown of a level's race start, of as many seconds as the race mode's levelStartTimer: the slide tiles
 * touching its start zone and leading into the level, and the slide tiles up to levelStartTimer - 1 tiles beyond,
 * become death; then each second the farthest ring gets its slide back, the last one at "Go!". With a timer of 0,
 * nothing is laid and the race starts at once. Started at the level's start and at a team's revival, in the 'all' level progression only.
 *
 * The tiles taken are marked in BurningTiles, as the fire's are: a fire does not take them, never reads them as its
 * sources - so a burn terrain laid here does not spread - and whatever reads the terrain for good - the -smic export,
 * a terrain save's capture, a level's tiles - reads the slide they really are. They are walked through arrays only, in the order the flood reached them: the same on every machine.
 */
export class LevelRaceStart {
    /** The tiles taken, by ring, the nearest to the start first */
    private rings: number[][] = []
    /** The tiles of the rings this race took, not the ones a fire held already: only those get their slide back */
    private isHeld: { [tileIndex: number]: boolean | undefined } = {}
    private deathTerrainTypeId = 0
    /** The seconds counted down, read at prepare: a change of the setting waits for the next race start */
    private countdown = 0
    private tick = 0
    private timer: Timer | undefined
    private goTimer: Timer | undefined
    private textTag: texttag | undefined
    /** Prepared in the race mode, the skills waiting for the race to start */
    private areSkillsPending = false

    constructor(private readonly level: Level) {}

    /** The death tiles laid and the countdown started at once: a level start, a team revival */
    begin = () => {
        this.prepare()
        this.startCountdown()
    }

    /**
     * The death tiles laid, the countdown waiting for startCountdown: at the game start, until the last hero appears.
     * false when the race mode is off or nothing was laid.
     */
    prepare = (): boolean => {
        this.stop()

        if (!isRaceModeActive()) {
            return false
        }

        // the skills wait for the "Go!", or for startCountdown when there is nothing to count down
        resetRaceSkills()
        this.areSkillsPending = true

        // level 0 as a hub (-setHub) is no race: no countdown, no death terrain, the skills at once
        this.countdown = globals.isHub && this.level.getId() === 0 ? 0 : getRaceModeLevelStartTimer()

        // a timer of 0: nothing to lay, the race starts at once
        const deathTerrain = getRaceModeDeathTerrain()
        const start = this.level.getStart()
        const zone = this.countdown > 0 ? computeBurnZone(this.level) : undefined

        if (!deathTerrain || !start || !zone) {
            return false
        }

        this.deathTerrainTypeId = deathTerrain.getTerrainTypeId()

        const kindOf = makeKindOf()
        const startZone = computeStartZone(start, kindOf)
        const isTaken: { [tileIndex: number]: boolean | undefined } = {}
        let previousRing = startZone.tiles

        for (let ringId = 0; ringId < this.countdown; ringId++) {
            const ring: number[] = []

            for (const tileIndex of previousRing) {
                forEachNeighbour(tileIndex, neighbourIndex => {
                    if (
                        !isTaken[neighbourIndex] &&
                        !startZone.has[neighbourIndex] &&
                        zone.has[neighbourIndex] &&
                        kindOf(neighbourIndex) === 'slide'
                    ) {
                        isTaken[neighbourIndex] = true
                        ring.push(neighbourIndex)
                    }
                })
            }

            this.rings.push(ring)
            previousRing = ring
        }

        let hasTiles = false

        for (const ring of this.rings) {
            for (const tileIndex of ring) {
                // a fire holding it already makes it deadly: it keeps it
                if (burningTileOriginals[tileIndex] === undefined) {
                    const x = tileToWorldCenter(tileIndexTx(tileIndex))
                    const y = tileToWorldCenter(tileIndexTy(tileIndex))

                    setBurningTile(tileIndex, GetTerrainType(x, y), this.deathTerrainTypeId)
                    this.isHeld[tileIndex] = true
                    ChangeTerrainType(x, y, this.deathTerrainTypeId)
                    hasTiles = true
                }
            }
        }

        if (!hasTiles) {
            this.rings = []
        }

        return hasTiles
    }

    /** Counts down from the tiles prepare laid; with none, the race - and the cooldown of its skills - starts at once */
    startCountdown = () => {
        if (this.timer) {
            return
        }

        if (this.rings.length === 0) {
            // nothing laid - no death terrain, no slide at the start: the race starts at once
            this.startSkills()
            return
        }

        this.tick = 0
        this.showText(String(this.countdown), 255, 0, 0)
        playRaceSound(TICK_SOUND)
        this.timer = createTimer(COUNTDOWN_PERIOD, true, () => this.onTick())

        // a ring given back each tick, the "Go!" with the last one: the skills show how long they wait
        this.areSkillsPending && startRaceSkillsCountdown(this.rings.length * COUNTDOWN_PERIOD)
    }

    private onTick = () => {
        this.tick++

        const ring = this.rings.pop()
        ring && this.giveSlideBack(ring)

        if (this.rings.length > 0) {
            this.showText(String(this.countdown - this.tick), 255, 0, 0)
            playRaceSound(TICK_SOUND)
            return
        }

        this.timer?.destroy()
        this.timer = undefined
        this.showText('Go!', 0, 255, 0)
        playRaceSound(getRaceModeStartSound())
        this.goTimer = createTimer(GO_DISPLAY_TIME, false, () => this.destroyText())
        this.startSkills()
    }

    /** The cooldown of the skills starts with the race, once per prepare */
    private startSkills = () => {
        if (this.areSkillsPending) {
            this.areSkillsPending = false
            startRaceSkillCooldowns()
        }
    }

    /** Every tile still taken gets its slide back, the countdown and its text gone */
    stop = () => {
        this.timer?.destroy()
        this.timer = undefined
        this.areSkillsPending = false
        // the bananas and shells of the level go with its race: at its end, at a team revival
        clearRaceSkillObjectsOfLevel(this.level.getId())

        for (const ring of this.rings) {
            this.giveSlideBack(ring)
        }

        this.rings = []
        this.destroyText()
    }

    private giveSlideBack = (ring: number[]) => {
        for (const tileIndex of ring) {
            // a tile a fire held already is the fire's, even with the race's burn terrain
            if (!this.isHeld[tileIndex]) {
                continue
            }

            this.isHeld[tileIndex] = undefined

            const original = burningTileOriginals[tileIndex]
            const x = tileToWorldCenter(tileIndexTx(tileIndex))
            const y = tileToWorldCenter(tileIndexTy(tileIndex))

            // one painted over meanwhile - by a maker, a terrain save - keeps its new terrain
            if (original !== undefined && GetTerrainType(x, y) === this.deathTerrainTypeId) {
                ChangeTerrainType(x, y, original)
            }

            clearBurningTile(tileIndex)
        }
    }

    /** At the top middle of the start rect, for every player */
    private showText = (text: string, red: number, green: number, blue: number) => {
        const start = this.level.getStart()

        if (!start) {
            return
        }

        this.textTag = this.textTag ?? Natives.UCreateTextTag()
        SetTextTagTextBJ(this.textTag, text, FONT_SIZE)
        SetTextTagPos(
            this.textTag,
            start.getCenterX() - (text.length * CHAR_WIDTH) / 2,
            start.maxY - MARGIN_UNDER_TOP,
            0
        )
        SetTextTagColor(this.textTag, red, green, blue, 255)
        SetTextTagPermanent(this.textTag, true)
        SetTextTagVisibility(this.textTag, true)
    }

    private destroyText = () => {
        this.goTimer?.destroy()
        this.goTimer = undefined

        if (this.textTag) {
            DestroyTextTag(this.textTag)
            this.textTag = undefined
        }
    }
}
