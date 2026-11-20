import { Constants } from 'core/01_libraries/Constants'
import { Text } from 'core/01_libraries/Text'
import { MemoryHandler } from 'Utils/MemoryHandler'
import { Timer } from 'w3ts'
import { udg_monsters } from '../../../../globals'
import { ServiceManager } from '../../../Services'
import { GetLocZ } from '../../../Utils/LocationUtils'
import { createTimer } from '../../../Utils/mapUtils'
import { DrawLine, setLineAlpha } from '../../01_libraries/Draw_lines'
import { ColorString2Id } from '../../01_libraries/Init_colorCodes'
import { IsColorString } from '../../06_COMMANDS/Helpers/Command_functions'
import {
    collisionLandmarkZOffset,
    createCollisionLandmark,
    destroyCollisionLandmark,
    isAnyoneDisplayingCollisionLandmarks,
    isLocallyDisplayingCollisionLandmarks,
} from '../../07_TRIGGERS/CollisionLandmarks/CollisionLandmarkEffect'
import { refreshMortarSensor, removeMortarSensor } from '../../08_GAME/Death/MortarSplash'
import { hooks } from '../../API/GeneralHooks'
import { CombineHooks } from '../../API/MecHookArray'
import { Natives } from '../../wc3_natives_unsecured/Natives'
import { Escaper } from '../Escaper/Escaper'
import { Level } from '../Level/Level'
import { CircleMob } from '../Monster_properties/CircleMob'
import { ClearMob } from '../Monster_properties/ClearMob'
import { PortalMob } from '../Monster_properties/PortalMob'
import type { RectangleRegion } from '../Region/RectangleRegion'
import type { ContactAreaBuilder } from './ContactChunks'
import { forgetMonsterInChunks, registerMonsterInChunks, unregisterMonsterFromChunks } from './ContactChunks'
import { computeHitboxCorners } from './HitboxGeometry'
import { hitboxCenter } from './HitboxOffset'
import { isImmolationSystemEnabled } from './Immolation_system'
import { onMonsterTypeUnitAppears } from './Monster_animation'
import { MonsterType } from './MonsterType'
import {
    getMonsterWidgetFacing,
    isMonsterWidgetStanding,
    registerMonsterDestructable,
    unregisterMonsterDestructable,
} from './MonsterWidget'
import { monstersClickable } from './trig_Monsters_clickable_set_life'

/** How a hitbox is drawn by -debugCollisions, as the ones of the immobile monsters and of the doors */
const HITBOX_LINE_COLOR = 'green'
const HITBOX_LINE_WIDTH = 1

/** Some circle mob shapes reach well past their radius, so the circle is taken generously */
const CIRCLE_MOB_REACH_FACTOR = 5

const LIVES_EARNED_SOUND_PATH = 'Sound/Interface/SecretFound.wav'
const LIVES_EARNED_SOUND_DURATION = 2525

export abstract class Monster {
    public static forceUnitTypeIdForNextMonster = 0

    public static forceXforNextMonster = 0
    public static forceYforNextMonster = 0
    public static forceX1forNextMonster = 0
    public static forceY1forNextMonster = 0
    public static forceX2forNextMonster = 0
    public static forceY2forNextMonster = 0

    public static DISABLE_TRANSPARENCY = 80

    public static lastInstanceId = -1

    id: number
    u?: unit
    /**
     * What it stands as, in place of its unit, when its type is a destructable (see createDestructable). Only ever one
     * of u and d: getWidget() gives whichever it has.
     */
    d?: destructable
    /** The variation of its destructable, drawn once and saved with it; -1 before it is drawn */
    private destructableVariation = -1
    /** What a destructable cannot be asked: where it faces, and the height a hero touches it at */
    private destructableFacing = 0
    private destructableZ = 0
    mt?: MonsterType
    level?: Level
    life: number
    createUnitFunc?: (this: void) => unit | undefined

    //color
    private baseColorId: number
    private vcRed: number
    private vcGreen: number
    private vcBlue: number
    private vcTransparency: number

    //disabling
    protected disablingTimer?: timer
    private isDisabledB = false
    private deleted = false
    /** Its unit made again as dead as it was (createUnit, changeDestructableVariation): not a death, nothing set off */
    private isRestoringDeath = false

    //clear mob that this mob is trigger mob
    protected clearMob?: ClearMob
    protected portalMob?: PortalMob
    protected circleMob?: CircleMob
    protected circleMobParent?: CircleMob
    private jumpPad?: number
    private jumpPadEffect?: string

    private attackGroundX: number | undefined = undefined
    private attackGroundY: number | undefined = undefined
    private attackGroundDelay: number = 0
    private monsterSkin: number | undefined = undefined

    private lifeBonusEscapersWhoJustReached: Set<Escaper> = new Set()
    private lifeBonusLivesEarned = false

    private collisionLandmarkEffect?: effect

    constructor(monsterType?: MonsterType, forceId: number | null = null) {
        this.mt = monsterType

        if (forceId !== null) {
            this.id = forceId

            if (Monster.lastInstanceId < forceId) {
                Monster.lastInstanceId = forceId
            }
        } else {
            this.id = ++Monster.lastInstanceId
        }

        udg_monsters[this.id] = this

        this.life = 0

        //color
        this.baseColorId = -1
        this.vcRed = 100
        this.vcGreen = 100
        this.vcBlue = 100
        this.vcTransparency = 0
    }

