import { MemoryHandler } from 'Utils/MemoryHandler'
import { Constants } from 'core/01_libraries/Constants'
import { Text } from 'core/01_libraries/Text'
import { getUdgEscapers, getUdgLevels } from '../../../../globals'
import { errorHandler } from '../../../Utils/mapUtils'
import { Ascii2String } from '../../01_libraries/Ascii'
import { formatReal, ReplaceBackslahsesInLinks } from '../../01_libraries/Basic_functions'
import { ColorString2Id, udg_colorCode } from '../../01_libraries/Init_colorCodes'
import { Level } from '../Level/Level'
import { requestContactChunksRebuild } from './ContactChunks'
import { IMMOLATION_SKILLS } from './Immolation_skills'
import { playAnimationOnSpawnedUnitsOfType } from './Monster_animation'

/** Under this, a periodic animation would be played too often to be seen, and would cost for nothing */
export const MIN_ANIMATION_PERIOD = 0.5
export const MAX_ANIMATION_PERIOD = 600
/** The fastest an animation of a monster type may be played, as a factor of its normal speed */
export const MAX_ANIMATION_SPEED_RATIO = 10

/**
 * When the units of a monster type play its animation (-setMonsterAnimation), besides once as each appears: every
 * that many seconds (a number), or never again (once)
 */
export type MonsterAnimationWhen = number | 'once'

/** What every unit of a monster type plays on its own (-setMonsterAnimation) */
export type MonsterAnimation = {
    /** When it plays its animation and effect: undefined for never */
    when: MonsterAnimationWhen | undefined
    /** The animation played, at speedRatio times its speed: the ratio stays on the unit, its walk included */
    name: string | undefined
    speedRatio: number
    /**
     * How far into the animation, in seconds of the animation, it stops each time it is played, until played again:
     * not for the monsters moving by orders, whose walk the game plays
     */
    frozenAt: number | undefined
    /** An animation property given to its units as they appear: the game then plays "walk <tag>" for "walk"... */
    tag: string | undefined
    /** An effect over its head, each time its animation is played */
    effect: string | undefined
}

/**
 * As -setMonsterAnimation takes it: when=5 anim="stand second" speedRatio=1.5 frozenAt=0.3 tag=alternate effect=...,
 * what it has only. Empty for nothing.
 */
export const describeMonsterAnimation = ({ when, name, speedRatio, frozenAt, tag, effect }: MonsterAnimation) => {
    const parts: string[] = []
    when !== undefined && parts.push('when=' + (typeof when === 'number' ? formatReal(when) : when))
    name && parts.push('anim=' + (name.includes(' ') ? '"' + name + '"' : name))
    speedRatio !== 1 && parts.push('speedRatio=' + formatReal(speedRatio))
    frozenAt !== undefined && parts.push('frozenAt=' + formatReal(frozenAt))
    tag && parts.push('tag=' + tag)
    effect && parts.push('effect=' + effect)
    return parts.join(' ')
}

export const noMonsterAnimation = (): MonsterAnimation => ({
    when: undefined,
    name: undefined,
    speedRatio: 1,
    frozenAt: undefined,
    tag: undefined,
    effect: undefined,
})

/** As far as a monster may be asked to see: a little over the widest sight the game gives a unit of its own */
export const MAX_MONSTER_SIGHT = 2000

/** The smallest side of a hitbox: a RectangleRegion needs 31 from one corner to the next */
export const HITBOX_MINIMUM_SIZE = 32

/** As many variations as a destructable type may be told to have (-setMonsterVariations) */
export const MAX_DESTRUCTABLE_VARIATIONS = 32

export const IMPROVED_SHELL_DEFAULT_SPEED = 800

/**
 * Touching a monster of the type alters the slide speed of the hero for a while rather than killing it
 * (-setMonsterAlterSlideSpeed): ratio, what its speed is multiplied by, on top of the speed control; duration, in
 * seconds. Turned off, its settings are kept. The effects over the head of its units and of the hero altered.
 */
