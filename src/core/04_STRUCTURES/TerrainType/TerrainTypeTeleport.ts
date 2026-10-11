import { GetLocZ } from 'Utils/LocationUtils'
import { forRange } from 'Utils/mapUtils'
import { AutoContinueAfterSliding } from 'core/07_TRIGGERS/Slide_and_CheckTerrain_triggers/Auto_continue_after_sliding'
import { getUdgLevels } from '../../../../globals'
import { ReplaceBackslahsesInLinks, StopUnit } from '../../01_libraries/Basic_functions'
import { Constants } from '../../01_libraries/Constants'
import { udg_colorCode } from '../../01_libraries/Init_colorCodes'
import { Text } from '../../01_libraries/Text'
import type { Escaper } from '../Escaper/Escaper'
import type { Level } from '../Level/Level'
import { DISPLAY_SPACE, TerrainType } from './TerrainType'

const COLOR_TERRAIN_TELEPORT = udg_colorCode[Constants.LIGHTBLUE]

/**
 * A hero touching it stops there, under the teleport effect, for the time to teleport; then it is taken back to the last
 * place it was seen on the ground of a walk terrain (Escaper.getLastWalkGround) - without one yet, to the start of its
 * level - where it cannot move for the freeze time. Started from the terrain check every machine runs, so every machine runs the same timers.
 */
export class TerrainTypeTeleport extends TerrainType {
    private teleportEffectStr: string = ''
    private timeToTeleport: number
    private freezeTime: number
    /** One per escaper, for the wait before the teleport and then for the freeze */
    private timers: timer[] = []
    /** The level the hero touched it in: taken to another one meanwhile, it is not taken back */
    private touchLevels: (Level | undefined)[] = []

    constructor(
        label: string,
        terrainTypeId: number,
        teleportEffectStr: string,
        timeToTeleport: number,
        freezeTime: number
    ) {
        super(label, terrainTypeId, null, 'teleport', 0, 1)

        this.setTeleportEffectStr(teleportEffectStr)
        this.timeToTeleport = timeToTeleport
        this.freezeTime = freezeTime
        forRange(Constants.NB_ESCAPERS, i => (this.timers[i] = CreateTimer()))
    }

    getTeleportEffectStr = () => this.teleportEffectStr
    setTeleportEffectStr = (teleportEffectStr: string) => {
        this.teleportEffectStr = ReplaceBackslahsesInLinks(teleportEffectStr)
    }

    getTimeToTeleport = () => this.timeToTeleport
    setTimeToTeleport = (timeToTeleport: number): boolean => {
        if (timeToTeleport < 0) {
            return false
        }
        this.timeToTeleport = timeToTeleport
        return true
    }

    getFreezeTime = () => this.freezeTime
    setFreezeTime = (freezeTime: number): boolean => {
        if (freezeTime < 0) {
            return false
        }
        this.freezeTime = freezeTime
        return true
    }

    /** The hero touched it: it waits there, then is taken back. Its slide is stopped already */
    teleportEscaper = (escaper: Escaper) => {
        const escaperId = escaper.getId()

        escaper.enableCheckTerrain(false)
        escaper.pause(true)
        escaper.createTerrainKillEffect(this.teleportEffectStr)
        this.touchLevels[escaperId] = getUdgLevels().getCurrentLevel(escaper)

        TimerStart(this.timers[escaperId], this.timeToTeleport, false, () => this.onTimeToTeleportEnd(escaper))
    }

    private onTimeToTeleportEnd = (escaper: Escaper) => {
        const escaperId = escaper.getId()
        const hero = escaper.getHero()
        if (!hero || !escaper.isAlive()) {
            this.release(escaper)
            return
        }

        const level = getUdgLevels().getCurrentLevel(escaper)
        const walkGround = escaper.getLastWalkGround()
        // drawn on every machine alike: this runs on all of them
        const arrival = walkGround ?? (level.getStart() && { x: level.getStartRandomX(), y: level.getStartRandomY() })

        if (arrival && this.touchLevels[escaperId] === level) {
            // the last click made while sliding is forgotten, or arriving on the walk terrain would replay it
            AutoContinueAfterSliding.ClearLastClickSave(escaperId)
            StopUnit(hero)
            escaper.moveHero(arrival.x, arrival.y)

            // the ground of the arrival, not of where it came from, so that no fall is measured
            escaper.setHeroFlyHeight(0, 0)
            escaper.setLastZ(GetLocZ(arrival.x, arrival.y))
            escaper.setOldDiffZ(0)
            escaper.setSpeedZ(0)
        }

        // the terrain under it is read again at once, while it stays frozen
        escaper.enableCheckTerrain(true)

        if (this.freezeTime > 0) {
            TimerStart(this.timers[escaperId], this.freezeTime, false, () => this.release(escaper))
        } else {
            this.release(escaper)
        }
    }

    private release = (escaper: Escaper) => {
        escaper.destroyTerrainKillEffect()
        escaper.pause(false)
    }

    /** It is revived meanwhile: nothing of the teleport goes on */
    abortTeleportEscaper = (escaper: Escaper) => {
        const escaperId = escaper.getId()

        if (TimerGetRemaining(this.timers[escaperId]) > 0) {
            PauseTimer(this.timers[escaperId])
            this.release(escaper)
        }
    }

    getColor = () => {
        return COLOR_TERRAIN_TELEPORT
    }

    toText = (): string => {
        return (
            this.baseTextForDisplay() +
            R2S(this.timeToTeleport) +
            DISPLAY_SPACE +
            this.teleportEffectStr +
            DISPLAY_SPACE +
            'freeze: ' +
            R2S(this.freezeTime) +
            //display cliff class
            DISPLAY_SPACE +
            'cliff' +
            I2S(this.cliffClassId)
        )
    }

    displayForPlayer = (p: player) => {
        Text.P_timed(p, Constants.TERRAIN_DATA_DISPLAY_TIME, this.toText())
    }

    toJson() {
        const output = super.toJson()

        output['teleportEffect'] = this.teleportEffectStr
        output['timeToTeleport'] = this.timeToTeleport
        output['freezeTime'] = this.freezeTime

        return output
    }

    destroy = () => {
        forRange(Constants.NB_ESCAPERS, i => DestroyTimer(this.timers[i]))
    }
}
