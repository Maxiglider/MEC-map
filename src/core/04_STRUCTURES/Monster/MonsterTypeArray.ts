import { Constants } from 'core/01_libraries/Constants'
import { Text } from 'core/01_libraries/Text'
import {
    compareLabels,
    handlePaginationArgs,
    handlePaginationObj,
    matchesSearchTerm,
} from '../../06_COMMANDS/Helpers/Pagination'
import { BaseArray } from '../BaseArray'
import { MonsterType, noMonsterAnimation } from './MonsterType'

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
            if (mt.shadow === false) {
                monsterType.setShadow(false)
            }
            if (mt.killRectDimensions) {
                monsterType.setKillRectDimensions(mt.killRectDimensions.width, mt.killRectDimensions.height)
            }
            if (mt.hitboxOffset) {
                monsterType.setHitboxOffset(mt.hitboxOffset.x, mt.hitboxOffset.y)
            }
            if (mt.lifeBonusEnabled) {
                monsterType.setLifeBonus(mt.lifeBonusEnabled, mt.lifeBonusNbLivesEarned, mt.lifeBonusMinimumSurviveTime)
            }
        }
    }

    remove = (label: string): boolean => {
        for (const [i, _monsterType] of pairs(this.data)) {
            if (this.data[i].label == label || this.data[i].theAlias == label) {
                this.data[i].destroy()
                delete this.data[i]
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

        const pag = handlePaginationObj(matching, pageNum)

        if (pag.cmds.length === 0) {
            Text.erP(p, searchTerm.length === 0 ? `no monster type saved` : `no monster type matching "${searchTerm}"`)
        } else {
            Text.P_timed(
                p,
                Constants.TERRAIN_DATA_DISPLAY_TIME,
                `|cff00ff00Monster Types (page |cff00ccff${pageNum}|r|cff00ff00/|cff00ccff${pag.totalPages}|r|cff00ff00)|r`
            )
            for (const l of pag.cmds) {
                Text.P_timed(p, Constants.TERRAIN_DATA_DISPLAY_TIME, l)
            }
        }
    }
}
