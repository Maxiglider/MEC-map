import { Constants } from 'core/01_libraries/Constants'
import { Text } from 'core/01_libraries/Text'
import {
    compareLabels,
    displayPaginated,
    handlePaginationArgs,
    linesOf,
    matchesSearchTerm,
} from '../../06_COMMANDS/Helpers/Pagination'
import { BaseArray } from '../BaseArray'
import { DEFAULT_SLIDE_SPEED_ALTER_DURATION, MonsterType, noMonsterAnimation } from './MonsterType'

export class MonsterTypeArray extends BaseArray<MonsterType> {
    constructor() {
        super(true)
    }

    getByLabel = (label: string) => {
        for (const [_, monsterType] of pairs(this.data)) {
            if (monsterType.label == label || monsterType.theAlias == label) {
                return monsterType
            }
        }

        return null
    }

    isLabelAlreadyUsed = (label: string): boolean => {
        return this.getByLabel(label) !== null
    }

    new(
        label: string,
        unitTypeId: number,
        scale: number,
        immolationRadius: number,
        speed: number,
        isClickable: boolean
    ) {
        if (this.isLabelAlreadyUsed(label)) {
            throw `MonsterType label already used: "${label}"`
        }

        const monsterType = new MonsterType(label, unitTypeId, scale, immolationRadius, speed, isClickable)
        this._new(monsterType)

        return monsterType
    }

    newFromJson = (monsterTypesJson: { [x: string]: any }[]) => {
        // the type an improved shell turns into may come later in the list: found once they are all loaded
        const improvedShellLabels: { monsterType: MonsterType; label: string }[] = []

        for (let mt of monsterTypesJson) {
            // unitTypeId in the maps saved before a monster type could be a destructable
            const typeIdStr: string = mt.widgetTypeId ?? mt.unitTypeId
            const unitTypeId = FourCC(typeIdStr)
            let monsterType: MonsterType | undefined

            // a type that cannot be made (its unit missing from this map, mostly) is left out, and only it: the levels
            // after it still load, and their monsters of that type say they are unknown. No continue in the catch: it
            // runs in a function of its own in Lua, which a goto cannot leave
            try {
                monsterType = this.new(mt.label, unitTypeId, mt.scale, mt.immolationRadius, mt.speed, mt.isClickable)
            } catch (error) {
                Text.erA(`monster type "${mt.label}" (type ${typeIdStr}) not loaded: ${error}`)
            }

            if (!monsterType) {
                continue
            }

            if (mt.destructableNumberOfVariations) {
                monsterType.setDestructableNumberOfVariations(mt.destructableNumberOfVariations)
            }
            monsterType.setHeight(mt.height)
            monsterType.setNbMeteorsToKill(mt.nbMeteorsToKill)
            if (mt.alias) {
                monsterType.setAlias(mt.alias)
            }
            if (mt.killingEffect) {
                monsterType.setKillingEffectStr(mt.killingEffect)
            }
            if (mt.isWanderable) {
                monsterType.setIsWanderable(mt.isWanderable)
            }
            if (mt.createTerrainLabel) {
                monsterType.setCreateTerrainLabel(mt.createTerrainLabel)
            }
            if (mt.color) {
                monsterType.setBaseColor(mt.color)
            }
            if (mt.sightRadius) {
                monsterType.setSightRadius(mt.sightRadius)
            }
            // "onMove" is no more: the game plays the walk over it, and a tag replaces it
            const animated = mt.animationMode !== undefined && mt.animationMode !== 'onMove'
            if (animated || mt.animationTag) {
                monsterType.setAnimation({
                    when: animated ? mt.animationMode : undefined,
                    name: animated ? mt.animationName : undefined,
                    speedRatio: (animated && mt.animationSpeedRatio) || 1,
                    frozenAt: animated ? mt.animationFrozenAt : undefined,
                    tag: mt.animationTag,
                    effect: animated ? mt.animationEffect : undefined,
                })
            } else if (mt.idlePeriod) {
                // saved before -setMonsterAnimation: a periodic animation, played at the normal speed
                monsterType.setAnimation({
                    ...noMonsterAnimation(),
                    when: mt.idlePeriod,
                    name: mt.idleAnimation,
                    effect: mt.idleEffect,
                })
            }
            if (mt.obstacle) {
                monsterType.setObstacle(true)
            }
            if (mt.improvedShellMonster) {
                improvedShellLabels.push({ monsterType, label: mt.improvedShellMonster })
            }
            if (mt.improvedShellSpeed) {
                monsterType.setImprovedShellSpeed(mt.improvedShellSpeed)
            }
            if (mt.improvedShellLifeTime) {
                monsterType.setImprovedShellLifeTime(mt.improvedShellLifeTime)
            }
            if (mt.improvedShellTargetEffect) {
                monsterType.setImprovedShellTargetEffect(mt.improvedShellTargetEffect)
            }
            if (mt.shadow === false) {
                monsterType.setShadow(false)
            }
            // killRectDimensions: its name in the game data saved before it was called the hitbox
            const hitboxSize = mt.hitboxSize ?? mt.killRectDimensions
            if (hitboxSize) {
                monsterType.setHitboxSize(hitboxSize.width, hitboxSize.height)
            }
            if (mt.slideSpeedAlteration) {
                const { enabled, ratio, duration, monsterEffect, heroEffect } = mt.slideSpeedAlteration
                monsterType.setSlideSpeedAlteration(
                    {
                        enabled: !!enabled,
                        ratio,
                        duration: duration ?? DEFAULT_SLIDE_SPEED_ALTER_DURATION,
                        monsterEffect,
                        heroEffect,
                    },
                    false
                )
            }
            if (mt.hitboxOffset) {
                monsterType.setHitboxOffset(mt.hitboxOffset.x, mt.hitboxOffset.y)
            }
            if (mt.lifeBonusEnabled) {
                monsterType.setLifeBonus(mt.lifeBonusEnabled, mt.lifeBonusNbLivesEarned, mt.lifeBonusMinimumSurviveTime)
            }
        }

        for (const { monsterType, label } of improvedShellLabels) {
            const improvedShellMonsterType = this.getByLabel(label)

            if (improvedShellMonsterType) {
                monsterType.setImprovedShellMonsterType(improvedShellMonsterType)
            } else {
                Text.erA(`monster type "${monsterType.label}": improved shell monster type "${label}" unknown`)
            }
        }
    }