export type SlideSpeedAlteration = {
    enabled: boolean
    /** Undefined until given: nothing to alter by */
    ratio?: number
    duration: number
    monsterEffect?: string
    heroEffect?: string
}

export const MAX_SLIDE_SPEED_ALTER_RATIO = 10
export const MAX_SLIDE_SPEED_ALTER_DURATION = 10
export const DEFAULT_SLIDE_SPEED_ALTER_DURATION = 2
export const IMPROVED_SHELL_DEFAULT_LIFE_TIME = 5

/** Whether a unit type exists: made and removed at once. CreateUnit itself, not the asserting Natives.UCreateUnit. */
const isUnitType = (typeId: number) => {
    const u = CreateUnit(Constants.NEUTRAL_PLAYER, typeId, 0, 0, 0)
    if (!u) return false
    RemoveUnit(u)
    return true
}

/** Whether a destructable type exists: made and removed at once */
const isDestructableType = (typeId: number) => {
    const d = CreateDestructable(typeId, 0, 0, 0, 1, 0)
    if (!d) return false
    RemoveDestructable(d)
    return true
}

export class MonsterType {
    label: string
    theAlias?: string
    private widgetTypeId: number
    private scale: number //influe sur la taille de l'unité ; 1.0 donne une taille normale
    private immolationRadius = 0
    private immolationSkill: number | null
    private speed: number
    private isClickableB: boolean
    private isWanderableB: boolean
    private killingEffectStr?: string
    private maxLife: number
    private height: number
    private createTerrainLabel?: string
    private hitboxSize?: { width: number; height: number }
    /**
     * What its monsters stand as. A destructable cannot be given an order: its monsters can only be immobile ones,
     * standing as their destructable without a unit (see Monster.createDestructable).
     */
    private widgetType: 'unit' | 'destructable'
    /** How many variations its destructable has, each monster drawing one of them (-setMonsterVariations) */
    private destructableNumberOfVariations: number = 1
    /**
     * Where the model is drawn from the point of the unit, for a model not centred on it, along the X and Y of the map
     * whatever the facing of the unit. Its hitbox is moved by as much (see HitboxOffset).
     */
    private hitboxOffsetX = 0
    private hitboxOffsetY = 0

    /**
     * An obstacle kills nobody: a sliding hero glides along it instead of going through, the way it does along a wall,
     * and is pushed to its edge when it comes onto the hero. Its shape is the one a contact has: its immolation circle,
     * and its hitbox if it has one.
     */
    private obstacle = false

    /**
     * A race shell hitting a monster of this type turns into a monster of that type, homing in on the hero just ahead
     * of its thrower (see RaceSkills). Forgotten when that type is removed (MonsterTypeArray.remove).
     */
    private improvedShellMonsterType: MonsterType | undefined = undefined
    private improvedShellSpeed = IMPROVED_SHELL_DEFAULT_SPEED
    private improvedShellLifeTime = IMPROVED_SHELL_DEFAULT_LIFE_TIME
    /** Over the head of the hero it homes in on, as long as it lives. '' for none */
    private improvedShellTargetEffect = ''

    private slideSpeedAlteration: SlideSpeedAlteration = {
        enabled: false,
        duration: DEFAULT_SLIDE_SPEED_ALTER_DURATION,
    }

    /**
     * How far every unit of this type sees, sharing what it sees with everyone (the players are allied with shared
     * vision). 0 is MEC's own: a monster is given no sight at all, so that it lights nothing of a level it stands in.
     * A lamp of a dark level is what this is for.
     */
    private sightRadius = 0

    private lifeBonusEnabled = false
    private lifeBonusNbLivesEarned = 0
    private lifeBonusMinimumSurviveTime = 0

    /** the colour every unit of this type wears, as the player colour id it maps to; -1 leaves the owner's colour */
    private baseColorId = -1
    private baseColorStr?: string

    /** what every unit of this type plays on its own (-setMonsterAnimation) */
    private animation: MonsterAnimation = noMonsterAnimation()
    private animationTimer?: timer