    getId = () => {
        return this.id
    }

    setClearMob = (clearMob: ClearMob) => {
        this.clearMob = clearMob
    }

    getClearMob = () => {
        return this.clearMob
    }

    removeClearMob = () => {
        delete this.clearMob
    }

    setPortalMob = (portalMob: PortalMob) => {
        this.portalMob = portalMob
    }

    getPortalMob = () => {
        return this.portalMob
    }

    removePortalMob() {
        delete this.portalMob
    }

    setCircleMob(circleMob: CircleMob) {
        this.circleMob = circleMob
    }

    getCircleMob = () => {
        return this.circleMob
    }

    removeCircleMob() {
        delete this.circleMob
    }

    setCircleMobParent(circleMobParent: CircleMob) {
        this.changeCircleMobParent(circleMobParent)
    }

    getCircleMobParent = () => {
        return this.circleMobParent
    }

    removeCircleMobParent() {
        this.changeCircleMobParent(undefined)
    }

    /**
     * Carried by a circle or let go: an immobile monster then carries its hitbox, or lays it where it stands again
     * (getKillRegion), and its landmarks are drawn again to match - the lines of the one laid taken off first
     */
    private changeCircleMobParent = (circleMobParent: CircleMob | undefined) => {
        this.getKillRegion()?.debugRects(false)
        this.circleMobParent = circleMobParent
        this.refreshCollisionLandmark()
    }

    getCircleMobs() {
        return this.circleMob || this.circleMobParent
    }

    getJumpPad = () => this.jumpPad
    setJumpPad = (jumpPad: number | undefined) => {
        this.jumpPad = jumpPad
    }

    getJumpPadEffect = () => this.jumpPadEffect
    setJumpPadEffect = (jumpPadEffect: string | undefined) => {
        this.jumpPadEffect = jumpPadEffect
    }

    getMonsterSkin = () => this.monsterSkin
    setMonsterSkin = (monsterSkin: number | undefined) => {
        this.monsterSkin = monsterSkin

        if (this.u) {
            if (monsterSkin) {
                BlzSetUnitSkin(this.u, monsterSkin)
            } else {
                this.removeUnit()
                this.createUnit()
            }
        }
    }

    /**
     * Shifts every place the monster stands or goes to by dx, dy (-moveMonster). False for a kind that has none to
     * shift: each kind that has some says so.
     */
    protected movePointsBy(_dx: number, _dy: number): boolean {
        return false
    }

    /** Whether -moveMonster can move it: a monster carried around another one (a circle mob) goes where that one goes */
    isMovable(): boolean {
        return !this.circleMobParent && this.hasMovePoints()
    }

    protected hasMovePoints(): boolean {
        return false
    }

    /**
     * Whether its unit walks by orders, the game then playing its walk over any animation: the frozenAt of
     * -setMonsterAnimation leaves it alone. Each kind that does says so.
     */
    movesByOrders(): boolean {
        return false
    }

    /**
     * Turns every place the monster stands or goes to by angle degrees around cx, cy, and the way it faces with them,
     * after mirroring them if asked, west and east swapped (-moveMonster: Page Up, Page Down and End). False for a kind
     * that has none to turn: each kind that has some says so.
     */
    protected turnPointsAround(_cx: number, _cy: number, _angle: number, _mirror: boolean): boolean {
        return false
    }

    /**
     * Gives a monster made with a way drawn at random (-1) the way `facing` instead, for good: -moveMonster turned it
     * with shift held. True if it had a random one; false for a kind without a way of its own, or one already fixed.
     */
    fixRandomFacing(_facing: number): boolean {
        return false
    }

    /** Gives it back a way drawn at random, as fixRandomFacing took it, for -cancel */
    makeFacingRandom() {}

    /**
     * Shifts the monster by dx, dy, after turning it by angle degrees around cx, cy - mirrored first if asked: its
     * places, and its unit made again there if it stands on the map
     */
    moveBy(dx: number, dy: number, angle = 0, cx = 0, cy = 0, mirror = false): boolean {
        if (
            !this.isMovable() ||
            ((angle !== 0 || mirror) && !this.turnPointsAround(cx, cy, angle, mirror)) ||
            !this.movePointsBy(dx, dy)
        ) {
            return false
        }

        if (this.hasWidget()) {
            this.removeUnit()
            this.createUnit()
        }

        // its path as -debugRegions draws it
        this.level?.refreshMonstersDebugLines()

        return true
    }

    /**
     * The legs of its patrol, as -debugRegions draws them, each told to cb from one end to the other. None for a kind
     * that does not patrol.
     */
    forEachPatrolSegment(_cb: (this: void, x1: number, y1: number, x2: number, y2: number) => void) {}

