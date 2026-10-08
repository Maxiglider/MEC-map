import { Constants } from 'core/01_libraries/Constants'
import { Text } from 'core/01_libraries/Text'
import { getUdgMonsterTypes } from '../../../../globals'
import {
    compareLabels,
    handlePaginationArgs,
    handlePaginationObj,
    matchesSearchTerm,
} from '../../06_COMMANDS/Helpers/Pagination'
import { BaseArray } from '../BaseArray'
import { MonsterType } from '../Monster/MonsterType'
import { CasterType } from './CasterType'

export class CasterTypeArray extends BaseArray<CasterType> {
    constructor() {
        super(true)
    }

    getByLabel = (label: string) => {
        for (const [_, casterType] of pairs(this.data)) {
            if (casterType.label === label || casterType.theAlias === label) {
                return casterType
            }
        }

        return null
    }

    isLabelAlreadyUsed = (label: string): boolean => {
        return this.getByLabel(label) !== null
    }

    new = (
        label: string,
        casterMonsterType: MonsterType,
        projectileMonsterType: MonsterType,
        range: number,
        projectileSpeed: number,
        loadTime: number,
        animation: string
    ) => {
        if (this.isLabelAlreadyUsed(label)) {
            return null
        }

        const casterType = new CasterType(
            label,
            casterMonsterType,
            projectileMonsterType,
            range,
            projectileSpeed,
            loadTime,
            animation
        )

        this._new(casterType)

        return casterType
    }

    newFromJson = (casterTypesJson: { [x: string]: any }[]) => {
        for (let ct of casterTypesJson) {
            const casterMT = getUdgMonsterTypes().getByLabel(ct.casterMonsterTypeLabel)
            const projectileMT = getUdgMonsterTypes().getByLabel(ct.projectileMonsterTypeLabel)

            if (!casterMT || !projectileMT) {
                Text.erA('Unknown monster type for caster type "' + ct.label + '"')
            } else {
                const casterType = this.new(
                    ct.label,
                    casterMT,
                    projectileMT,
                    ct.range,
                    ct.projectileSpeed,
                    ct.loadTime,
                    ct.animation
                )
                if (ct.alias) {
                    casterType?.setAlias(ct.alias)
                }
                if (ct.nbShots) {
                    casterType?.setFan(ct.nbShots, ct.shotAngleStep, ct.firstShotAngle)
                }
                if (ct.isBlind) {
                    casterType?.setIsBlind(true)
                }
            }
        }
    }

    remove = (label: string): boolean => {
        for (const [casterTypeId, casterType] of pairs(this.data)) {
            if (casterType.label === label || casterType.theAlias === label) {
                this.data[casterTypeId].destroy()
                delete this.data[casterTypeId]
            }
        }

        return true
    }

    displayPaginatedForPlayer = (p: player, cmd: string) => {
        const { searchTerms, pageNum } = handlePaginationArgs(cmd)
        const searchTerm = searchTerms.join(' ')

        // the ones whose label or alias holds what was typed, alphabetically
        const matching: CasterType[] = []
        for (const [_, casterType] of pairs(this.data)) {
            if (matchesSearchTerm(searchTerm, casterType.label, casterType.theAlias)) {
                matching.push(casterType)
            }
        }
        matching.sort((a, b) => compareLabels(a.label, b.label))

        const pag = handlePaginationObj(matching, pageNum)

        if (pag.cmds.length === 0) {
            Text.erP(p, searchTerm.length === 0 ? `no caster type saved` : `no caster type matching "${searchTerm}"`)
        } else {
            Text.P_timed(
                p,
                Constants.TERRAIN_DATA_DISPLAY_TIME,
                `|cff00ff00Caster Types (page |cff00ccff${pageNum}|r|cff00ff00/|cff00ccff${pag.totalPages}|r|cff00ff00)|r`
            )
            for (const l of pag.cmds) {
                Text.P_timed(p, Constants.TERRAIN_DATA_DISPLAY_TIME, l)
            }
        }
    }
}