    constructor(
        label: string,
        unitTypeId: number,
        scale: number,
        immolationRadius: number,
        speed: number,
        isClickable: boolean
    ) {
        if (speed <= 0 || speed > Constants.MAX_MOVE_SPEED) {
            throw this.constructor.name + ' : wrong speed value "' + speed + '"'
        }

        if (scale <= 0 && scale !== -1) {
            throw this.constructor.name + ' : wrong scale value "' + scale + '"'
        }

        if (immolationRadius !== 0 && !IMMOLATION_SKILLS[immolationRadius]) {
            throw `${this.constructor.name} - '${label}' - '${unitTypeId}' - wrong immolation radius - '${immolationRadius}'`
        }

        const widgetType = MonsterType.getWidgetTypeOf(unitTypeId)
        if (!widgetType) {
            throw `Unit type or destructable type unknown: ${label}`
        }
        this.widgetType = widgetType

        this.label = label
        this.widgetTypeId = unitTypeId
        this.scale = scale
        this.immolationRadius = immolationRadius
        this.immolationSkill = IMMOLATION_SKILLS[immolationRadius]
        this.speed = speed
        if (isClickable && this.isDestructable()) {
            throw `a monster type made with a destructable can't be clickable: ${label}`
        }
        this.isClickableB = isClickable
        this.isWanderableB = false
        this.maxLife = 10000
        this.height = -1
    }

    setLabel = (label: string) => {
        this.label = label
    }

    getLabel = () => {
        return this.label
    }

    setAlias = (theAlias: string): MonsterType => {
        this.theAlias = theAlias
        return this
    }

    /** The levels whose monsters are standing right now: the one being played, and the ones escapers are making */
    private forEachLiveLevel = (cb: (level: Level) => void) => {
        let levelsMaking: Level[] = []
        let levelAlreadyChecked: boolean
        let nbLevelsMaking = 0
        const currentLevel = getUdgLevels().getCurrentLevel()
        cb(currentLevel)

        for (let i = 0; i < Constants.NB_ESCAPERS; i++) {
            let escaper = getUdgEscapers().get(i)
            if (escaper && escaper.getMakingLevel() != currentLevel) {
                levelAlreadyChecked = false

                for (let j = 0; j < nbLevelsMaking; j++) {
                    if (escaper.getMakingLevel() == levelsMaking[j]) {
                        levelAlreadyChecked = true
                        break
                    }
                }

                if (!levelAlreadyChecked) {
                    levelsMaking[nbLevelsMaking] = escaper.getMakingLevel()
                    nbLevelsMaking++
                }
            }
        }

        for (let i = 0; i < nbLevelsMaking; i++) {
            cb(levelsMaking[i])
        }
    }

    refresh = () => {
        this.forEachLiveLevel(level => level.recreateMonstersUnitsOfType(this))
        // the units of its spawns, in every level: they were made with what it said then, and are reused for good
        getUdgLevels().forAll(level => level.monsterSpawns.refreshOfMonsterType(this))
    }

    destroy = () => {
        if (this.animationTimer) {
            PauseTimer(this.animationTimer)
            DestroyTimer(this.animationTimer)
            this.animationTimer = undefined
        }
        getUdgLevels().clearMonstersOfType(this)
    }

    getUnitTypeId = (): number => {
        return this.widgetTypeId
    }

    isDestructable = () => this.widgetType === 'destructable'

    /** Whether a type id is one of a unit, of a destructable, or of nothing known */
    static getWidgetTypeOf = (typeId: number): 'unit' | 'destructable' | undefined => {
        if (isUnitType(typeId)) return 'unit'
        if (isDestructableType(typeId)) return 'destructable'
        return undefined
    }

    /**
     * A unit type or a destructable type, whichever this one was. Whether its monsters, its spawns and the rest can
     * all stand as a destructable is for the caller to ask first (-setMonsterUnit).
     */
    setUnitTypeId = (unitTypeId: number): boolean => {
        const widgetType = MonsterType.getWidgetTypeOf(unitTypeId)
        if (!widgetType) {
            return false
        }

        this.widgetType = widgetType
        if (widgetType === 'destructable') {
            this.isClickableB = false
            this.isWanderableB = false
        }
        this.widgetTypeId = unitTypeId
        this.refresh()
        return true
    }