    /**
     * Every place its unit can stand at, its patrol legs walked a step at a time: where a hero can meet it. Told in
     * the order of its legs, the same on every machine.
     */
    forEachPossiblePosition(cb: (this: void, x: number, y: number) => void, step = 32) {
        this.forEachPatrolSegment((x1, y1, x2, y2) => {
            const nbSteps = Math.max(1, Math.ceil(SquareRoot((x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1)) / step))

            for (let i = 0; i <= nbSteps; i++) {
                cb(x1 + ((x2 - x1) * i) / nbSteps, y1 + ((y2 - y1) * i) / nbSteps)
            }
        })
    }

    removeUnit() {
        if (this.d) {
            unregisterMonsterFromChunks(this)
            unregisterMonsterDestructable(this.d)
            RemoveDestructable(this.d)
            delete this.d
            this.refreshCollisionLandmark()
        }

        if (this.u) {
            removeMortarSensor(this)
            unregisterMonsterFromChunks(this)
            GroupRemoveUnit(monstersClickable, this.u)
            RemoveUnit(this.u)
            this.refreshCollisionLandmark()
            delete this.u
            delete this.disablingTimer
        }
    }

    killUnit() {
        const wasAlive = this.hasWidget() && this.isWidgetAlive()

        if (this.u && IsUnitAliveBJ(this.u)) {
            KillUnit(this.u)
            this.refreshCollisionLandmark()
        }

        if (this.d && GetWidgetLife(this.d) > 0.405) {
            SetDestructableInvulnerable(this.d, false)
            KillDestructable(this.d)
            this.refreshCollisionLandmark()
        }

        // a trigger mob killed (a race banana or shell, its clicks, another clear mob) sets its clear mob off, as
        // touching it does; a clear mob with a disable duration brings it back to life when it comes back
        if (wasAlive && !this.isRestoringDeath && this.clearMob) {
            this.clearMob.activate()
        }
    }

    /** Kills the unit made again, which was dead: not a death */
    private restoreDeath() {
        this.isRestoringDeath = true
        this.killUnit()
        this.isRestoringDeath = false
    }

    /** What it stands as on the map: its unit, or its destructable when its type is one */
    getWidget = (): widget | undefined => this.u ?? this.d

    /** Whether it stands on the map, alive or dead */
    hasWidget = () => this.u !== undefined || this.d !== undefined

    isWidgetAlive = () => {
        if (this.u) {
            return IsUnitAliveBJ(this.u)
        }
        return this.d !== undefined && GetWidgetLife(this.d) > 0.405
    }

    /** Back to life if it stands dead: made again from nothing, so alive, as createUnit keeps the death of a unit it replaces */
    reviveIfDead = () => {
        if (this.hasWidget() && !this.isWidgetAlive()) {
            this.removeUnit()
            this.createUnit()
        }
    }

    getDestructableFacing = () => this.destructableFacing

    getDestructableZ = () => this.destructableZ

    getDestructableVariation = () => this.destructableVariation

    /** The one saved with it (-smic), taken before its destructable is made */
    setDestructableVariation = (variation: number) => {
        this.destructableVariation = variation
    }

    /**
     * Where its destructable stands, for a kind of monster that can stand as one (see canBeDestructable): undefined
     * otherwise. An angle of -1 is a random one.
     */
    protected getDestructablePlace(): { x: number; y: number; angle: number } | undefined {
        return undefined
    }

    /**
     * Where its destructable is asked to stand, which its moves shift: the game lays a destructable a little off, on its
     * grid of pathing, so GetDestructableX tells where it was laid instead
     */
    getDestructableAskedPlace = () => this.getDestructablePlace()

    /**
     * Makes the destructable of its type, which it stands as instead of a unit. The variation is drawn the first
     * time, and again when its type has no longer that many: a draw made where the monsters are made, on every
     * machine alike.
     *
     * Not in the immolation mode: the immolation is an ability, which a destructable cannot carry, and nothing would
     * kill there.
     */
    private createDestructable() {
        const mt = this.mt
        const place = this.getDestructablePlace()
        if (!mt || !place) {
            return
        }

        if (isImmolationSystemEnabled()) {
            Text.erA(`monster ${this.id} of type "${mt.label}" not created: a destructable can't kill by immolation`)
            return
        }

        // where the hook onBeforeCreateMonsterUnit may have put it, as NewImmobileMonsterForPlayer does for a unit
        const x = Monster.forceXforNextMonster !== 0 ? Monster.forceXforNextMonster : place.x
        const y = Monster.forceYforNextMonster !== 0 ? Monster.forceYforNextMonster : place.y
        Monster.forceXforNextMonster = 0
        Monster.forceYforNextMonster = 0
        Monster.forceUnitTypeIdForNextMonster = 0

        const nbVariations = mt.getDestructableNumberOfVariations()
        if (this.destructableVariation < 0 || this.destructableVariation >= nbVariations) {
            this.destructableVariation = GetRandomInt(0, nbVariations - 1)
        }

        this.destructableFacing = place.angle === -1 ? GetRandomDirectionDeg() : place.angle
        const scale = mt.getScale() === -1 ? 1 : mt.getScale()
        const height = mt.getHeight() === -1 ? 0 : mt.getHeight()
        this.destructableZ = GetLocZ(x, y) + height

        const d =
            height === 0
                ? CreateDestructable(
                      mt.getUnitTypeId(),
                      x,
                      y,
                      this.destructableFacing,
                      scale,
                      this.destructableVariation
                  )
                : CreateDestructableZ(
                      mt.getUnitTypeId(),
                      x,
                      y,
                      this.destructableZ,
                      this.destructableFacing,
                      scale,
                      this.destructableVariation
                  )

        if (d) {
            // only the monster's death kills it: nothing of the game is to destroy it
            SetDestructableInvulnerable(d, true)
            registerMonsterDestructable(d, this)
            this.d = d
        }
    }