    remove = (label: string): boolean => {
        for (const [i, _monsterType] of pairs(this.data)) {
            if (this.data[i].label == label || this.data[i].theAlias == label) {
                const removed = this.data[i]
                removed.destroy()
                delete this.data[i]

                // a shell hitting a monster of a type turning into this one only dies there now
                for (const [_, monsterType] of pairs(this.data)) {
                    if (monsterType.getImprovedShellMonsterType() === removed) {
                        monsterType.setImprovedShellMonsterType(undefined)
                    }
                }

                return true
            }
        }

        return false
    }

    displayPaginatedForPlayer = (p: player, cmd: string) => {
        const { searchTerms, pageNum } = handlePaginationArgs(cmd)
        const searchTerm = searchTerms.join(' ')

        // the ones whose label or alias holds what was typed, alphabetically
        const matching: MonsterType[] = []
        for (const [_, monsterType] of pairs(this.data)) {
            if (matchesSearchTerm(searchTerm, monsterType.label, monsterType.theAlias)) {
                matching.push(monsterType)
            }
        }
        matching.sort((a, b) => compareLabels(a.label, b.label))

        if (!displayPaginated(p, 'Monster Types', linesOf(matching), pageNum, Constants.TERRAIN_DATA_DISPLAY_TIME)) {
            Text.erP(p, searchTerm.length === 0 ? `no monster type saved` : `no monster type matching "${searchTerm}"`)
        }
    }
}