    getDestructableNumberOfVariations = () => this.destructableNumberOfVariations

    /** For a destructable type only. Its monsters drawn a variation past the new number draw another one. */
    setDestructableNumberOfVariations = (nbVariations: number): boolean => {
        if (!this.isDestructable() || nbVariations < 1 || nbVariations > MAX_DESTRUCTABLE_VARIATIONS) {
            return false
        }
        this.destructableNumberOfVariations = nbVariations
        this.refresh()
        return true
    }

    getScale = (): number => {
        return this.scale
    }

    setScale = (scale: number): boolean => {
        if ((scale <= 0 && scale !== -1) || scale === this.scale) {
            return false
        }
        this.scale = scale
        this.refresh()
        return true
    }

    getCreateTerrainLabel = () => {
        return this.createTerrainLabel
    }

    setCreateTerrainLabel = (createTerrainLabel?: string): MonsterType => {
        this.createTerrainLabel = createTerrainLabel
        return this
    }

    getImmolationSkill = () => {
        return this.immolationSkill
    }

    setImmolation = (immolationRadius: number): boolean => {
        if (immolationRadius !== 0 && !IMMOLATION_SKILLS[immolationRadius]) {
            return false
        }

        const previousSkill = this.immolationSkill
        this.immolationRadius = immolationRadius
        this.immolationSkill = IMMOLATION_SKILLS[immolationRadius]

        // the units are not rebuilt for this: see Monster.refreshImmolation
        this.forEachLiveLevel(level => level.refreshImmolationOfMonsterType(this, previousSkill))
        requestContactChunksRebuild()
        return true
    }

    getUnitMoveSpeed = (): number => {
        return this.speed
    }

    setUnitMoveSpeed = (speed: number): boolean => {
        if (speed <= 0 || speed > Constants.MAX_MOVE_SPEED) {
            return false
        }
        this.speed = speed
        this.refresh()
        return true
    }

    isClickable = (): boolean => {
        return this.isClickableB
    }

    setIsClickable = (isClickable: boolean): boolean => {
        if (this.isClickableB === isClickable || (isClickable && this.isDestructable())) {
            return false
        }
        this.isClickableB = isClickable
        this.refresh()
        return true
    }

    isWanderable = () => this.isWanderableB

    setIsWanderable = (isWanderable: boolean): boolean => {
        // a destructable cannot be ordered to wander
        if (this.isWanderableB === isWanderable || (isWanderable && this.isDestructable())) {
            return false
        }
        this.isWanderableB = isWanderable
        this.refresh()
        return true
    }

    setObstacle = (obstacle: boolean): boolean => {
        if (this.obstacle === obstacle) {
            return false
        }
        this.obstacle = obstacle
        // the units are not rebuilt for this: only the contact chunks, which tell obstacles apart, have to know
        requestContactChunksRebuild()
        return true
    }

    isObstacle = () => this.obstacle

    getImprovedShellMonsterType = () => this.improvedShellMonsterType
    /** undefined: a shell hitting it only dies there */
    setImprovedShellMonsterType = (monsterType: MonsterType | undefined) =>
        (this.improvedShellMonsterType = monsterType)

    getImprovedShellSpeed = () => this.improvedShellSpeed
    setImprovedShellSpeed = (speed: number): boolean => {
        if (speed <= 0) {
            return false
        }
        this.improvedShellSpeed = speed
        return true
    }

    getImprovedShellLifeTime = () => this.improvedShellLifeTime
    setImprovedShellLifeTime = (lifeTime: number): boolean => {
        if (lifeTime <= 0) {
            return false
        }
        this.improvedShellLifeTime = lifeTime
        return true
    }

    getImprovedShellTargetEffect = () => this.improvedShellTargetEffect
    setImprovedShellTargetEffect = (effectStr: string) => {
        this.improvedShellTargetEffect = ReplaceBackslahsesInLinks(effectStr)
    }