    /**
     * Draws another variation of its destructable, and lays it again (-randomizeMonsterUnitVariation). False when its
     * type is no destructable with several variations.
     */
    randomizeDestructableVariation = (): boolean => {
        const nbVariations = this.mt?.isDestructable() ? this.mt.getDestructableNumberOfVariations() : 0
        if (nbVariations < 2) {
            return false
        }

        // one of the others: the draw skips the one it has
        let variation = GetRandomInt(0, nbVariations - 2)
        variation >= this.destructableVariation && variation++
        this.changeDestructableVariation(variation)

        return true
    }

    /** Gives its destructable the variation given, and lays it again: -cancel and -redo of -randomizeMonsterUnitVariation */
    changeDestructableVariation = (variation: number) => {
        this.destructableVariation = variation

        // made again, as alive or dead as it was
        if (this.d) {
            const isAlive = this.isWidgetAlive()
            this.removeUnit()
            this.createUnit()
            isAlive || this.restoreDeath()
        }
    }

    /**
     * Whether it can stand as a destructable, which cannot move: an immobile monster that no circle mob carries
     * around, as each kind that can says.
     */
    canBeDestructable(): boolean {
        return false
    }

    createUnit(createUnitFunc?: () => unit | undefined) {
        if (this.isDeleted()) return

        if (createUnitFunc) {
            this.createUnitFunc = createUnitFunc
        }

        if (!this.createUnitFunc) {
            return
        }

        //hook onBeforeCreateMonsterUnit
        const hookArray = CombineHooks(
            this.level?.monsters.hooks_onBeforeCreateMonsterUnit,
            hooks.hooks_onBeforeCreateMonsterUnit
        )
        if (!!hookArray) {
            let forceUnitTypeId = 0
            let forceX = 0
            let forceY = 0
            let forceX1 = 0
            let forceY1 = 0
            let forceX2 = 0
            let forceY2 = 0
            let quit = false
            for (const hook of hookArray) {
                const output = hook.execute(this)
                if (output === false) {
                    quit = true
                } else if (output) {
                    output.unitTypeId && (forceUnitTypeId = output.unitTypeId)
                    output.x && (forceX = output.x)
                    output.y && (forceY = output.y)
                    output.x1 && (forceX1 = output.x1)
                    output.y1 && (forceY1 = output.y1)
                    output.x2 && (forceX2 = output.x2)
                    output.y2 && (forceY2 = output.y2)
                }
            }

            if (quit) {
                MemoryHandler.destroyArray(hookArray)
                return
            }

            forceUnitTypeId > 0 && (Monster.forceUnitTypeIdForNextMonster = forceUnitTypeId)
            forceX != 0 && (Monster.forceXforNextMonster = forceX)
            forceY != 0 && (Monster.forceYforNextMonster = forceY)
            forceX1 != 0 && (Monster.forceX1forNextMonster = forceX1)
            forceY1 != 0 && (Monster.forceY1forNextMonster = forceY1)
            forceX2 != 0 && (Monster.forceX2forNextMonster = forceX2)
            forceY2 != 0 && (Monster.forceY2forNextMonster = forceY2)
        }
        MemoryHandler.destroyArray(hookArray)

        let previouslyEnabled = this.hasWidget()
        let isMonsterAlive = this.isWidgetAlive()
        if (previouslyEnabled) {
            this.removeUnit()
        }

        if (this.mt?.isDestructable()) {
            this.createDestructable()
        } else {
            this.u = this.createUnitFunc()
        }

        this.u && SetUnitUserData(this.u, this.id)

        if (this.monsterSkin !== undefined) {
            this.setMonsterSkin(this.monsterSkin)
        }

        // The colour of the monster type, which the monster's own colour below overrides when it has one.
        // getMonsterType(), not this.mt: a caster has no monster type of its own and answers with the one its
        // caster type shoots from, which is what its unit is built from.
        const colorMonsterType = this.getMonsterType()
        if (this.u && this.baseColorId === -1 && colorMonsterType) {
            const typeColorId = colorMonsterType.getBaseColorId()
            if (typeColorId === 0) {
                SetUnitColor(this.u, PLAYER_COLOR_RED)
            } else if (typeColorId > 0) {
                SetUnitColor(this.u, Natives.UConvertPlayerColor(typeColorId))
            }
        }

        if (this.mt && this.mt.isClickable()) {
            this.life = this.mt.getMaxLife()
            this.u && GroupAddUnit(monstersClickable, this.u)
        }

        if (previouslyEnabled) {
            if (this.disablingTimer && TimerGetRemaining(this.disablingTimer) > 0) {
                this.temporarilyDisable(this.disablingTimer)
            }
            if (!isMonsterAlive) {
                this.restoreDeath()
            }
            if (this.baseColorId !== -1) {
                if (this.baseColorId === 0) {
                    this.u && SetUnitColor(this.u, PLAYER_COLOR_RED)
                } else {
                    this.u && SetUnitColor(this.u, Natives.UConvertPlayerColor(this.baseColorId))
                }
            }
            this.u && SetUnitVertexColorBJ(this.u, this.vcRed, this.vcGreen, this.vcBlue, this.vcTransparency)
        }

        if (this.clearMob) {
            this.clearMob.redoTriggerMobPermanentEffect()
        }

        // a gap of the circle it is on (-setCircleMobShown): hidden at once, before its circle hides it
        this.u && this.circleMobParent?.isMobHidden(this.id) && ShowUnit(this.u, false)

        // the tag of its type, and its animation played at least once as it appears (-setMonsterAnimation)
        const animatedMonsterType = this.getMonsterType()
        animatedMonsterType && onMonsterTypeUnitAppears(animatedMonsterType, this.u, this.d, !this.movesByOrders())

        //hook onAfterCreateMonsterUnit
        const hookArray2 = CombineHooks(
            this.level?.monsters.hooks_onAfterCreateMonsterUnit,
            hooks.hooks_onAfterCreateMonsterUnit
        )
        if (!!hookArray2) {
            for (const hook of hookArray2) {
                hook.execute(this)
            }
        }
        MemoryHandler.destroyArray(hookArray2)

        this.doAttackGroundPos()
        refreshMortarSensor(this)
        this.isDisabledB = false
        this.lifeBonusLivesEarned = false

        this.refreshCollisionLandmark()
        registerMonsterInChunks(this)
    }

