import { getUdgEscapers } from '../../../../globals'
import { GetLocZ } from '../../../Utils/LocationUtils'
import { errorHandler } from '../../../Utils/mapUtils'
import { IsIssuedOrder, StopUnit } from '../../01_libraries/Basic_functions'
import { Natives } from '../../wc3_natives_unsecured/Natives'

let teleTriggers: trigger[] = []
let onceOnly: boolean[] = []

export const ActivateTeleport = (hero: unit, onceOnlyB: boolean) => {
    let escaperId = GetUnitUserData(hero)
    DestroyTrigger(teleTriggers[escaperId])
    teleTriggers[escaperId] = CreateTrigger()
    TriggerAddAction(
        teleTriggers[escaperId],
        errorHandler(() => {
            const escaper = getUdgEscapers().get(escaperId)

            if (!escaper) {
                return
            }

            let hero: unit | null = Natives.UGetTriggerUnit()

            if (!IsIssuedOrder('smart')) {
                return
            }

            const x = GetOrderPointX()
            const y = GetOrderPointY()
            StopUnit(hero)
            // where it last was on a slide or walk terrain is kept: a hero teleported onto a death terrain in the race
            // mode revives there, as if it had not been teleported
            escaper.moveHero(x, y, true, true)

            // on the ground of the arrival, as a portal mob puts it (PortalMob): through the escaper, as a hero sliding
            // as an effect has a height of its own, and the slide reset there so that its next step measures no fall
            escaper.setHeroFlyHeight(0, 0)
            escaper.setLastZ(GetLocZ(x, y))
            escaper.setOldDiffZ(0)
            escaper.setSpeedZ(0)

            if (onceOnly[GetUnitUserData(hero)]) {
                DestroyTrigger(Natives.UGetTriggeringTrigger())
            }

            hero = null
        })
    )
    TriggerRegisterUnitEvent(teleTriggers[escaperId], hero, EVENT_UNIT_ISSUED_POINT_ORDER)
    onceOnly[escaperId] = onceOnlyB
}

export const DisableTeleport = (hero: unit) => {
    let escaperId = GetUnitUserData(hero)
    DestroyTrigger(teleTriggers[escaperId])
}