    /** False removes the shadow of its units (-setMonsterShadow) */
    private shadow = true

    setShadow = (shadow: boolean): boolean => {
        if (this.shadow === shadow) {
            return false
        }
        this.shadow = shadow
        // a unit cannot be given its shadow back: they are all made again
        this.refresh()
        return true
    }

    hasShadow = () => this.shadow

    getSlideSpeedAlteration = (): SlideSpeedAlteration => this.slideSpeedAlteration

    /** Whether touching its monsters alters the slide speed of the hero, rather than killing it */
    altersSlideSpeed = () => this.slideSpeedAlteration.enabled && this.slideSpeedAlteration.ratio !== undefined

    /**
     * False for a value out of bounds, or turned on with no ratio. Its units made again when what they show changes
     * (on or off, their effect): an effect is attached to a unit as it appears. Not at a load, before any unit.
     */
    setSlideSpeedAlteration = (alteration: SlideSpeedAlteration, refreshUnits = true): boolean => {
        const { enabled, ratio, duration } = alteration

        if (ratio !== undefined && (ratio < 0 || ratio > MAX_SLIDE_SPEED_ALTER_RATIO || ratio === 1)) {
            return false
        }
        if (duration <= 0 || duration > MAX_SLIDE_SPEED_ALTER_DURATION) {
            return false
        }
        if (enabled && ratio === undefined) {
            return false
        }

        const before = this.slideSpeedAlteration
        const monsterEffect = alteration.monsterEffect && ReplaceBackslahsesInLinks(alteration.monsterEffect)
        const heroEffect = alteration.heroEffect && ReplaceBackslahsesInLinks(alteration.heroEffect)
        const isShownChanging = before.enabled !== enabled || (enabled && before.monsterEffect !== monsterEffect)

        this.slideSpeedAlteration = { enabled, ratio, duration, monsterEffect, heroEffect }

        refreshUnits && isShownChanging && this.refresh()
        return true
    }

    getKillingEffectStr = () => {
        return this.killingEffectStr
    }

    setKillingEffectStr = (effectStr: string): MonsterType => {
        this.killingEffectStr = ReplaceBackslahsesInLinks(effectStr)
        return this
    }

    setNbMeteorsToKill = (nbMeteorsToKill: number): MonsterType => {
        //nombre de météores qu'il faut pour tuer le monstre, sachant qu'une météore fait 10k de dégât
        if (nbMeteorsToKill < 1 || nbMeteorsToKill > 9) {
            return this
        }
        this.maxLife = nbMeteorsToKill * 10000
        if (this.isClickableB) {
            this.refresh()
        }
        return this
    }

    getMaxLife = (): number => {
        return this.maxLife
    }

    getHeight = (): number => {
        return this.height
    }

    setHeight = (height: number): boolean => {
        if (height !== -1 && height < 0 && height !== this.height) {
            return false
        }
        this.height = height
        this.refresh()
        return true
    }

    getSightRadius = (): number => {
        return this.sightRadius
    }

    /**
     * Gives every unit of this type a sight of its own, 0 taking it away again (MEC's own way).
     *
     * The units are made again: the engine works a unit's vision out when it is created, and setting the field on one
     * already standing - a lamp that never moves - changes nothing.
     */
    setSightRadius = (sightRadius: number): boolean => {
        if (sightRadius < 0 || sightRadius > MAX_MONSTER_SIGHT) {
            return false
        }
        this.sightRadius = sightRadius
        this.refresh()
        return true
    }

    getImmolationRadiusStr = (): string => {
        if (!this.immolationSkill) {
            return '0'
        }

        let immoStr = Ascii2String(this.immolationSkill)
        immoStr = SubStringBJ(immoStr, 2, 4) ?? ''
        return I2S(S2I(immoStr)) ?? ''
    }