    /**
     * Tells the contact chunks every place this monster's unit can be found during its life, so
     * that a hero standing far from all of them never has to hear about it.
     *
     * A circle mob is answered for here: whatever it is otherwise, it is carried around its
     * trigger mob and can be anywhere in the circle.
     */
    describeContactArea(area: ContactAreaBuilder) {
        // Where it stands right now, whatever its kind says below. A map can put a monster
        // somewhere else than where its level had it - the onBeforeCreateMonsterUnit hook is given
        // the chance to force a position - and a monster is only ever registered once its unit is
        // there, so this is the one thing that cannot be wrong.
        const widget = this.getWidget()
        widget && area.addPoint(GetWidgetX(widget), GetWidgetY(widget))

        const circleMobParent = this.circleMobParent

        if (circleMobParent) {
            const reach = circleMobParent.getRadius() * CIRCLE_MOB_REACH_FACTOR
            const triggerUnit = circleMobParent.getTriggerMob().u

            if (triggerUnit) {
                // the circle is drawn around the mob at its centre, which the circle itself hides
                const centerX = GetUnitX(triggerUnit)
                const centerY = GetUnitY(triggerUnit)

                area.addRect(centerX - reach, centerY - reach, centerX + reach, centerY + reach)
            }

            if (this.u) {
                // And the circle as seen from this mob, in case the one at the centre has no unit
                // to be asked yet: wherever this one stands on the circle, the whole of it is
                // within twice the reach of here.
                const aroundHere = reach * 2
                const x = GetUnitX(this.u)
                const y = GetUnitY(this.u)

                area.addRect(x - aroundHere, y - aroundHere, x + aroundHere, y + aroundHere)
            }

            return
        }

        this.describeOwnContactArea(area)
    }

    /** Reimplement in children that move on their own. By default a monster stays where it stands. */
    protected describeOwnContactArea(area: ContactAreaBuilder) {
        const widget = this.getWidget()
        widget && area.addPoint(GetWidgetX(widget), GetWidgetY(widget))
    }

    /**
     * Where the monster really is, its model being drawn off its unit by the hitbox offset of its type: in
     * hitboxCenterPoint, to be read at once. Undefined without a unit.
     */
    getHitboxCenter() {
        const widget = this.getWidget()
        if (!widget) {
            return undefined
        }
        const monsterType = this.getMonsterType()
        return hitboxCenter(widget, monsterType?.getHitboxOffsetX() ?? 0, monsterType?.getHitboxOffsetY() ?? 0)
    }

    /** Where the monster kills besides its reach, whatever its angle. Reimplemented by the monsters that have one. */
    getKillRegion(): RectangleRegion | undefined {
        return undefined
    }

    /** How the contact chunks name this kind of monster when they report on themselves */
    getContactAreaLabel(): string {
        return this.circleMobParent ? 'circleMob' : 'monster'
    }

    /** Takes in the new immolation radius of the monster type without rebuilding the unit. */
    refreshImmolation = (previousSkill: number | null) => {
        if (this.u && isImmolationSystemEnabled() && !this.isDisabledB) {
            previousSkill && UnitRemoveAbility(this.u, previousSkill)
            const skill = this.mt?.getImmolationSkill() || 0
            skill > 0 && UnitAddAbility(this.u, skill)
        }

        this.refreshCollisionLandmark()
    }

