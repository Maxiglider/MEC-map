import { Constants } from 'core/01_libraries/Constants'
import { progressionUtils } from 'Utils/ProgressionUtils'
import { getUdgEscapers, globals } from '../../../../globals'
import { StopUnit } from '../../01_libraries/Basic_functions'
import { ChangeAllTerrains } from '../../07_TRIGGERS/Triggers_to_modify_terrains/Change_all_terrains'
import { Escaper } from '../Escaper/Escaper'
import { getGameConstant } from '../GameConstants/GameConstants'
import type { Level } from './Level'
import { sameLevelProgression } from './LevelProgression'

/**
 * Whether the hero is taken back to the start: every one but the hero who finished the level, unless
 * MEC_core.setForceReviveAtStart or -setGameConstant teleportWinnerAtEndOfLevels sends it too
 */
const isTakenToStart = (escaper: Escaper, revivingFinisher: Escaper | undefined, finished?: boolean) =>
    escaper !== revivingFinisher ||
    !finished ||
    globals.forceReviveAtStart ||
    getGameConstant('teleportWinnerAtEndOfLevels')

export const checkPointReviveHeroes = (
    levelForRevining: Level,
    revivingFinisher: Escaper | undefined,
    finished?: boolean
) => {
    // a level transition: the positions of -placeHeroesForStart given anew to heroes drawn at random
    levelForRevining.heroStarts.draw()

    for (let i = 0; i < Constants.NB_ESCAPERS; i++) {
        const escaper = getUdgEscapers().get(i)

        if (escaper) {
            // every living hero the checkpoint concerns, the one who reached it included, gets its full life back
            const hero = escaper.getHero()
            if (hero && escaper.isAlive() && (!revivingFinisher || sameLevelProgression(revivingFinisher, escaper))) {
                SetUnitState(hero, UNIT_STATE_LIFE, GetUnitState(hero, UNIT_STATE_MAX_LIFE))
            }

            if (isTakenToStart(escaper, revivingFinisher, finished)) {
                const unit = escaper.getHero()

                if (revivingFinisher && !sameLevelProgression(revivingFinisher, escaper)) {
                    continue
                }

                // Out of the effect mode first, on every machine alike: what follows then moves, turns
                // and stops the unit itself. Moved while its effect still stood in, a hero took back the
                // facing each machine saw that effect with, and its player was kicked.
                escaper.setHeroAsEffect(false)

                const heroStart = levelForRevining.heroStarts.getOf(escaper.getId())

                if (!escaper.reviveAtStart(heroStart)) {
                    if (heroStart) {
                        escaper.moveHero(heroStart.x, heroStart.y)
                        escaper.turnInstantly(heroStart.facing)
                    } else {
                        escaper.moveHero(levelForRevining.getStartRandomX(), levelForRevining.getStartRandomY())
                        escaper.moveCameraToHeroIfNecessary()
                    }

                    unit && StopUnit(unit)

                    escaper.pause(true)
                    escaper.setLastZ(0)
                    escaper.setOldDiffZ(0)
                    escaper.setSpeedZ(0)
                }

                // revived or taken there, the camera on it rather than on the start rect
                heroStart && escaper.moveCameraToHero()

                unit && SetUnitFlyHeight(unit, 0, 0)
                escaper.enableSlide(false)
            }

            progressionUtils.resetPlayerCurrentLevelProgression(escaper)
        }
    }

    TriggerSleepAction(1)

    for (let i = 0; i < Constants.NB_ESCAPERS; i++) {
        const escaper = getUdgEscapers().get(i)
        if (escaper && isTakenToStart(escaper, revivingFinisher, finished)) {
            escaper.pause(false)
        }
    }

    if (ChangeAllTerrains.udg_changeAllTerrainsAtRevive) {
        TriggerSleepAction(1.0)
        ChangeAllTerrains.ChangeAllTerrains('normal')
    }
}