    setHitboxSize = (width: number, height: number): boolean => {
        // below that, the RectangleRegion the immobile monsters kill through cannot be made
        if (width < HITBOX_MINIMUM_SIZE || height < HITBOX_MINIMUM_SIZE) {
            return false
        }

        this.hitboxSize = { width, height }
        this.refresh()

        return true
    }

    removeHitboxSize = (): void => {
        this.hitboxSize = undefined
        this.refresh()
    }

    getHitboxSize = (): { width: number; height: number } | undefined => {
        return this.hitboxSize
    }

    /** 0, 0 to have none */
    setHitboxOffset = (offsetX: number, offsetY: number): void => {
        this.hitboxOffsetX = offsetX
        this.hitboxOffsetY = offsetY
        this.refresh()
    }

    getHitboxOffsetX = () => this.hitboxOffsetX

    getHitboxOffsetY = () => this.hitboxOffsetY

    hasHitboxOffset = () => this.hitboxOffsetX !== 0 || this.hitboxOffsetY !== 0

    setLifeBonus = (enabling: boolean, nbLivesEarned?: number, minimumSurviveTime?: number): void => {
        this.lifeBonusEnabled = enabling

        if (nbLivesEarned !== undefined) {
            this.lifeBonusNbLivesEarned = nbLivesEarned
        }

        if (minimumSurviveTime !== undefined) {
            this.lifeBonusMinimumSurviveTime = minimumSurviveTime
        }
    }

    getBaseColorId = (): number => {
        return this.baseColorId
    }

    getBaseColorStr = (): string | undefined => {
        return this.baseColorStr
    }

    /** Gives every unit of this type a colour of its own, whatever player owns it. An unknown colour changes nothing. */
    setBaseColor = (colorString: string): boolean => {
        const colorId = ColorString2Id(colorString)
        if (colorId < 0 || colorId > Constants.NB_PLAYERS_MAX) {
            return false
        }
        this.baseColorId = colorId
        this.baseColorStr = colorString
        this.refresh()
        return true
    }

    /** Back to the colour of the player owning the units */
    removeBaseColor = (): void => {
        this.baseColorId = -1
        this.baseColorStr = undefined
        this.refresh()
    }

    /** A copy: what it plays is changed by setAnimation only */
    getAnimation = (): MonsterAnimation => ({ ...this.animation })

    /**
     * Makes every unit of this type play an animation, an effect over its head, or both, on its own - what many old
     * maps do to their monsters to keep them alive on the screen: as each appears, then as `when` says - and wear a
     * tag. With `recreateUnits`, the units of the type are made again, and take it as they appear: the speed ratio and
     * the tag stay on a unit, which only a new one sheds (-setMonsterAnimation, its -cancel and -redo) - not while the
     * map loads, its levels not there yet. Nothing to play leaves `when` undefined. False for a period, a speed ratio
     * or a freeze out of bounds.
     */
    setAnimation = (animation: MonsterAnimation, recreateUnits = false): boolean => {
        const { when, speedRatio, frozenAt } = animation
        if (typeof when === 'number' && (when < MIN_ANIMATION_PERIOD || when > MAX_ANIMATION_PERIOD)) {
            return false
        }
        if (speedRatio <= 0 || speedRatio > MAX_ANIMATION_SPEED_RATIO) {
            return false
        }
        if (frozenAt !== undefined && frozenAt < 0) {
            return false
        }

        this.animationTimer && PauseTimer(this.animationTimer)

        this.animation = { ...animation }
        this.animation.effect = animation.effect ? ReplaceBackslahsesInLinks(animation.effect) : undefined
        if (!this.animation.name && !this.animation.effect && this.animation.frozenAt === undefined) {
            this.animation.when = undefined
        }

        const period = this.animation.when
        if (typeof period === 'number') {
            if (!this.animationTimer) {
                this.animationTimer = CreateTimer()
            }
            TimerStart(
                this.animationTimer,
                period,
                true,
                errorHandler(() => this.playAnimationOnEveryUnit())
            )
        }

        recreateUnits && this.refresh()
        return true
    }

