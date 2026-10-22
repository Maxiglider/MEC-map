import { createTimer } from 'Utils/mapUtils'
import { getUdgEscapers } from '../../../../globals'
import { Constants } from '../../01_libraries/Constants'
import { avoidSlideObstacles } from './SlideObstacles'

/**
 * The monsters of an obstacle type (-setMonsterObstacle) stop a walking hero too, as they do a sliding one: put back
 * at their edge at every check, it walks along them rather than through, and is pushed away by one coming onto it.
 *
 * A walking hero is its unit, which the engine moves on every machine alike: every machine checks it, from the
 * positions of the monsters every machine has, as the slide does for a hero that is a unit. The unit is put back with
 * SetUnitX/Y, which keeps its order: it goes on walking where it was told, along the obstacle.
 */
const WALK_OBSTACLES_CHECK_PERIOD = 0.02

const pushWalkingHeroOutOfObstacles = (escaperId: number) => {
    const escaper = getUdgEscapers().get(escaperId)

    if (!escaper || !escaper.getHero() || escaper.isSliding() || escaper.isHeroAsEffect() || !escaper.isAlive()) {
        return
    }

    const x = escaper.getHeroX()
    const y = escaper.getHeroY()
    const pastObstacles = avoidSlideObstacles(escaper, x, y, x, y)

    if (pastObstacles.x !== x || pastObstacles.y !== y) {
        escaper.moveHero(pastObstacles.x, pastObstacles.y, false)
    }
}

export const initWalkObstacles = () => {
    createTimer(WALK_OBSTACLES_CHECK_PERIOD, true, () => {
        for (let i = 0; i < Constants.NB_ESCAPERS; i++) {
            pushWalkingHeroOutOfObstacles(i)
        }
    })
}