    refreshCollisionLandmark = () => {
        if (this.collisionLandmarkEffect) {
            destroyCollisionLandmark(this.collisionLandmarkEffect)
            delete this.collisionLandmarkEffect
        }

        const widget = this.getWidget()
        if (widget && isMonsterWidgetStanding(widget) && !this.isDisabledB && !this.isDeleted()) {
            // getMonsterType(), not this.mt: a caster has none of its own and answers with the one it shoots from
            const radius = this.getMonsterType()?.getImmolationRadius() ?? 0
            this.collisionLandmarkEffect = createCollisionLandmark(GetWidgetX(widget), GetWidgetY(widget), radius)
            this.landmarkZOffset = collisionLandmarkZOffset(radius)
            this.isLandmarkHiddenLocally && this.applyLandmarkVisibility()
            // not placed yet: the next move places it whatever these are
            this.landmarkX = NaN
        }

        this.refreshHitboxLandmark()
    }

    /**
     * Its hitbox drawn in green while its collision circle is, by -debugCollisions. The lines are made on every
     * machine as soon as one player shows the landmarks, a handle made on some machines only desyncing the game, and
     * seen only where they are shown.
     */
    protected refreshHitboxLandmark = () => {
        for (const line of this.movingHitboxLines) {
            DestroyLightning(line)
        }
        this.movingHitboxLines = []

        const widget = this.getWidget()
        const isShown =
            !!widget &&
            isMonsterWidgetStanding(widget) &&
            !this.isDisabledB &&
            !this.isDeleted() &&
            isAnyoneDisplayingCollisionLandmarks()

        // an immobile monster's hitbox, laid once: its region draws itself
        const killRegion = this.getKillRegion()
        if (killRegion) {
            killRegion.debugRects(false)
            if (isShown) {
                killRegion.setDebugShownLocally(isLocallyDisplayingCollisionLandmarks())
                killRegion.debugRects(true)
            }
            return
        }

        // the hitbox a monster that moves carries: four lines it takes along, moved where it is shown
        const dimensions = this.getMonsterType()?.getHitboxSize()
        if (!dimensions || !isShown) {
            return
        }

        this.isMovingHitboxShownLocally = isLocallyDisplayingCollisionLandmarks()
        for (let i = 0; i < 4; i++) {
            const line = DrawLine(0, 0, 1, 1, HITBOX_LINE_COLOR, HITBOX_LINE_WIDTH)
            line && this.movingHitboxLines.push(line)
        }
        this.applyLandmarkVisibility()
        // not placed yet: the next move places them whatever the landmark was
        this.landmarkX = NaN
    }

    /** The lines of the hitbox it carries while it moves, made by refreshHitboxLandmark */
    private movingHitboxLines: lightning[] = []
    /** Whether -debugCollisions shows them on this machine: a local value, which only says how they are drawn */
    private isMovingHitboxShownLocally = false

    /**
     * Whether its landmark is hidden on this machine, while -setMonsterHitboxOffset clicks shows another one under the
     * cursor: a local value, which only says how the landmark is drawn
     */
    private isLandmarkHiddenLocally = false

    /** Hides its collision landmark on the machine of that player only, or shows it again there */
    setCollisionLandmarkHiddenForPlayer = (p: player, hidden: boolean) => {
        if (GetLocalPlayer() !== p) {
            return
        }
        this.isLandmarkHiddenLocally = hidden
        this.applyLandmarkVisibility()
    }

    /** Local: an effect seen through or not changes nothing of the game */
    private applyLandmarkVisibility = () => {
        this.collisionLandmarkEffect &&
            BlzSetSpecialEffectAlpha(this.collisionLandmarkEffect, this.isLandmarkHiddenLocally ? 0 : 255)

        const linesAlpha = this.isMovingHitboxShownLocally && !this.isLandmarkHiddenLocally ? 1 : 0
        for (const line of this.movingHitboxLines) {
            setLineAlpha(line, linesAlpha)
        }
    }

    /** How far below its unit the landmark stands, so that its circle lies at the unit's feet */
    private landmarkZOffset = 0
    /** Where the landmark was last placed: most monsters do not move, and theirs need not be placed again */
    private landmarkX = NaN
    private landmarkY = NaN
    private landmarkFlyHeight = NaN
    private landmarkFacing = NaN

    /** Whether the landmark was last built for a hidden unit, so the change is noticed without rebuilding it */
    private landmarkWasHidden = false

    refreshCollisionLandmarkIfHiddenChanged = () => {
        // A map's own trigger may hide a monster and show it again - Slide Is Magic swaps a mage for the animal it
        // turns into - and the contact check skips a hidden unit, so its landmark has no business standing there.
        // Nothing tells us when that happens, so the change is noticed by a walk of every monster, on every machine
        // alike since it makes and drops landmarks.
        if (this.u) {
            const hidden = IsUnitHidden(this.u)
            if (hidden !== this.landmarkWasHidden) {
                this.landmarkWasHidden = hidden
                this.refreshCollisionLandmark()
            }
        }
    }