    /** Plays the animation and effect on every unit of this type standing right now, spawned ones included */
    private playAnimationOnEveryUnit = () => {
        this.forEachLiveLevel(level => level.playAnimationOfMonsterType(this))
        playAnimationOnSpawnedUnitsOfType(this)
    }

    getLifeBonus = (): { nbLivesEarned: number; minimumSurviveTime: number } | undefined => {
        if (!this.lifeBonusEnabled) {
            return undefined
        }

        return {
            nbLivesEarned: this.lifeBonusNbLivesEarned,
            minimumSurviveTime: this.lifeBonusMinimumSurviveTime,
        }
    }

    toText = (): string => {
        let space = '   '
        // the label and its alias in the colour of the make texts, the rest in red
        let display =
            Text.MAKE_TEXT_COLORCODE +
            this.label +
            (this.theAlias ? ' ' + this.theAlias : '') +
            udg_colorCode[Constants.RED] +
            " : '"
        let scaleDisplay: string
        let heightDisplay: string
        if (this.scale === -1) {
            scaleDisplay = 'default'
        } else {
            scaleDisplay = R2S(this.scale) ?? ''
        }
        if (this.height === -1) {
            heightDisplay = 'default'
        } else {
            heightDisplay = I2S(R2I(this.height)) ?? ''
        }
        display = display + Ascii2String(this.widgetTypeId) + "'"
        display =
            display +
            space +
            'speed_' +
            I2S(R2I(this.speed)) +
            space +
            'immo_' +
            this.getImmolationRadiusStr() +
            space +
            'scale_' +
            scaleDisplay +
            space +
            'height_' +
            heightDisplay
        if (this.isDestructable()) {
            display =
                display + space + 'destructable' + space + 'variations_' + I2S(this.destructableNumberOfVariations)
        }
        if (this.killingEffectStr) {
            display = display + space + this.killingEffectStr
        }
        if (this.isClickableB) {
            display = display + space + 'clickable' + space + I2S(this.maxLife / 10000)
        }
        if (this.isWanderableB) {
            display = display + space + 'wanderable'
        }
        if (this.obstacle) {
            display = display + space + 'obstacle'
        }
        if (this.improvedShellMonsterType) {
            display =
                display +
                space +
                'improvedShell_' +
                this.improvedShellMonsterType.label +
                '_speed' +
                I2S(R2I(this.improvedShellSpeed)) +
                '_life' +
                R2S(this.improvedShellLifeTime) +
                's'
            if (this.improvedShellTargetEffect !== '') {
                display = display + '_' + this.improvedShellTargetEffect
            }
        }
        if (!this.shadow) {
            display = display + space + 'noShadow'
        }
        if (this.baseColorStr) {
            display = display + space + 'color_' + udg_colorCode[this.baseColorId] + this.baseColorStr + '|r'
        }
        const animation = describeMonsterAnimation(this.animation)
        if (animation !== '') {
            display = display + space + 'anim(' + animation + ')'
        }
        if (this.hitboxSize) {
            display =
                display + space + 'hitbox_' + I2S(R2I(this.hitboxSize.width)) + 'x' + I2S(R2I(this.hitboxSize.height))
        }
        if (this.hasHitboxOffset()) {
            display =
                display + space + 'hitboxOffset_' + I2S(R2I(this.hitboxOffsetX)) + '_' + I2S(R2I(this.hitboxOffsetY))
        }
        const alteration = this.slideSpeedAlteration
        if (alteration.ratio !== undefined) {
            display =
                display +
                space +
                'alterSlideSpeed_' +
                (alteration.enabled ? 'on' : 'off') +
                '_x' +
                formatReal(alteration.ratio) +
                '_' +
                formatReal(alteration.duration) +
                's'
            if (alteration.monsterEffect) {
                display = display + '_monsterEffect_' + alteration.monsterEffect
            }
            if (alteration.heroEffect) {
                display = display + '_heroEffect_' + alteration.heroEffect
            }
        }
        if (this.lifeBonusEnabled) {
            display =
                display +
                space +
                'lifeBonus_enabled_nb' +
                I2S(this.lifeBonusNbLivesEarned) +
                '_minSurv' +
                R2S(this.lifeBonusMinimumSurviveTime) +
                's'
        }
        return display
    }

