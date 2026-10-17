import { Constants } from 'core/01_libraries/Constants'
import { Make } from 'core/05_MAKE_STRUCTURES/Make/Make'
import { createEvent } from '../../../Utils/mapUtils'
import { Ascii2String } from '../../01_libraries/Ascii'
import { formatReal } from '../../01_libraries/Basic_functions'
import { udg_colorCode } from '../../01_libraries/Init_colorCodes'
import { Text } from '../../01_libraries/Text'
import type { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { MONSTER_NEAR_DIFF_MAX } from '../../04_STRUCTURES/Monster/MonsterArray'
import { MonsterTeleport } from '../../04_STRUCTURES/Monster/MonsterTeleport'
import { MonsterSpawn } from '../../04_STRUCTURES/MonsterSpawn/MonsterSpawn'
import { Natives } from '../../wc3_natives_unsecured/Natives'

/** A left button let go closer than this to where it was pressed is a click, not a drag (see MakeSelectMonsters) */
const DRAG_MIN_DISTANCE = 16

/**
 * -getMonsterInfo (gmi): the info of a monster of the making level, found by a right click or a left click near it, or
 * by the left button dragged around it alone. Without a monster near a click, the one of a monster spawn.
 *
 * The left button is read through EVENT_PLAYER_MOUSE_DOWN and _UP, which the game carries to every machine; the game
 * selects what the drag covers on the machine of the maker, whose hero is selected back once the button is let go.
 */
export class MakeGetMonsterInfo extends Make {
    /** Where the left button was pressed over the terrain, null while it is not or was pressed elsewhere */
    private dragStart: { x: number; y: number } | null = null
    private tLeftDown: trigger | null
    private tLeftUp: trigger | null

    constructor(maker: unit) {
        super(maker, 'getMonsterInfo', false)

        this.tLeftDown = createEvent({
            events: [t => TriggerRegisterPlayerEvent(t, this.makerOwner, EVENT_PLAYER_MOUSE_DOWN)],
            actions: [() => this.onLeftDown()],
        })
        this.tLeftUp = createEvent({
            events: [t => TriggerRegisterPlayerEvent(t, this.makerOwner, EVENT_PLAYER_MOUSE_UP)],
            actions: [() => this.onLeftUp()],
        })
    }

    doActions = () => {
        if (super.doBaseActions()) {
            this.displayAt()
        }
    }

    private onLeftDown = () => {
        if (Natives.UBlzGetTriggerPlayerMouseButton() !== MOUSE_BUTTON_TYPE_LEFT) {
            return
        }

        const x = BlzGetTriggerPlayerMouseX()
        const y = BlzGetTriggerPlayerMouseY()
        // the cursor is not over the terrain (UI, minimap...)
        this.dragStart = x !== 0 || y !== 0 ? { x, y } : null
    }

    private onLeftUp = () => {
        if (Natives.UBlzGetTriggerPlayerMouseButton() !== MOUSE_BUTTON_TYPE_LEFT) {
            return
        }

        const start = this.dragStart
        this.dragStart = null
        if (!start) {
            return
        }

        if (this.maker && GetLocalPlayer() === this.makerOwner) {
            ClearSelection()
            SelectUnit(this.maker, true)
        }

        const x = BlzGetTriggerPlayerMouseX()
        const y = BlzGetTriggerPlayerMouseY()
        if (x === 0 && y === 0) {
            return
        }

        if (Math.abs(x - start.x) < DRAG_MIN_DISTANCE && Math.abs(y - start.y) < DRAG_MIN_DISTANCE) {
            this.orderX = x
            this.orderY = y
            this.displayAt()
            return
        }

        const monsters = this.escaper.getMakingLevel().monsters.getMonstersInRect(start.x, start.y, x, y)
        if (monsters.length !== 1) {
            Text.erP(
                this.makerOwner,
                monsters.length === 0
                    ? 'no monster found in this rectangle'
                    : I2S(monsters.length) + ' monsters in this rectangle: draw it around a single one'
            )
            return
        }

        // its info told from where it stands
        const widget = monsters[0].getWidget()
        this.orderX = widget ? GetWidgetX(widget) : x
        this.orderY = widget ? GetWidgetY(widget) : y
        this.displayAt(monsters[0])
    }

    destroy() {
        super.destroy()
        this.tLeftDown && DestroyTrigger(this.tLeftDown)
        this.tLeftUp && DestroyTrigger(this.tLeftUp)
        this.tLeftDown = null
        this.tLeftUp = null
    }

    /** The info of that monster, or of the one nearest orderX, orderY, or of a monster spawn there */
    private displayAt = (found?: Monster) => {
        const level = this.escaper.getMakingLevel()
        const monster = found ?? level.monsters.getMonsterNear(this.orderX, this.orderY)

        const widget = monster?.getWidget()
        if (!monster || !widget) {
            if (!this.findAndDisplayMonsterSpawnInfo()) {
                Text.erP(
                    this.makerOwner,
                    'No monster found near click location (max range: ' + MONSTER_NEAR_DIFF_MAX + ')'
                )
            }
            return
        }

        const monsterType = monster.getMonsterType()
        const xMob = GetWidgetX(widget)
        const yMob = GetWidgetY(widget)
        const distance = R2I(SquareRoot((this.orderX - xMob) ** 2 + (this.orderY - yMob) ** 2))

        Text.DisplayLineToPlayer(this.makerOwner)
        Text.P_timed(
            this.makerOwner,
            Constants.TERRAIN_DATA_DISPLAY_TIME,
            udg_colorCode[Constants.TEAL] + '--- Monster Info ---'
        )

        // Monster Type Info
        if (monsterType) {
            const space = '   '
            let display = udg_colorCode[Constants.RED] + 'Type: ' + monsterType.label
            if (monsterType.theAlias) {
                display += ' (' + monsterType.theAlias + ')'
            }
            Text.P_timed(this.makerOwner, Constants.TERRAIN_DATA_DISPLAY_TIME, display)

            display =
                udg_colorCode[Constants.GREY] +
                (monsterType.isDestructable() ? 'Destructable: ' : 'Unit: ') +
                Ascii2String(monsterType.getUnitTypeId())
            if (monsterType.isDestructable()) {
                display +=
                    space +
                    'Variation: ' +
                    I2S(monster.getDestructableVariation()) +
                    '/' +
                    I2S(monsterType.getDestructableNumberOfVariations())
            }
            display += space + 'Speed: ' + I2S(R2I(monsterType.getUnitMoveSpeed()))
            display += space + 'Immolation: ' + monsterType.getImmolationRadiusStr()
            const hitbox = monsterType.getHitboxSize()
            if (hitbox) {
                display += space + 'Hitbox: ' + I2S(R2I(hitbox.width)) + ' ' + I2S(R2I(hitbox.height))
            }
            Text.P_timed(this.makerOwner, Constants.TERRAIN_DATA_DISPLAY_TIME, display)

            const monsterSkin = monster.getMonsterSkin()
            if (monsterSkin !== undefined) {
                const skinDisplay = udg_colorCode[Constants.GREY] + 'Skin: ' + Ascii2String(monsterSkin)
                Text.P_timed(this.makerOwner, Constants.TERRAIN_DATA_DISPLAY_TIME, skinDisplay)
            }

            const scale = monsterType.getScale()
            const height = monsterType.getHeight()
            display = udg_colorCode[Constants.GREY] + 'Scale: ' + (scale === -1 ? 'default' : R2S(scale))
            display += space + 'Height: ' + (height === -1 ? 'default' : I2S(R2I(height)))
            if (monsterType.isClickable()) {
                display += space + 'Clickable: ' + I2S(monsterType.getMaxLife() / 10000)
            }
            if (monsterType.isWanderable()) {
                display += space + 'Wanderable'
            }
            Text.P_timed(this.makerOwner, Constants.TERRAIN_DATA_DISPLAY_TIME, display)
        }

        // Monster Instance Info
        let instanceInfo = udg_colorCode[Constants.GREY] + 'ID: ' + I2S(monster.getId())
        instanceInfo += '   Life: ' + I2S(monster.getLife())
        instanceInfo += '   Distance: ' + I2S(distance)
        if (monster instanceof MonsterTeleport) {
            // how long it stays at each of its places (-setUnitTeleportPeriod)
            instanceInfo += '   Teleport Period: ' + formatReal(monster.getPeriod()) + 's'
        }
        Text.P_timed(this.makerOwner, Constants.TERRAIN_DATA_DISPLAY_TIME, instanceInfo)

        // Attack Ground Info
        if (monster.hasAttackGroundPos()) {
            const attackDelay = monster.getAttackGroundDelay()
            const attackDelayInfo = udg_colorCode[Constants.GREY] + 'Attack Ground Delay: ' + R2S(attackDelay) + 's'
            Text.P_timed(this.makerOwner, Constants.TERRAIN_DATA_DISPLAY_TIME, attackDelayInfo)
        }

        // Position
        const posInfo = udg_colorCode[Constants.GREY] + 'Position: (' + I2S(R2I(xMob)) + ', ' + I2S(R2I(yMob)) + ')'
        Text.P_timed(this.makerOwner, Constants.TERRAIN_DATA_DISPLAY_TIME, posInfo)

        // Monster properties
        const clearMob = monster.getClearMob()
        const portalMob = monster.getPortalMob()
        const circleMob = monster.getCircleMob()
        const jumpPad = monster.getJumpPad()

        if (clearMob || portalMob || circleMob || jumpPad) {
            let propertiesInfo = udg_colorCode[Constants.TEAL] + 'Properties: '
            const props: string[] = []
            if (clearMob) props.push('ClearMob')
            if (portalMob) props.push('PortalMob')
            if (circleMob) props.push('CircleMob')
            if (jumpPad) props.push('JumpPad')
            propertiesInfo += props.join(', ')
            Text.P_timed(this.makerOwner, Constants.TERRAIN_DATA_DISPLAY_TIME, propertiesInfo)

            if (clearMob) {
                const disableDuration = clearMob.getDisableDuration()
                const clearMobEffect = clearMob.getClearMobSpecialEffect()
                const blockMobEffect = clearMob.getBlockMobSpecialEffect()

                // Display disable duration if set
                if (disableDuration !== 0) {
                    const clearMobInfo =
                        udg_colorCode[Constants.GREY] + '  Disable Duration: ' + R2S(disableDuration) + 's'
                    Text.P_timed(this.makerOwner, Constants.TERRAIN_DATA_DISPLAY_TIME, clearMobInfo)
                }

                if (clearMobEffect || blockMobEffect) {
                    if (clearMobEffect) {
                        const effectInfo = udg_colorCode[Constants.GREY] + '  Clear Effect: ' + clearMobEffect
                        Text.P_timed(this.makerOwner, Constants.TERRAIN_DATA_DISPLAY_TIME, effectInfo)
                    }

                    if (blockMobEffect) {
                        const effectInfo = udg_colorCode[Constants.GREY] + '  Block Effect: ' + blockMobEffect
                        Text.P_timed(this.makerOwner, Constants.TERRAIN_DATA_DISPLAY_TIME, effectInfo)
                    }
                }
            }

            if (jumpPad !== undefined) {
                const jumpPadEffect = monster.getJumpPadEffect()
                let jumpPadInfo = udg_colorCode[Constants.GREY] + '  Jump Height: ' + R2S(jumpPad)

                if (jumpPadEffect) {
                    jumpPadInfo += '   Effect: ' + jumpPadEffect
                }

                Text.P_timed(this.makerOwner, Constants.TERRAIN_DATA_DISPLAY_TIME, jumpPadInfo)
            }

            if (portalMob) {
                const portalEffect = portalMob.getPortalEffect()
                const portalEffectDuration = portalMob.getPortalEffectDuration()
                const freezeDuration = portalMob.getFreezeDuration()

                let portalInfo = udg_colorCode[Constants.GREY] + '  Freeze Duration: ' + R2S(freezeDuration) + 's'
                Text.P_timed(this.makerOwner, Constants.TERRAIN_DATA_DISPLAY_TIME, portalInfo)

                if (portalEffect) {
                    const effectInfo =
                        udg_colorCode[Constants.GREY] +
                        '  Portal Effect: ' +
                        portalEffect +
                        '   Duration: ' +
                        R2S(portalEffectDuration) +
                        's'
                    Text.P_timed(this.makerOwner, Constants.TERRAIN_DATA_DISPLAY_TIME, effectInfo)
                }
            }
        }

        // Monster class
        const className = udg_colorCode[Constants.GREY] + 'Class: ' + monster.constructor.name
        Text.P_timed(this.makerOwner, Constants.TERRAIN_DATA_DISPLAY_TIME, className)
    }

    findAndDisplayMonsterSpawnInfo = () => {
        const monsterUnit = this.escaper
            .getMakingLevel()
            .monsterSpawns.getActiveMonsterUnitNear(this.orderX, this.orderY)
        if (monsterUnit) {
            const monsterSpawn = MonsterSpawn.anyMonsterUnitId2MonsterSpawn.get(GetHandleId(monsterUnit))
            if (monsterSpawn) {
                Text.P_timed(
                    this.makerOwner,
                    Constants.TERRAIN_DATA_DISPLAY_TIME,
                    udg_colorCode[Constants.TEAL] + '--- Monster belongs to a monster spawn ---'
                )

                monsterSpawn.displayForPlayer(this.makerOwner, true)
                return true
            }
        }

        return false
    }
}