    /** Local: run only where the landmarks are shown */
    moveCollisionLandmark = () => {
        const widget = this.getWidget()
        if ((!this.collisionLandmarkEffect && this.movingHitboxLines.length === 0) || !widget) {
            return
        }

        // where its reach is centred, which a hitbox offset moves off the unit
        const monsterType = this.getMonsterType()
        const center = hitboxCenter(widget, monsterType?.getHitboxOffsetX() ?? 0, monsterType?.getHitboxOffsetY() ?? 0)
        const x = center.x
        const y = center.y
        const flyHeight = this.u ? GetUnitFlyHeight(this.u) : this.destructableZ - GetLocZ(x, y)
        // the hitbox it carries turns with it, standing still or not
        const facing = this.movingHitboxLines.length > 0 ? getMonsterWidgetFacing(widget) : 0
        if (
            x === this.landmarkX &&
            y === this.landmarkY &&
            flyHeight === this.landmarkFlyHeight &&
            facing === this.landmarkFacing
        ) {
            return
        }
        this.landmarkX = x
        this.landmarkY = y
        this.landmarkFlyHeight = flyHeight
        this.landmarkFacing = facing

        this.collisionLandmarkEffect &&
            BlzSetSpecialEffectPosition(
                this.collisionLandmarkEffect,
                x,
                y,
                GetLocZ(x, y) + flyHeight - this.landmarkZOffset
            )

        const dimensions = this.movingHitboxLines.length > 0 && this.getMonsterType()?.getHitboxSize()
        if (dimensions) {
            const corners = computeHitboxCorners(x, y, facing, dimensions.width, dimensions.height)
            for (let i = 0; i < this.movingHitboxLines.length; i++) {
                const next = (i + 1) % 4
                MoveLightning(
                    this.movingHitboxLines[i],
                    false,
                    corners.x[i],
                    corners.y[i],
                    corners.x[next],
                    corners.y[next]
                )
            }
        }
    }

    delete = () => {
        if (this.hasWidget()) {
            this.removeUnit()
        }

        this.deleted = true
    }

    undelete = () => {
        this.deleted = false
        this.createUnit()
    }

    isDeleted = () => {
        return this.deleted
    }

    getLife = (): number => {
        return this.life
    }

    setLife = (life: number) => {
        this.life = life
        if (life > 0) {
            this.u && SetUnitLifeBJ(this.u, I2R(life) - 0.5)
        } else {
            this.killUnit()
        }
    }

    getMonsterType = () => {
        return this.mt
    }

    setMonsterType = (mt: MonsterType): boolean => {
        if (mt === this.mt || (mt.isDestructable() && !this.canBeDestructable())) {
            return false
        }
        this.mt = mt
        this.createUnit()
        return true
    }

    temporarilyDisable = (disablingTimer: timer) => {
        if (
            !this.disablingTimer ||
            this.disablingTimer === disablingTimer ||
            TimerGetRemaining(disablingTimer) > TimerGetRemaining(this.disablingTimer)
        ) {
            const immoSkill = this.mt?.getImmolationSkill() || 0

            this.disablingTimer = disablingTimer
            this.u && immoSkill > 0 && UnitRemoveAbility(this.u, immoSkill)
            this.u && SetUnitVertexColorBJ(this.u, this.vcRed, this.vcGreen, this.vcBlue, Monster.DISABLE_TRANSPARENCY)
            this.vcTransparency = Monster.DISABLE_TRANSPARENCY
            this.isDisabledB = true
            this.refreshCollisionLandmark()
        }
    }

    temporarilyEnable = (disablingTimer: timer) => {
        if (this.disablingTimer === disablingTimer) {
            const immoSkill = this.mt?.getImmolationSkill() || 0

            this.u && immoSkill > 0 && isImmolationSystemEnabled() && UnitAddAbility(this.u, immoSkill)
            this.u && SetUnitVertexColorBJ(this.u, this.vcRed, this.vcGreen, this.vcBlue, 0)
            this.vcTransparency = 0
            this.isDisabledB = false
            this.refreshCollisionLandmark()
        }
    }

    isDisabled = () => {
        return this.isDisabledB
    }

    setBaseColor = (colorString: string) => {
        let baseColorId: number
        if (IsColorString(colorString)) {
            baseColorId = ColorString2Id(colorString)
            if (baseColorId < 0 || baseColorId > Constants.NB_PLAYERS_MAX) {
                return
            }
            this.baseColorId = baseColorId
            if (this.u !== null) {
                if (baseColorId === 0) {
                    this.u && SetUnitColor(this.u, PLAYER_COLOR_RED)
                } else {
                    this.u && SetUnitColor(this.u, Natives.UConvertPlayerColor(baseColorId))
                }
            }
        }
    }

    setVertexColor = (vcRed: number, vcGreen: number, vcBlue: number) => {
        this.vcRed = vcRed
        this.vcGreen = vcGreen
        this.vcBlue = vcBlue
        if (this.u !== null) {
            this.u && SetUnitVertexColorBJ(this.u, vcRed, vcGreen, vcBlue, this.vcTransparency)
        }
    }

    // transparency: 0 (opaque) to 100 (fully invisible). Keeps the current RGB tint.
    setUnitTransparency = (transparency: number) => {
        if (this.u) {
            SetUnitVertexColorBJ(this.u, this.vcRed, this.vcGreen, this.vcBlue, transparency)
        }
    }