    displayForPlayer = (p: player) => {
        Text.P_timed(p, Constants.TERRAIN_DATA_DISPLAY_TIME, this.toText())
    }

    getImmolationRadius() {
        return this.immolationRadius
    }

    toJson = () => {
        const output = MemoryHandler.getEmptyObject<any>()

        output['label'] = this.label
        output['alias'] = this.theAlias
        output['widgetTypeId'] = Ascii2String(this.widgetTypeId)
        // the same again under its former name, for a MEC core older than the destructable monster types, which reads
        // only that one (a destructable type is still unknown to it, and left out with an error)
        output['unitTypeId'] = output['widgetTypeId']
        output['scale'] = this.scale
        output['immolationRadius'] = S2I(this.getImmolationRadiusStr())
        output['speed'] = R2I(this.speed)
        output['isClickable'] = this.isClickableB
        output['isWanderable'] = this.isWanderableB
        output['killingEffect'] = this.killingEffectStr
        output['nbMeteorsToKill'] = this.maxLife / 10000
        output['height'] = R2I(this.height)
        output['createTerrainLabel'] = this.createTerrainLabel
        output['color'] = this.baseColorStr

        if (this.isDestructable() && this.destructableNumberOfVariations > 1) {
            output['destructableNumberOfVariations'] = this.destructableNumberOfVariations
        }

        if (this.sightRadius > 0) {
            output['sightRadius'] = this.sightRadius
        }

        if (this.obstacle) {
            output['obstacle'] = true
        }

        // by label: the type it points to is saved apart
        if (this.improvedShellMonsterType) {
            output['improvedShellMonster'] = this.improvedShellMonsterType.label
        }
        if (this.improvedShellSpeed !== IMPROVED_SHELL_DEFAULT_SPEED) {
            output['improvedShellSpeed'] = this.improvedShellSpeed
        }
        if (this.improvedShellLifeTime !== IMPROVED_SHELL_DEFAULT_LIFE_TIME) {
            output['improvedShellLifeTime'] = this.improvedShellLifeTime
        }
        if (this.improvedShellTargetEffect !== '') {
            output['improvedShellTargetEffect'] = this.improvedShellTargetEffect
        }

        if (!this.shadow) {
            output['shadow'] = false
        }

        const { when, name, speedRatio, frozenAt, tag, effect } = this.animation
        if (when !== undefined) {
            output['animationMode'] = when
            output['animationName'] = name
            output['animationSpeedRatio'] = speedRatio
            output['animationEffect'] = effect
            output['animationFrozenAt'] = frozenAt
            // the same under its former names for a periodic one, for a MEC core older than -setMonsterAnimation, which
            // reads only those (and plays it at the normal speed)
            if (typeof when === 'number') {
                output['idlePeriod'] = when
                output['idleAnimation'] = name
                output['idleEffect'] = effect
            }
        }
        if (tag) {
            output['animationTag'] = tag
        }

        if (this.hitboxSize) {
            output['hitboxSize'] = {
                width: this.hitboxSize.width,
                height: this.hitboxSize.height,
            }
        }

        if (this.hasHitboxOffset()) {
            output['hitboxOffset'] = { x: this.hitboxOffsetX, y: this.hitboxOffsetY }
        }

        // kept turned off too: its settings are
        if (this.slideSpeedAlteration.ratio !== undefined) {
            const { enabled, ratio, duration, monsterEffect, heroEffect } = this.slideSpeedAlteration
            output['slideSpeedAlteration'] = { enabled, ratio, duration, monsterEffect, heroEffect }
        }

        if (this.lifeBonusEnabled) {
            output['lifeBonusEnabled'] = this.lifeBonusEnabled
            output['lifeBonusNbLivesEarned'] = this.lifeBonusNbLivesEarned
            output['lifeBonusMinimumSurviveTime'] = this.lifeBonusMinimumSurviveTime
        }

        return output
    }
}