    reinitColor = () => {
        let initBaseColorId: number
        //changement valeurs des champs
        this.baseColorId = -1
        this.vcRed = 100
        this.vcGreen = 100
        this.vcBlue = 100
        this.vcTransparency = 0
        //changement couleur du mob actuel
        if (this.u !== null) {
            if (Constants.MOBS_VARIOUS_COLORS && this.u) {
                initBaseColorId = GetPlayerId(GetOwningPlayer(this.u))
            } else {
                initBaseColorId = 12
            }
            if (initBaseColorId === 0) {
                this.u && SetUnitColor(this.u, PLAYER_COLOR_RED)
            } else {
                this.u && SetUnitColor(this.u, Natives.UConvertPlayerColor(initBaseColorId))
            }
            this.u && SetUnitVertexColorBJ(this.u, this.vcRed, this.vcGreen, this.vcBlue, this.vcTransparency)
        }
    }

    hasAttackGroundPos = () => {
        return this.attackGroundX !== undefined && this.attackGroundY !== undefined
    }

    getAttackGroundX = () => this.attackGroundX

    getAttackGroundY = () => this.attackGroundY

    setAttackGroundPos = (x: number | undefined, y: number | undefined, delay: number = 0) => {
        this.attackGroundX = x
        this.attackGroundY = y
        this.attackGroundDelay = delay

        if (this.u) {
            this.removeUnit()
            this.createUnit()
        }
    }

    getAttackGroundDelay = () => {
        return this.attackGroundDelay
    }

    setAttackGroundDelay = (delay: number) => {
        this.attackGroundDelay = delay
    }

    doAttackGroundPos = () => {
        if (this.u && this.attackGroundX && this.attackGroundY) {
            if (this.attackGroundDelay > 0) {
                const targetUnit = this.u
                const targetX = this.attackGroundX
                const targetY = this.attackGroundY
                new Timer().start(this.attackGroundDelay, false, () => {
                    if (targetUnit && GetUnitTypeId(targetUnit) !== 0) {
                        IssuePointOrder(targetUnit, 'attackground', targetX, targetY)
                    }
                })
            } else {
                IssuePointOrder(this.u, 'attackground', this.attackGroundX, this.attackGroundY)
            }
        }
    }

    onEscaperReachingThisLifeBonus(escaper: Escaper) {
        const lifeBonus = this.mt?.getLifeBonus()
        // no life to earn while the lives are off (the race mode played): the bonus stays, untaken
        if (!lifeBonus || !ServiceManager.getService('Lives').isEnabled()) {
            return
        }

        if (this.lifeBonusEscapersWhoJustReached.has(escaper)) {
            return
        }
        this.lifeBonusEscapersWhoJustReached.add(escaper)

        if (lifeBonus.minimumSurviveTime <= 0) {
            this.triggerEscaperEarningLives(escaper)
        } else {
            const MEC_core_API = ServiceManager.getService('MEC_core_API')

            const timer = createTimer(lifeBonus.minimumSurviveTime, false, () => {
                this.triggerEscaperEarningLives(escaper)
                timer.destroy()
                MEC_core_API.destroyHook(hookId)
            })
            const hookId = MEC_core_API.onEscaperDeath(deadEscaper => {
                if (deadEscaper === escaper) {
                    timer.destroy()
                    this.lifeBonusEscapersWhoJustReached.delete(escaper)
                    MEC_core_API.destroyHook(hookId)
                }
            })
        }
    }

    triggerEscaperEarningLives(escaper: Escaper) {
        this.lifeBonusEscapersWhoJustReached.delete(escaper)

        const lifeBonus = this.mt?.getLifeBonus()
        if (!lifeBonus) {
            return
        }

        if (this.lifeBonusLivesEarned) {
            return
        }
        this.lifeBonusLivesEarned = true

        escaper.runSoundOnHero(LIVES_EARNED_SOUND_PATH, LIVES_EARNED_SOUND_DURATION)

        escaper.addLives(lifeBonus.nbLivesEarned)

        this.removeUnit()
    }

    destroy() {
        if (this.hasWidget()) {
            this.removeUnit()
        }

        if (this.clearMob) {
            this.clearMob.destroy()
        }

        if (this.portalMob) {
            this.portalMob.destroy()
        }

        if (this.circleMob) {
            this.circleMob.destroy()
        }

        if (this.circleMobParent) {
            this.circleMobParent.removeMob(this.id)
        }

        forgetMonsterInChunks(this)

        delete udg_monsters[this.id]

        this.level?.monsters.removeMonster(this.id)
    }

    toJson(): false | { [x: string]: any } {
        if (this.isDeleted()) {
            return false
        } else {
            const output = MemoryHandler.getEmptyObject<any>()
            output['id'] = this.id
            output['monsterClassName'] = this.constructor.name
            output['monsterTypeLabel'] = this.mt?.label
            output['jumpPad'] = this.jumpPad
            output['jumpPadEffect'] = this.jumpPadEffect
            output['attackGroundX'] = this.attackGroundX
            output['attackGroundY'] = this.attackGroundY
            output['attackGroundDelay'] = this.attackGroundDelay

            if (this.mt?.isDestructable() && this.destructableVariation >= 0) {
                output['destructableVariation'] = this.destructableVariation
            }
            return output
        }
    }
}
