import {
    getUdgCasterTypes,
    getUdgLevels,
    getUdgMonsterTypes,
    getUdgTerrainTypes,
    globals,
    udg_monsters,
} from '../../../../globals'
import { ServiceManager } from '../../../Services'
import { Ascii2String, String2Ascii } from '../../01_libraries/Ascii'
import { convertTextToAngle, formatReal, IsBoolString, S2B } from '../../01_libraries/Basic_functions'
import { Constants } from '../../01_libraries/Constants'
import { IsPositiveInteger } from '../../01_libraries/Functions_on_numbers'
import { Text } from '../../01_libraries/Text'
import {
    DEFAULT_CASTER_ANIMATION,
    DEFAULT_CASTER_LOAD_TIME,
    DEFAULT_CASTER_PROJECTILE_SPEED,
    DEFAULT_CASTER_RANGE,
    MAX_CASTER_SHOTS,
    MIN_CASTER_LOAD_TIME,
    MIN_CASTER_PROJECTILE_SPEED,
} from '../../04_STRUCTURES/Caster/CasterType'
import { requestContactChunksRebuild } from '../../04_STRUCTURES/Monster/ContactChunks'
import { IMMOLATION_SKILLS } from '../../04_STRUCTURES/Monster/Immolation_skills'
import { isImmolationSystemEnabled } from '../../04_STRUCTURES/Monster/Immolation_system'
import { MONSTER_TELEPORT_PERIOD_MAX, MONSTER_TELEPORT_PERIOD_MIN } from '../../04_STRUCTURES/Monster/MonsterTeleport'
import {
    describeMonsterAnimation,
    IMPROVED_SHELL_DEFAULT_LIFE_TIME,
    IMPROVED_SHELL_DEFAULT_SPEED,
    MAX_ANIMATION_PERIOD,
    MAX_ANIMATION_SPEED_RATIO,
    MAX_DESTRUCTABLE_VARIATIONS,
    MAX_MONSTER_SIGHT,
    MAX_SLIDE_SPEED_ALTER_DURATION,
    MAX_SLIDE_SPEED_ALTER_RATIO,
    MIN_ANIMATION_PERIOD,
    MonsterType,
    noMonsterAnimation,
    SlideSpeedAlteration,
} from '../../04_STRUCTURES/Monster/MonsterType'
import { CLEAR_MOB_MAX_DURATION, FRONT_MONTANT_DURATION } from '../../04_STRUCTURES/Monster_properties/ClearMob'
import { getRaceSkillBananaMonster, getRaceSkillShellMonster } from '../../04_STRUCTURES/RaceMode/RaceMode'
import { MakeMonsterSimplePatrol } from '../../05_MAKE_STRUCTURES/Make_create_monsters/MakeMonsterSimplePatrol'
import { MakeMonsterTypeAnimationAction } from '../../05_MAKE_STRUCTURES/MakeLastActions/MakeMonsterTypeAnimationAction'
import {
    CmdParam,
    deprecatedForMonsterPicking,
    parseNamedParamsAfterParams,
    parseTextAfterParams,
    tellValue,
    USAGE,
} from '../Helpers/Command_functions'

/** A destructable stands still: its monster type makes immobile monsters only, and true says it was refused */
export const refuseDestructableMonsterType = (p: player, monsterType: MonsterType | null | undefined) => {
    if (monsterType?.isDestructable()) {
        Text.erP(p, `"${monsterType.label}" is a destructable: it can only make immobile monsters`)
        return true
    }
    return false
}

/**
 * Why a monster type made with a unit can't be made with a destructable instead, which stands still and carries no
 * ability: undefined when it can. Its monsters already made, of any level, have to be immobile ones; nothing that
 * moves or throws its monsters may use it.
 */
const whyMonsterTypeCannotBecomeDestructable = (monsterType: MonsterType): string | undefined => {
    if (isImmolationSystemEnabled()) {
        return "a destructable can't kill by immolation, which is on"
    }

    if (monsterType.isClickable()) {
        return 'it is clickable'
    }

    if (monsterType.isWanderable()) {
        return 'it is wanderable'
    }

    // whichever is found first: any of them is enough to refuse, so the order of the walk tells nothing
    for (const [_, monster] of pairs(udg_monsters)) {
        if (monster.mt === monsterType && !monster.canBeDestructable()) {
            return `monster ${monster.getId()} of it isn't an immobile monster (or is carried by a circle mob)`
        }
    }

    let reason: string | undefined
    getUdgLevels().forAll(level => {
        for (const [_, monsterSpawn] of pairs(level.monsterSpawns.getAll())) {
            if (!reason && monsterSpawn.getMonsterType() === monsterType) {
                reason = `monster spawn "${monsterSpawn.getLabel()}" of level ${level.getId()} uses it`
            }
        }
    })
    if (reason) {
        return reason
    }

    getUdgCasterTypes().forAll(casterType => {
        if (
            !reason &&
            (casterType.getCasterMonsterType() === monsterType || casterType.getProjectileMonsterType() === monsterType)
        ) {
            reason = `caster type "${casterType.label}" uses it`
        }
    })
    if (reason) {
        return reason
    }

    if (getRaceSkillBananaMonster() === monsterType || getRaceSkillShellMonster() === monsterType) {
        return 'the race mode throws it'
    }

    return undefined
}

export const initExecuteCommandMake_monsters = () => {
    const { registerCommand } = ServiceManager.getService('Cmd')
    const group = 'make'

    //-newMonster(newm) <label> <unitTypeId> [<immolationRadius> [<speed> [<scale> [<isClickable>]]]]
    registerCommand({
        name: 'newMonster',
        alias: ['newm'],
        group,
        argDescription: '<label> <unitTypeId> [<immolationRadius> [<speed> [<scale> [<isClickable>]]]]',
        description:
            'Add a new monster. The type id can be a destructable one: its monsters can then only be immobile ones, and cannot be clickable',
        cb: ({ cmd, nbParam, param1, param2, param3 }, escaper) => {
            if (nbParam < 2 || nbParam > 6) {
                return USAGE
            }
            //checkParam1
            if (getUdgMonsterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'Label "' + param1 + '" already used')
                return true
            }
            //checkParam2
            if (
                !(StringLength(param2) === 6 && SubStringBJ(param2, 1, 1) === "'" && SubStringBJ(param2, 6, 6) === "'")
            ) {
                Text.erP(escaper.getPlayer(), "Wrong unit or destructable type id (exemple : 'hfoo')")
                return true
            }

            let str = ''

            let immoRadius = 0
            let speed = Constants.DEFAULT_MONSTER_SPEED
            let scale = -1
            let clickable = false

            //checkParam3
            if (nbParam >= 3) {
                immoRadius = S2I(param3)
                if (immoRadius !== 0 && !IMMOLATION_SKILLS[immoRadius]) {
                    Text.erP(
                        escaper.getPlayer(),
                        'Wrong immolation radius ; should be an integer divisible by 5 and between 0 and 400'
                    )
                    return true
                }

                //checkParam4
                if (nbParam >= 4) {
                    str = CmdParam(cmd, 4)
                    if (!IsPositiveInteger(str) || S2I(str) > Constants.MAX_MOVE_SPEED) {
                        Text.erP(
                            escaper.getPlayer(),
                            'Wrong speed value ; should be a positive integer between 0 and 522'
                        )
                        return true
                    }
                    speed = S2R(str)

                    //checkParam5
                    if (nbParam >= 5) {
                        str = CmdParam(cmd, 5)
                        if (S2R(str) <= 0 && str !== 'default' && str !== 'd') {
                            Text.erP(
                                escaper.getPlayer(),
                                'Wrong scale value ; should be a real upper than 0 or "default" or "d"'
                            )
                            return true
                        }
                        if (str !== 'default' && str !== 'd') {
                            scale = S2R(str)
                        }

                        //checkParam6
                        if (nbParam === 6) {
                            str = CmdParam(cmd, 6)
                            if (!IsBoolString(str)) {
                                Text.erP(
                                    escaper.getPlayer(),
                                    "Wrong \"is clickable\" value ; should be 'true', 'false', '0' or '1'"
                                )
                                return true
                            }
                            clickable = S2B(str)
                        }
                    }
                }
            }

            try {
                getUdgMonsterTypes().new(
                    param1,
                    String2Ascii(SubStringBJ(param2, 2, 5) ?? ''),
                    scale,
                    immoRadius,
                    speed,
                    clickable
                )
            } catch (error) {
                Text.erP(escaper.getPlayer(), `${error}`)
                return true
            }

            Text.mkP(escaper.getPlayer(), 'Monster type "' + param1 + '" created')

            return true
        },
    })

    //-setMonsterLabel(setml) <oldMonsterLabel> <newMonsterLabel>
    registerCommand({
        name: 'setMonsterLabel',
        alias: ['setml'],
        group,
        argDescription: '<oldMonsterLabel> <newMonsterLabel>',
        description: 'Change the label of a monster',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (!(nbParam === 2)) {
                return USAGE
            }
            let b = !!getUdgMonsterTypes().getByLabel(param1)
            if (b) {
                b = !getUdgMonsterTypes().isLabelAlreadyUsed(param2)
            }
            if (b) {
                getUdgMonsterTypes().getByLabel(param1)?.setLabel(param2)
                Text.mkP(escaper.getPlayer(), 'label changed to "' + param2 + '"')
            } else {
                Text.erP(escaper.getPlayer(), 'impossible to change label')
            }
            return true
        },
    })

    //-setMonsterAlias(setma) <monsterLabel> [<alias>]
    registerCommand({
        name: 'setMonsterAlias',
        alias: ['setma'],
        group,
        argDescription: '<monsterLabel> [<alias>]',
        description: 'Change the alias of a monster. Without an alias, tells it',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(escaper, getUdgMonsterTypes().getByLabel(param1), 'unknown monster type', mt =>
                    mt.theAlias !== undefined && mt.theAlias !== '' ? 'alias: "' + mt.theAlias + '"' : 'no alias'
                )
            }
            if (!(nbParam === 2)) {
                return USAGE
            }
            let b = !!getUdgMonsterTypes().getByLabel(param1)
            if (b) {
                b = !getUdgMonsterTypes().isLabelAlreadyUsed(param2)
            }
            if (b) {
                getUdgMonsterTypes().getByLabel(param1)?.setAlias(param2)
                Text.mkP(escaper.getPlayer(), 'alias changed to "' + param2 + '"')
            } else {
                Text.erP(escaper.getPlayer(), 'impossible to change alias')
            }
            return true
        },
    })

    //-setMonsterUnit(setmu) <monsterLabel> <unitType>   --> example of unit type : 'ewsp'
    registerCommand({
        name: 'setMonsterUnit',
        alias: ['setmu'],
        group,
        argDescription: '<monsterLabel> [<unitOrDestructableType>]',
        description:
            "Change the unit type of a monster, or give it a destructable type: refused while monsters of it that can't stand as a destructable (moving ones) are made, or a spawn, a caster or the race mode uses it. Without a type, tells it",
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgMonsterTypes().getByLabel(param1),
                    'unknown monster type',
                    mt =>
                        (mt.isDestructable() ? 'destructable' : 'unit') +
                        " type: '" +
                        Ascii2String(mt.getUnitTypeId()) +
                        "'"
                )
            }
            if (!(nbParam === 2)) {
                return USAGE
            }
            //checkParam1
            if (!getUdgMonsterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }
            //checkParam2
            if (
                !(StringLength(param2) === 6 && SubStringBJ(param2, 1, 1) === "'" && SubStringBJ(param2, 6, 6) === "'")
            ) {
                Text.erP(escaper.getPlayer(), "wrong unit or destructable type id (exemple : 'hfoo')")
                return true
            }

            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            const typeId = String2Ascii(SubStringBJ(param2, 2, 5) ?? '')
            const widgetType = MonsterType.getWidgetTypeOf(typeId)
            if (!monsterType || !widgetType) {
                Text.erP(escaper.getPlayer(), "this unit or destructable type doesn't exist")
                return true
            }

            if (widgetType === 'destructable' && !monsterType.isDestructable()) {
                const reason = whyMonsterTypeCannotBecomeDestructable(monsterType)
                if (reason) {
                    Text.erP(escaper.getPlayer(), `can't be made with a destructable: ${reason}`)
                    return true
                }
            }

            monsterType.setUnitTypeId(typeId)
            Text.mkP(
                escaper.getPlayer(),
                widgetType === 'destructable' ? 'destructable type changed' : 'unit type changed'
            )
            return true
        },
    })

    //-setMonsterVariations(setmv) <monsterLabel> [<nbVariations>]
    registerCommand({
        name: 'setMonsterVariations',
        alias: ['setmv'],
        group,
        argDescription: '<monsterLabel> [<nbVariations>]',
        description: `For a monster type made with a destructable: how many variations its destructable has (1 to ${MAX_DESTRUCTABLE_VARIATIONS}), each monster being given one of them at random. Without a number, tells it`,
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgMonsterTypes().getByLabel(param1),
                    'unknown monster type',
                    mt => 'number of variations: ' + I2S(mt.getDestructableNumberOfVariations())
                )
            }
            if (nbParam !== 2) {
                return USAGE
            }

            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            if (!monsterType) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }

            if (!monsterType.isDestructable()) {
                Text.erP(escaper.getPlayer(), `"${monsterType.label}" isn't made with a destructable`)
                return true
            }

            if (!IsPositiveInteger(param2) || !monsterType.setDestructableNumberOfVariations(S2I(param2))) {
                Text.erP(
                    escaper.getPlayer(),
                    `the number of variations should be an integer between 1 and ${MAX_DESTRUCTABLE_VARIATIONS}`
                )
                return true
            }

            Text.mkP(escaper.getPlayer(), 'number of variations changed')
            return true
        },
    })

    //-randomizeMonsterUnitVariation(rdmmuv)
    registerCommand({
        name: 'randomizeMonsterUnitVariation',
        alias: ['rdmmuv'],
        group,
        argDescription: '',
        description:
            'Gives another variation, at random, to the monsters picked - left click for one, left drag or two right clicks for a rectangle - whose monster type is made with a destructable of several variations, until -stop',
        cb: ({ noParam }, escaper) => {
            if (!noParam) {
                return USAGE
            }

            escaper.makeRandomizeMonsterUnitVariation()
            Text.mkP(escaper.getPlayer(), 'randomizing monster variation on')
            return true
        },
    })

    //-setMonsterImmolation(setmi) <monsterLabel> [<immolationRadius>]   --> immolation between 5 and 400, divisible by 5
    registerCommand({
        name: 'setMonsterImmolation',
        alias: ['setmi'],
        group,
        argDescription: '<monsterLabel> [<immolationRadius>]',
        description: 'Change the immolation radius of a monster. Without a radius, tells it',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgMonsterTypes().getByLabel(param1),
                    'unknown monster type',
                    mt => 'immolation radius: ' + mt.getImmolationRadiusStr()
                )
            }
            if (!(nbParam === 2)) {
                return USAGE
            }
            //checkParam1
            if (!getUdgMonsterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }
            //checkParam2
            const x = S2I(param2)
            if (x !== 0 && !IMMOLATION_SKILLS[x]) {
                Text.erP(
                    escaper.getPlayer(),
                    'wrong immolation radius ; should be an integer divisible by 5 and between 0 and 400'
                )
                return true
            }
            if (getUdgMonsterTypes().getByLabel(param1)?.setImmolation(x)) {
                Text.mkP(escaper.getPlayer(), 'immolation changed')
            } else {
                Text.erP(escaper.getPlayer(), "couldn't change immolation")
            }
            return true
        },
    })

    //-setMonsterMoveSpeed(setmms) <monsterLabel> [<speed>]
    registerCommand({
        name: 'setMonsterMoveSpeed',
        alias: ['setmms'],
        group,
        argDescription: '<monsterLabel> [<speed>]',
        description: 'Change the move speed of a monster. Without a speed, tells it',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgMonsterTypes().getByLabel(param1),
                    'unknown monster type',
                    mt => 'move speed: ' + I2S(R2I(mt.getUnitMoveSpeed()))
                )
            }
            if (!(nbParam === 2)) {
                return USAGE
            }
            //checkParam1
            if (!getUdgMonsterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }
            //checkParam2
            if (!IsPositiveInteger(param2) || S2I(param2) > Constants.MAX_MOVE_SPEED) {
                Text.erP(escaper.getPlayer(), 'wrong speed value ; should be a positive integer between 0 and 522')
                return true
            }
            if (getUdgMonsterTypes().getByLabel(param1)?.setUnitMoveSpeed(S2R(param2))) {
                Text.mkP(escaper.getPlayer(), 'move speed changed')
            } else {
                Text.erP(escaper.getPlayer(), "couldn't change move speed")
            }
            return true
        },
    })

    //-setMonsterScale(setms) <monsterLabel> [<scale>]   --> affects the size of this kind of monster
    registerCommand({
        name: 'setMonsterScale',
        alias: ['setms'],
        group,
        argDescription: '<monsterLabel> [<scale>]',
        description: 'Change the scale of a monster. Without a scale, tells it',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgMonsterTypes().getByLabel(param1),
                    'unknown monster type',
                    mt => 'scale: ' + (mt.getScale() === -1 ? 'default' : R2S(mt.getScale()))
                )
            }
            if (!(nbParam === 2)) {
                return USAGE
            }
            //checkParam1
            if (!getUdgMonsterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }
            //checkParam2
            if (S2R(param2) <= 0 && param2 !== 'default' && param2 !== 'd') {
                Text.erP(escaper.getPlayer(), 'wrong scale value ; should be a real upper than 0 or "default" or "d"')
                return true
            }

            let x = 0
            if (param2 === 'default' || param2 === 'd') {
                x = -1
            } else {
                x = S2R(param2)
            }

            if (getUdgMonsterTypes().getByLabel(param1)?.setScale(x)) {
                Text.mkP(escaper.getPlayer(), 'scale changed')
            } else {
                Text.erP(escaper.getPlayer(), "couldn't change scale, probably because the old value is the same")
            }
            return true
        },
    })

    //-setMonsterCreateTerrain(setmct) <monsterLabel> [<terrainLabel>]   --> Create terrain
    registerCommand({
        name: 'setMonsterCreateTerrain',
        alias: ['setmct'],
        group,
        argDescription: '<monsterLabel> [<terrainLabel>]',
        description:
            'Use a monster type to change the terrain type at the position of its monsters. Obsolete, prefer the -saveTerrain feature. Without a terrain, tells it.',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgMonsterTypes().getByLabel(param1),
                    'unknown monster type',
                    mt => 'create terrain: ' + (mt.getCreateTerrainLabel() ?? 'none')
                )
            }
            if (!(nbParam === 2)) {
                return USAGE
            }

            const monsterType = getUdgMonsterTypes().getByLabel(param1)

            //checkParam1
            if (!monsterType) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }

            //checkParam2
            if (!getUdgTerrainTypes().getByLabel(param2)) {
                monsterType.setCreateTerrainLabel(undefined)
                Text.mkP(escaper.getPlayer(), 'Create terrain disabled')
                return true
            }

            monsterType.setCreateTerrainLabel(param2)
            Text.mkP(escaper.getPlayer(), `Create terrain changed to: ${param2}`)
            return true
        },
    })

    //-setMonsterClickable(setmc) <monsterLabel> [<boolean clickable>]   --> sets if locust or not for this kind of monster
    registerCommand({
        name: 'setMonsterClickable',
        alias: ['setmc'],
        group,
        argDescription: '<monsterLabel> [<boolean clickable>]',
        description:
            'Sets if monsters are clickable for this kind of monster. Does not apply to destructables, for them you have to set the value "Art - Selectable In Game" in the World Editor as needed. Without a boolean, tells whether it is',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgMonsterTypes().getByLabel(param1),
                    'unknown monster type',
                    mt => 'this monster type is ' + (mt.isClickable() ? 'clickable' : 'unclickable')
                )
            }
            if (!(nbParam === 2)) {
                return USAGE
            }
            //checkParam1
            if (!getUdgMonsterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }
            //checkParam2
            if (!IsBoolString(param2)) {
                Text.erP(escaper.getPlayer(), "wrong \"is clickable\" value ; should be 'true', 'false', '0' or '1'")
                return true
            }
            // no native makes a destructable selectable or not: only its type in the object data does
            if (getUdgMonsterTypes().getByLabel(param1)?.isDestructable()) {
                Text.erP(
                    escaper.getPlayer(),
                    'this monster type is a destructable: set "Art - Selectable In Game" of its type in the World Editor instead'
                )
                return true
            }
            if (getUdgMonsterTypes().getByLabel(param1)?.setIsClickable(S2B(param2))) {
                if (S2B(param2)) {
                    Text.mkP(escaper.getPlayer(), 'this monster type is now clickable')
                } else {
                    Text.mkP(escaper.getPlayer(), 'this monster type is now unclickable')
                }
            } else {
                if (S2B(param2)) {
                    Text.erP(escaper.getPlayer(), 'this monster type is already clickable')
                } else {
                    Text.erP(escaper.getPlayer(), 'this monster type is already unclickable')
                }
            }
            return true
        },
    })

    //-setMonsterKillEffect(setmke) <monsterLabel> [<killingEffect>]
    registerCommand({
        name: 'setMonsterKillEffect',
        alias: ['setmke'],
        group,
        argDescription: '<monsterLabel> [<killingEffect>]',
        description: 'Sets the killing effect of a monster. Without an effect, tells it',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgMonsterTypes().getByLabel(param1),
                    'unknown monster type',
                    mt => 'kill effect: ' + (mt.getKillingEffectStr() ?? 'none')
                )
            }
            if (!(nbParam === 2)) {
                return USAGE
            }
            //checkParam1
            if (!getUdgMonsterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }
            getUdgMonsterTypes().getByLabel(param1)?.setKillingEffectStr(param2)
            Text.mkP(escaper.getPlayer(), 'kill effect changed for this monster type')
            return true
        },
    })

    //-setMonsterColor(setmc) <monsterLabel> [<color>|none]
    registerCommand({
        name: 'setMonsterColor',
        alias: ['setmcr'],
        group,
        argDescription: '<monsterLabel> [<color>|none]',
        description:
            'Sets the color every unit of this monster type wears, or none to keep its owner color. Without a color, tells it',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgMonsterTypes().getByLabel(param1),
                    'unknown monster type',
                    mt => 'color: ' + (mt.getBaseColorStr() ?? 'none')
                )
            }
            if (!(nbParam === 2)) {
                return USAGE
            }
            //checkParam1
            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            if (!monsterType) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }
            //checkParam2
            if (param2 === 'none' || param2 === 'n') {
                monsterType.removeBaseColor()
                Text.mkP(escaper.getPlayer(), 'color removed for this monster type')
                return true
            }
            if (!monsterType.setBaseColor(param2)) {
                Text.erP(escaper.getPlayer(), 'unknown color')
                return true
            }
            Text.mkP(escaper.getPlayer(), 'color changed for this monster type')
            return true
        },
    })

    //-setMonsterAnimation(setmanim) <monsterLabel> [anim=<animation>] [when=once|<period>|never] [speedRatio=<ratio>] [frozenAt=<time>] [tag=<tag>] [effect=<effect>]
    registerCommand({
        name: 'setMonsterAnimation',
        alias: ['setmanim'],
        group,
        argDescription:
            '<monsterLabel> [anim=<animation>] [when=once|<period>|never] [speedRatio=<ratio>] [frozenAt=<time>] [tag=<tag>] [effect=<effect>]',
        description:
            'Makes every unit of this monster type play an animation on its own, as it appears (when=once, by default), then every <period> seconds. ' +
            'speedRatio: the speed it is played at (1 by default), which stays on the unit, its walk included. ' +
            'frozenAt: it stops that many seconds into the animation, until played again - not for the monsters moving by orders (patrols, spawns, wandering ones), whose walk the game plays. ' +
            'tag: an animation tag its units wear, the game then playing "walk <tag>" for their walk, "stand <tag>"... if their model has them. ' +
            'effect: an effect over its head each time the animation is played. ' +
            'What is not given is kept; <param>=none removes it; when=never removes everything. The animation "between double quotes" if it has spaces: anim="stand second". Without a setting, tells the animation of the type',
        cb: ({ cmd, nbParam, param1 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(escaper, getUdgMonsterTypes().getByLabel(param1), 'unknown monster type', mt => {
                    const animation = describeMonsterAnimation(mt.getAnimation())
                    return 'animation: ' + (animation !== '' ? animation : 'none')
                })
            }
            if (nbParam < 2) {
                return USAGE
            }
            //checkParam1
            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            if (!monsterType) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }
            //the others: key=value
            const params = parseNamedParamsAfterParams(cmd, 1)
            if (!params) {
                return USAGE
            }

            const before = monsterType.getAnimation()
            let after = monsterType.getAnimation()
            const error = (message: string) => {
                Text.erP(escaper.getPlayer(), message)
                return true as const
            }
            const real = (key: string, value: string) => {
                const n = tonumber(value)
                return n === undefined ? error(`${key} must be a number, or none`) : n
            }

            // in an order of their own: the order pairs walks a table of strings in may differ from a machine to another
            const keys = ['when', 'anim', 'speedratio', 'frozenat', 'tag', 'effect']
            for (const [key] of pairs(params)) {
                if (typeof key !== 'string' || !keys.includes(key)) {
                    return error(`unknown parameter "${key}": anim, when, speedRatio, frozenAt, tag or effect`)
                }
            }

            for (const key of keys) {
                const value = params[key]
                if (value === undefined) {
                    continue
                }
                const removed = value.toLowerCase() === 'none'
                if (key === 'when') {
                    const when = value.toLowerCase()
                    if (when === 'never') {
                        if (nbParam > 2) {
                            return error('when=never removes everything: give it alone')
                        }
                        after = noMonsterAnimation()
                    } else if (when === 'once') {
                        after.when = 'once'
                    } else {
                        const period = real(key, value)
                        if (period === true) {
                            return true
                        }
                        if (period < MIN_ANIMATION_PERIOD || period > MAX_ANIMATION_PERIOD) {
                            return error(
                                `the period must be between ${R2S(MIN_ANIMATION_PERIOD)} and ${R2S(MAX_ANIMATION_PERIOD)} seconds, or once or never`
                            )
                        }
                        after.when = period
                    }
                } else if (key === 'anim') {
                    after.name = removed ? undefined : value
                } else if (key === 'speedratio') {
                    const speedRatio = removed ? 1 : real(key, value)
                    if (speedRatio === true) {
                        return true
                    }
                    if (speedRatio <= 0 || speedRatio > MAX_ANIMATION_SPEED_RATIO) {
                        return error(`the speed ratio must be over 0 and up to ${R2S(MAX_ANIMATION_SPEED_RATIO)}`)
                    }
                    after.speedRatio = speedRatio
                } else if (key === 'frozenat') {
                    const frozenAt = removed ? undefined : real(key, value)
                    if (frozenAt === true) {
                        return true
                    }
                    if (frozenAt !== undefined && frozenAt < 0) {
                        return error('frozenAt must be 0 or more seconds')
                    }
                    after.frozenAt = frozenAt
                } else if (key === 'tag') {
                    after.tag = removed ? undefined : value
                } else if (key === 'effect') {
                    after.effect = removed ? undefined : value
                }
            }

            // something to play is played once at least, as it appears
            if (after.when === undefined && (after.name || after.effect || after.frozenAt !== undefined)) {
                after.when = 'once'
            }

            if (!monsterType.setAnimation(after, true)) {
                return error('wrong animation values')
            }
            const now = monsterType.getAnimation()
            escaper.newAction(new MakeMonsterTypeAnimationAction(monsterType, before, now))

            const description = describeMonsterAnimation(now)
            Text.mkP(
                escaper.getPlayer(),
                description === ''
                    ? 'animation removed for this monster type'
                    : 'animation of this monster type: ' + description
            )
            return true
        },
    })

    //-setMonsterSight(setmros) <monsterLabel> [<sight>]
    registerCommand({
        name: 'setMonsterRadiusOfSight',
        alias: ['setmros'],
        group,
        argDescription: '<monsterLabel> [<sight>]',
        description:
            'Sets how far every unit of this monster type sees, sharing it with everyone (a lamp of a dark level); 0 gives it no sight at all, as MEC does. Without a sight, tells it',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgMonsterTypes().getByLabel(param1),
                    'unknown monster type',
                    mt => 'sight: ' + I2S(R2I(mt.getSightRadius()))
                )
            }
            if (!(nbParam === 2)) {
                return USAGE
            }
            //checkParam1
            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            if (!monsterType) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }
            //checkParam2
            const sight = S2I(param2)
            if (!monsterType.setSightRadius(sight)) {
                Text.erP(escaper.getPlayer(), `the sight must be between 0 and ${I2S(MAX_MONSTER_SIGHT)}`)
                return true
            }
            Text.mkP(
                escaper.getPlayer(),
                sight > 0 ? 'sight changed for this monster type' : 'sight removed for this monster type'
            )
            return true
        },
    })

    //-setMonsterMeteorsToKill(setmmtk) <monsterLabel> [<meteorNumber>]
    registerCommand({
        name: 'setMonsterMeteorsToKill',
        alias: ['setmmtk'],
        group,
        argDescription: '<monsterLabel> [<meteorNumber>]',
        description: 'Sets the number of meteors to kill for this monster type. Without a number, tells it',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgMonsterTypes().getByLabel(param1),
                    'unknown monster type',
                    mt => 'number of meteors to kill: ' + I2S(R2I(mt.getMaxLife() / 10000))
                )
            }
            if (!(nbParam === 2)) {
                return USAGE
            }
            //checkParam1
            if (!getUdgMonsterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }
            //checkParam2
            if (!(IsPositiveInteger(param2) && S2I(param2) > 0 && S2I(param2) < 10)) {
                Text.erP(escaper.getPlayer(), 'param2 must be an integer between 1 and 9')
                return true
            }
            getUdgMonsterTypes().getByLabel(param1)?.setNbMeteorsToKill(S2I(param2))
            Text.mkP(escaper.getPlayer(), 'number of meteors to kill changed for this monster type')
            return true
        },
    })

    //-setMonsterHeight(setmh) <monsterLabel> [<height>|default|d]
    registerCommand({
        name: 'setMonsterHeight',
        alias: ['setmh'],
        group,
        argDescription: '<monsterLabel> [<height>|default|d]',
        description: 'Sets the height of a monster. Without a height, tells it',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgMonsterTypes().getByLabel(param1),
                    'unknown monster type',
                    mt => 'height: ' + (mt.getHeight() === -1 ? 'default' : I2S(R2I(mt.getHeight())))
                )
            }
            if (!(nbParam === 2)) {
                return USAGE
            }
            //checkParam1
            if (!getUdgMonsterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }

            let x = 0

            //checkParam2
            if (param2 === 'default' || param2 === 'd') {
                x = -1
            } else if (S2R(param2) > 0 || param2 === '0') {
                x = S2R(param2)
            } else {
                Text.erP(escaper.getPlayer(), 'wrong height ; should be a positive real or "default" or "d"')
                return true
            }
            if (getUdgMonsterTypes().getByLabel(param1)?.setHeight(x)) {
                Text.mkP(escaper.getPlayer(), 'height changed for this monster type')
            } else {
                Text.erP(escaper.getPlayer(), 'the height is already to this value')
            }
            return true
        },
    })

    //-setMonsterHitboxSize(setmhs) <monsterLabel> [<width> <height>]
    registerCommand({
        name: 'setMonsterHitboxSize',
        alias: ['setmhs'],
        group,
        argDescription: '<monsterLabel> [<width> <height>]',
        description:
            'Sets dimensions of a rectangle kill zone around the monsters of that type, in addition to their immolation circle: height along their angle, width across. An immobile monster lays it once, turned with its angle; a monster that moves carries it, turned with its facing. Without a size, tells it',
        cb: ({ nbParam, param1, param2, param3 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(escaper, getUdgMonsterTypes().getByLabel(param1), 'unknown monster type', mt => {
                    const size = mt.getHitboxSize()
                    return size ? 'hitbox size: ' + I2S(R2I(size.width)) + 'x' + I2S(R2I(size.height)) : 'no hitbox'
                })
            }
            if (nbParam !== 3) {
                return USAGE
            }

            //checkParam1
            if (!getUdgMonsterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }

            //checkParam 2 & 3
            const width = S2I(param2)
            const height = S2I(param3)
            if (width <= 0 || height <= 0) {
                Text.erP(escaper.getPlayer(), 'wrong width or height ; should be positives integers')
                return true
            }

            if (getUdgMonsterTypes().getByLabel(param1)?.setHitboxSize(width, height)) {
                Text.mkP(escaper.getPlayer(), 'hitbox size changed for this monster type')
            } else {
                Text.erP(escaper.getPlayer(), 'the hitbox size have to be minimum 32x32')
            }
            return true
        },
    })

    //-moveMonster(mvm)   --> pick monsters, then where they go
    registerCommand({
        name: 'moveMonster',
        alias: ['mvm'],
        group,
        argDescription: '',
        description:
            'Pick monsters - left click for one, left drag or two right clicks for a rectangle - then right click where their centre goes, until -stop. ' +
            'Meanwhile: shift + mouse turns them, End mirrors them, ctrl + click pastes copies, -cancel lets them go. ' +
            'A click of the mouse wheel on a monster moves it without this command',
        cb: ({ noParam }, escaper) => {
            if (!noParam) {
                return USAGE
            }

            escaper.makeMoveMonster()
            Text.mkP(escaper.getPlayer(), 'Move monster mode on')
            return true
        },
    })

    //-setMonsterHitboxOffset(setmho) <monsterLabel> [<offsetX> <offsetY>] | clicks(c)
    registerCommand({
        name: 'setMonsterHitboxOffset',
        alias: ['setmho'],
        group,
        argDescription: '<monsterLabel> [<offsetX> <offsetY>] | clicks(c)',
        description:
            'Moves the hitbox (collision circle and hitbox) of a monster type whose model is not centred on its unit: along the X and Y of the map, whatever the facing of the monster. 0 0 to remove it. ' +
            'With "clicks": click a monster of your making level, then where the centre of its collision circle goes, until -stop. Without an offset, tells it',
        cb: ({ nbParam, param1, param2, param3 }, escaper) => {
            if (nbParam === 1 && param1 !== 'clicks' && param1 !== 'c') {
                return tellValue(
                    escaper,
                    getUdgMonsterTypes().getByLabel(param1),
                    'unknown monster type',
                    mt => 'hitbox offset: ' + I2S(R2I(mt.getHitboxOffsetX())) + ' ' + I2S(R2I(mt.getHitboxOffsetY()))
                )
            }
            if (nbParam === 1 && (param1 === 'clicks' || param1 === 'c')) {
                escaper.makeMonsterHitboxOffset()
                Text.mkP(escaper.getPlayer(), 'hitbox offset setting on: click a monster')
                return true
            }

            if (nbParam !== 3) {
                return USAGE
            }

            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            if (!monsterType) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }

            monsterType.setHitboxOffset(S2R(param2), S2R(param3))
            // the spawned monsters already on the map were put in the contact chunks with the previous offset
            requestContactChunksRebuild()
            Text.mkP(
                escaper.getPlayer(),
                monsterType.hasHitboxOffset() ? 'hitbox offset changed for this monster type' : 'hitbox offset removed'
            )
            return true
        },
    })

    //-setMonsterLifeBonus(setmlb) <monsterLabel> <width> <height>
    registerCommand({
        name: 'setMonsterLifeBonus',
        alias: ['setmlb'],
        group,
        argDescription: '<monsterLabel> [<enabled> [<nbLivesEarned = 1> [<minimumSurviveTime = 0>]]]',
        description:
            'Enables or disables the life bonus characteristic for a monster type. If enabled, a monster will gives lives when a hero touches them and survives the required time. Without enabled, tells it.',
        cb: ({ nbParam, param1, param2, param3, param4 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(escaper, getUdgMonsterTypes().getByLabel(param1), 'unknown monster type', mt => {
                    const lifeBonus = mt.getLifeBonus()
                    return lifeBonus
                        ? 'life bonus enabled: ' +
                              I2S(lifeBonus.nbLivesEarned) +
                              ' lives earned, minimum survive time ' +
                              R2S(lifeBonus.minimumSurviveTime)
                        : 'life bonus disabled'
                })
            }
            if (nbParam < 2 || nbParam > 4) {
                return USAGE
            }

            //checkParam1
            const mt = getUdgMonsterTypes().getByLabel(param1)
            if (!mt) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }

            //checkParam2
            if (!IsBoolString(param2)) {
                return USAGE
            }
            const enabling = S2B(param2)

            //checkParam3
            let nbLivesEarned: number | undefined
            if (nbParam >= 3) {
                if (!IsPositiveInteger(param3)) {
                    return USAGE
                }
                nbLivesEarned = S2I(param3)
            }

            //checkParam4
            let minimumSurviveTime: number | undefined
            if (nbParam >= 4) {
                if (S2R(param4) < 0) {
                    return USAGE
                }
                minimumSurviveTime = S2R(param4)
            }

            //apply the command
            mt.setLifeBonus(enabling, nbLivesEarned, minimumSurviveTime)
            Text.mkP(escaper.getPlayer(), 'life bonus characteristic updated for this monster type')

            return true
        },
    })

    //-setLifeBonusMessageDuration(setlbmd) [<duration>]
    registerCommand({
        name: 'setLifeBonusMessageDuration',
        alias: ['setlbmd'],
        group,
        argDescription: '[<duration>]',
        description:
            'Sets how many seconds the message "<player> has earned n lives for the team!" stays when a hero earns lives from a monster with a life bonus (3 by default). Without a duration, tells it',
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam === 0) {
                Text.mkP(escaper.getPlayer(), 'life bonus message duration: ' + R2S(globals.lifeBonusMessageDuration))
                return true
            }
            if (nbParam !== 1) {
                return USAGE
            }

            const duration = S2R(param1)
            if (duration <= 0) {
                return USAGE
            }

            globals.lifeBonusMessageDuration = duration
            Text.mkP(escaper.getPlayer(), 'life bonus message duration changed')

            return true
        },
    })

    //-setMonsterObstacle(setmo) <monsterLabel> [<boolean>]
    registerCommand({
        name: 'setMonsterObstacle',
        alias: ['setmo'],
        group,
        argDescription: '<monsterLabel> [<boolean>]',
        description:
            'The monsters of an obstacle type kill nobody: a sliding hero glides along them instead of going through, keeping its facing, a walking one walks along them, and both are pushed to their edge when they come onto them. Their shape is their immolation circle, and their hitbox if they have one. Without a boolean, tells whether it is',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgMonsterTypes().getByLabel(param1),
                    'unknown monster type',
                    mt => 'monster type ' + (mt.isObstacle() ? 'an obstacle' : 'killing')
                )
            }
            if (nbParam !== 2 || !IsBoolString(param2)) {
                return USAGE
            }
            //checkParam 1
            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            if (!monsterType) {
                Text.erP(escaper.getPlayer(), 'unknown monster type "' + param1 + '"')
                return true
            }
            //apply command
            const obstacle = S2B(param2)
            if (!monsterType.setObstacle(obstacle)) {
                Text.erP(escaper.getPlayer(), 'this monster type is already ' + (obstacle ? 'an obstacle' : 'killing'))
                return true
            }
            Text.mkP(escaper.getPlayer(), 'monster type now ' + (obstacle ? 'an obstacle' : 'killing'))
            return true
        },
    })

    //-setMonsterKillableWithSkills(setmkws) <monsterLabel> [<boolean>]
    registerCommand({
        name: 'setMonsterKillableWithSkills',
        alias: ['setmkws'],
        group,
        argDescription: '<monsterLabel> [<boolean>]',
        description:
            'A race banana or shell touching a monster of this type kills it. A trigger mob killed sets its clear mob off. Off by default; without a boolean, tells whether it is',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam < 1 || nbParam > 2 || (nbParam === 2 && !IsBoolString(param2))) {
                return USAGE
            }
            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            if (!monsterType) {
                Text.erP(escaper.getPlayer(), 'unknown monster type "' + param1 + '"')
                return true
            }
            if (nbParam === 1) {
                Text.P(
                    escaper.getPlayer(),
                    'monster type ' +
                        (monsterType.isKillableWithSkills() ? 'killable' : 'not killable') +
                        ' with skills'
                )
                return true
            }
            const killable = S2B(param2)
            if (!monsterType.setKillableWithSkills(killable)) {
                Text.erP(
                    escaper.getPlayer(),
                    'this monster type is already ' + (killable ? 'killable' : 'not killable') + ' with skills'
                )
                return true
            }
            Text.mkP(
                escaper.getPlayer(),
                'monster type now ' + (killable ? 'killable' : 'not killable') + ' with skills'
            )
            return true
        },
    })

    //-setMonsterImprovedShellTrigger(setmist) <monsterLabel> [<boolean> [<improvedShellMonsterLabel>]]
    registerCommand({
        name: 'setMonsterImprovedShellTrigger',
        alias: ['setmist'],
        group,
        argDescription: '<monsterLabel> [<boolean> [<improvedShellMonsterLabel>]]',
        description:
            'A race shell hitting a monster of this type turns into a monster of the improved shell type, homing in on the hero just ahead of its thrower in the level. The thrower first, the shell only disappears. True needs the improved shell monster type. Without a boolean, tells it',
        cb: ({ nbParam, param1, param2, param3 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgMonsterTypes().getByLabel(param1),
                    'unknown monster type "' + param1 + '"',
                    mt => {
                        const improvedShellMonsterType = mt.getImprovedShellMonsterType()
                        return improvedShellMonsterType
                            ? 'a shell hitting this monster type turns into "' + improvedShellMonsterType.label + '"'
                            : 'a shell hitting this monster type only disappears'
                    }
                )
            }
            if (nbParam < 2 || nbParam > 3 || !IsBoolString(param2)) {
                return USAGE
            }
            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            if (!monsterType) {
                Text.erP(escaper.getPlayer(), 'unknown monster type "' + param1 + '"')
                return true
            }
            if (!S2B(param2)) {
                monsterType.setImprovedShellMonsterType(undefined)
                Text.mkP(escaper.getPlayer(), 'a shell hitting this monster type now only disappears')
                return true
            }
            if (nbParam !== 3) {
                Text.erP(escaper.getPlayer(), 'the improved shell monster type is needed')
                return true
            }
            const improvedShellMonsterType = getUdgMonsterTypes().getByLabel(param3)
            if (!improvedShellMonsterType) {
                Text.erP(escaper.getPlayer(), 'unknown monster type "' + param3 + '"')
                return true
            }
            monsterType.setImprovedShellMonsterType(improvedShellMonsterType)
            Text.mkP(
                escaper.getPlayer(),
                'a shell hitting this monster type now turns into "' + improvedShellMonsterType.label + '"'
            )
            return true
        },
    })

    //-setMonsterImprovedShellSpeed(setmiss) <monsterLabel> [<speed>]
    registerCommand({
        name: 'setMonsterImprovedShellSpeed',
        alias: ['setmiss'],
        group,
        argDescription: '<monsterLabel> [<speed>]',
        description: `Speed of the improved shell a shell hitting a monster of this type turns into. Default: ${IMPROVED_SHELL_DEFAULT_SPEED}. Without a speed, tells it`,
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgMonsterTypes().getByLabel(param1),
                    'unknown monster type',
                    mt => 'improved shell speed: ' + R2S(mt.getImprovedShellSpeed())
                )
            }
            if (nbParam !== 2) {
                return USAGE
            }
            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            if (!monsterType) {
                Text.erP(escaper.getPlayer(), 'unknown monster type "' + param1 + '"')
                return true
            }
            if (!monsterType.setImprovedShellSpeed(S2R(param2))) {
                Text.erP(escaper.getPlayer(), 'the speed must be a real above 0')
                return true
            }
            Text.mkP(escaper.getPlayer(), 'improved shell speed changed')
            return true
        },
    })

    //-setMonsterImprovedShellLifeTime(setmislt) <monsterLabel> [<lifeTime>]
    registerCommand({
        name: 'setMonsterImprovedShellLifeTime',
        alias: ['setmislt'],
        group,
        argDescription: '<monsterLabel> [<lifeTime>]',
        description: `How long the improved shell a shell hitting a monster of this type turns into flies, in seconds. Default: ${IMPROVED_SHELL_DEFAULT_LIFE_TIME}. Without a life time, tells it`,
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgMonsterTypes().getByLabel(param1),
                    'unknown monster type',
                    mt => 'improved shell life time: ' + R2S(mt.getImprovedShellLifeTime())
                )
            }
            if (nbParam !== 2) {
                return USAGE
            }
            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            if (!monsterType) {
                Text.erP(escaper.getPlayer(), 'unknown monster type "' + param1 + '"')
                return true
            }
            if (!monsterType.setImprovedShellLifeTime(S2R(param2))) {
                Text.erP(escaper.getPlayer(), 'the life time must be a real above 0')
                return true
            }
            Text.mkP(escaper.getPlayer(), 'improved shell life time changed')
            return true
        },
    })

    //-setMonsterImprovedShellTargetEffect(setmiste) <monsterLabel> [<effect>|none]
    registerCommand({
        name: 'setMonsterImprovedShellTargetEffect',
        alias: ['setmiste'],
        group,
        argDescription: '<monsterLabel> [<effect>|none]',
        description:
            'Effect shown over the head of the hero the improved shell homes in on, as long as the improved shell lives. Default: none. Without an effect, tells it',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgMonsterTypes().getByLabel(param1),
                    'unknown monster type',
                    mt =>
                        'improved shell target effect: ' +
                        (mt.getImprovedShellTargetEffect() !== '' ? mt.getImprovedShellTargetEffect() : 'none')
                )
            }
            if (nbParam !== 2) {
                return USAGE
            }
            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            if (!monsterType) {
                Text.erP(escaper.getPlayer(), 'unknown monster type "' + param1 + '"')
                return true
            }
            monsterType.setImprovedShellTargetEffect(param2 === 'none' ? '' : param2)
            Text.mkP(escaper.getPlayer(), 'improved shell target effect changed')
            return true
        },
    })

    //-setMonsterShadow(setmsw) <monsterLabel> [<boolean>]
    registerCommand({
        name: 'setMonsterShadow',
        alias: ['setmsw'],
        group,
        argDescription: '<monsterLabel> [<boolean>]',
        description:
            'Whether the monsters of a type have a shadow: true by default, false removes it, for every player. Without a boolean, tells whether they have one',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgMonsterTypes().getByLabel(param1),
                    'unknown monster type',
                    mt => 'this monster type is ' + (mt.hasShadow() ? 'with' : 'without') + ' shadow'
                )
            }
            if (nbParam !== 2 || !IsBoolString(param2)) {
                return USAGE
            }

            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            if (!monsterType) {
                Text.erP(escaper.getPlayer(), 'unknown monster type "' + param1 + '"')
                return true
            }

            const shadow = S2B(param2)
            if (!monsterType.setShadow(shadow)) {
                Text.erP(
                    escaper.getPlayer(),
                    'this monster type is already ' + (shadow ? 'with' : 'without') + ' shadow'
                )
                return true
            }
            Text.mkP(escaper.getPlayer(), 'monster type now ' + (shadow ? 'with' : 'without') + ' shadow')
            return true
        },
    })

    //-setMonsterAlterSlideSpeed(setmass) <monsterLabel> [on|off] [ratio=<ratio>] [duration=<duration>] [heroEffect=<model>]
    registerCommand({
        name: 'setMonsterAlterSlideSpeed',
        alias: ['setmass'],
        group,
        argDescription: '<monsterLabel> [on|off] [ratio=<ratio>] [duration=<duration>] [heroEffect=<model>]',
        description:
            'Touching a monster of this type no longer kills: for <duration> seconds, the hero slides at <ratio> times the base slide speed of the terrain it is on (or of -setSlideSpeed). ' +
            `ratio: from 0 to ${MAX_SLIDE_SPEED_ALTER_RATIO}, but not 1, which would change nothing. ` +
            `duration: over 0 and up to ${MAX_SLIDE_SPEED_ALTER_DURATION} seconds, 2 by default. ` +
            'heroEffect: an effect over the head of the hero while it lasts.',
        cb: ({ cmd, nbParam, param1, param2 }, escaper) => {
            if (nbParam < 1) {
                return USAGE
            }
            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            if (!monsterType) {
                Text.erP(escaper.getPlayer(), 'unknown monster type "' + param1 + '"')
                return true
            }

            const describe = (alteration: SlideSpeedAlteration) =>
                alteration.ratio === undefined
                    ? 'none'
                    : (alteration.enabled ? 'on' : 'off') +
                      ', speed x' +
                      formatReal(alteration.ratio) +
                      ' for ' +
                      formatReal(alteration.duration) +
                      's' +
                      (alteration.heroEffect ? ', hero effect ' + alteration.heroEffect : '')

            if (nbParam === 1) {
                Text.mkP(
                    escaper.getPlayer(),
                    'slide speed alteration of this monster type: ' + describe(monsterType.getSlideSpeedAlteration())
                )
                return true
            }

            const error = (message: string) => {
                Text.erP(escaper.getPlayer(), message)
                return true as const
            }

            // on or off before the settings, as a word of its own
            let enabled = true
            let skippedParams = 1
            if (param2.indexOf('=') === -1) {
                if (!IsBoolString(param2)) {
                    return USAGE
                }
                enabled = S2B(param2)
                skippedParams = 2
            }

            const params = nbParam > skippedParams ? parseNamedParamsAfterParams(cmd, skippedParams) : {}
            if (!params) {
                return USAGE
            }

            // in an order of their own: the order pairs walks a table of strings in may differ from a machine to another
            const keys = ['ratio', 'duration', 'heroeffect']
            for (const [key] of pairs(params)) {
                if (typeof key !== 'string' || !keys.includes(key)) {
                    return error(`unknown parameter "${key}": ratio, duration or heroEffect`)
                }
            }

            const after: SlideSpeedAlteration = { ...monsterType.getSlideSpeedAlteration(), enabled }

            for (const key of keys) {
                const value = params[key]
                if (value === undefined) {
                    continue
                }
                if (key === 'ratio' || key === 'duration') {
                    const n = tonumber(value)
                    if (n === undefined) {
                        return error(`${key} must be a number`)
                    }
                    if (key === 'ratio') {
                        if (n < 0 || n > MAX_SLIDE_SPEED_ALTER_RATIO || n === 1) {
                            return error(
                                `the ratio must be from 0 to ${MAX_SLIDE_SPEED_ALTER_RATIO}, but not 1, which changes nothing`
                            )
                        }
                        after.ratio = n
                    } else {
                        if (n <= 0 || n > MAX_SLIDE_SPEED_ALTER_DURATION) {
                            return error(
                                `the duration must be over 0 and up to ${MAX_SLIDE_SPEED_ALTER_DURATION} seconds`
                            )
                        }
                        after.duration = n
                    }
                } else {
                    after.heroEffect = value.toLowerCase() === 'none' ? undefined : value
                }
            }

            if (after.enabled && after.ratio === undefined) {
                return error('give it a ratio=<ratio> to turn it on')
            }

            if (!monsterType.setSlideSpeedAlteration(after)) {
                return error('wrong slide speed alteration values')
            }

            Text.mkP(
                escaper.getPlayer(),
                'slide speed alteration of this monster type: ' + describe(monsterType.getSlideSpeedAlteration())
            )
            return true
        },
    })

    //-removeMonsterHitboxSize(remmh) <monsterLabel> <width> <height>
    registerCommand({
        name: 'removeMonsterHitbox',
        alias: ['remmh'],
        group,
        argDescription: '<monsterLabel>',
        description:
            'Removes hitbox of a monster (the corresponding monster units will no longer kills through a rectangle zone)',
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam !== 1) {
                return USAGE
            }
            //checkParam1
            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            if (!monsterType) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }

            if (monsterType.getHitboxSize()) {
                monsterType.removeHitboxSize()
                Text.mkP(escaper.getPlayer(), 'hitbox removed for this monster type')
            } else {
                Text.erP(escaper.getPlayer(), 'the hitbox already does not exists for this monster type')
            }
            return true
        },
    })

    //-createMonsterImmobile(crmi) <monsterLabel> [<facingAngle>]   --> if facing angle not specified, random angles will be chosen
    registerCommand({
        name: 'createMonsterImmobile',
        alias: ['crmi'],
        group,
        argDescription: '<monsterLabel> [<facingAngle>]',
        description:
            'creates a monster at the current location, facing the specified angle (or random if not specified). Hold shift and move the mouse to turn the ghost',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam < 1 || nbParam > 2) {
                return USAGE
            }
            //checkParam1
            if (!getUdgMonsterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }

            let facingAngle = 0

            //checkParam2
            if (nbParam === 2) {
                if (S2R(param2) === 0 && param2 !== '0') {
                    Text.erP(escaper.getPlayer(), 'wrong angle value ; should be a real (-1 for random angle)')
                    return true
                }
                facingAngle = S2R(param2)
            } else {
                facingAngle = -1
            }

            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            if (monsterType?.isDestructable() && isImmolationSystemEnabled()) {
                Text.erP(
                    escaper.getPlayer(),
                    `"${monsterType.label}" is a destructable, which can't kill by immolation`
                )
                return true
            }
            monsterType && escaper.makeCreateNoMoveMonsters(monsterType, facingAngle)

            Text.mkP(escaper.getPlayer(), 'monster making on')
            return true
        },
    })

    //-createMonster(crm) <monsterLabel>   --> simple patrols (2 locations)
    registerCommand({
        name: 'createMonster',
        alias: ['crm'],
        group,
        argDescription: '<monsterLabel>',
        description: 'Creates a monster at the current location, patrolling between 2 locations',
        cb: ({ nbParam, param1 }, escaper) => {
            if (!(nbParam === 1)) {
                return USAGE
            }
            //checkParam1
            if (!getUdgMonsterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }

            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            if (refuseDestructableMonsterType(escaper.getPlayer(), monsterType)) {
                return true
            }
            monsterType && escaper.makeCreateSimplePatrolMonsters('normal', monsterType)

            Text.mkP(escaper.getPlayer(), 'monster making on')
            return true
        },
    })

    //-createMonsterString(crms) <monsterLabel>   --> simple patrols where the second loc of a monster is the first loc of the next one
    registerCommand({
        name: 'createMonsterString',
        alias: ['crms'],
        group,
        argDescription: '<monsterLabel>',
        description:
            'creates a monster at the current location, patrolling between 2 locations, where the second loc of a monster is the first loc of the next one',
        cb: ({ nbParam, param1 }, escaper) => {
            if (!(nbParam === 1)) {
                return USAGE
            }
            //checkParam1
            if (!getUdgMonsterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }

            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            if (refuseDestructableMonsterType(escaper.getPlayer(), monsterType)) {
                return true
            }
            monsterType && escaper.makeCreateSimplePatrolMonsters('string', monsterType)

            Text.mkP(escaper.getPlayer(), 'monster making on')
            return true
        },
    })

    //-createMonsterAuto(crma) <monsterLabel> [angle]  --> simple patrols created with only one click (click on a slide terrain)
    registerCommand({
        name: 'createMonsterAuto',
        alias: ['crma'],
        group,
        argDescription: '<monsterLabel> [angle]',
        description:
            'creates a monster at the current location, patrolling between 2 locations, created with only one click (click on a slide or walk terrain)',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (!(nbParam === 1) && !(nbParam === 2)) {
                return USAGE
            }

            //checkParam1
            if (!getUdgMonsterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }

            const angle = nbParam === 2 ? convertTextToAngle(param2) : undefined

            if (nbParam === 2 && angle === undefined) {
                return USAGE
            }

            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            if (refuseDestructableMonsterType(escaper.getPlayer(), monsterType)) {
                return true
            }
            monsterType && escaper.makeCreateSimplePatrolMonsters('auto', monsterType, angle)

            Text.mkP(escaper.getPlayer(), 'monster making on')
            return true
        },
    })

    //-setAutoDistOnTerrain(setadot) [<newDist>]   --> for patrol monsters created in one click, distance between locations and slide terrain
    registerCommand({
        name: 'setAutoDistOnTerrain',
        alias: ['setadot'],
        group,
        argDescription: '[<newDist>]',
        description:
            'For patrol monsters created in one click, distance between locations and slide terrain. Without a distance, tells it',
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam === 0) {
                Text.mkP(escaper.getPlayer(), 'distance on terrain: ' + R2S(MakeMonsterSimplePatrol.getDistOnTerrain()))
                return true
            }
            if (!(nbParam === 1 && (S2R(param1) !== 0 || param1 === '0' || param1 === 'default' || param1 === 'd'))) {
                return USAGE
            }
            if (param1 === 'default' || param1 === 'd') {
                MakeMonsterSimplePatrol.changeDistOnTerrainDefault()
            } else {
                if (!MakeMonsterSimplePatrol.changeDistOnTerrain(S2R(param1))) {
                    Text.erP(escaper.getPlayer(), 'distance specified out of bounds')
                    return true
                }
            }
            Text.mkP(escaper.getPlayer(), 'distance on terrain changed')
            return true
        },
    })

    //-createMonsterMultiPatrols(crmmp) <monsterLabel>   --> patrols until 20 locations
    registerCommand({
        name: 'createMonsterMultiPatrols',
        alias: ['crmmp'],
        group,
        argDescription: '<monsterLabel>',
        description: 'Creates a monster at the current location, patrolling between 2 locations, until 20 locations',
        cb: ({ nbParam, param1 }, escaper) => {
            if (!(nbParam === 1)) {
                return USAGE
            }
            //checkParam1
            if (!getUdgMonsterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }

            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            if (refuseDestructableMonsterType(escaper.getPlayer(), monsterType)) {
                return true
            }
            monsterType && escaper.makeCreateMultiplePatrolsMonsters('normal', monsterType)

            Text.mkP(escaper.getPlayer(), 'monster making on')
            return true
        },
    })

    //-createMonsterMultiPatrolsString(crmmps) <monsterLabel>   --> patrols until 20 locations, with come back at last location
    registerCommand({
        name: 'createMonsterMultiPatrolsString',
        alias: ['crmmps'],
        group,
        argDescription: '<monsterLabel>',
        description:
            'creates a monster at the current location, patrolling between 2 locations, until 20 locations, with come back at last location',
        cb: ({ nbParam, param1 }, escaper) => {
            if (!(nbParam === 1)) {
                return USAGE
            }
            //checkParam1
            if (!getUdgMonsterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }

            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            if (refuseDestructableMonsterType(escaper.getPlayer(), monsterType)) {
                return true
            }
            monsterType && escaper.makeCreateMultiplePatrolsMonsters('string', monsterType)
            Text.mkP(escaper.getPlayer(), 'monster making on')
            return true
        },
    })

    //-createMonsterTeleport(crmt) <monsterLabel> <period> [<angle>]   --> teleport monster until 20 locations
    registerCommand({
        name: 'createMonsterTeleport',
        alias: ['crmt'],
        group,
        argDescription: '<monsterLabel> <period> [<angle>]',
        description:
            'Creates a monster teleporting from location to location, until 20 locations, facing the angle given (or a random one if not given). Hold shift and move the mouse to turn the ghost',
        cb: ({ nbParam, param1, param2, param3 }, escaper) => {
            if (nbParam !== 2 && nbParam !== 3) {
                return USAGE
            }
            //checkParam1
            if (!getUdgMonsterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }
            //checkParam2
            const x = S2R(param2)
            if (x < MONSTER_TELEPORT_PERIOD_MIN || x > MONSTER_TELEPORT_PERIOD_MAX) {
                Text.erP(
                    escaper.getPlayer(),
                    'the period must be between ' +
                        R2S(MONSTER_TELEPORT_PERIOD_MIN) +
                        ' and ' +
                        R2S(MONSTER_TELEPORT_PERIOD_MAX)
                )
                return true
            }
            //checkParam3
            if (nbParam === 3 && S2R(param3) === 0 && param3 !== '0') {
                Text.erP(escaper.getPlayer(), 'wrong angle value ; should be a real (-1 for random angle)')
                return true
            }

            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            if (refuseDestructableMonsterType(escaper.getPlayer(), monsterType)) {
                return true
            }
            monsterType &&
                escaper.makeCreateTeleportMonsters('normal', monsterType, x, nbParam === 3 ? S2R(param3) : -1)

            Text.mkP(escaper.getPlayer(), 'monster making on')
            return true
        },
    })

    //-createMonsterTeleportStrings(crmts) <monsterLabel> <period> [<angle>]   --> teleport monster until 20 locations
    registerCommand({
        name: 'createMonsterTeleportStrings',
        alias: ['crmts'],
        group,
        argDescription: '<monsterLabel> <period> [<angle>]',
        description:
            'Creates a monster teleporting from location to location, until 20 locations, facing the angle given (or a random one if not given). Hold shift and move the mouse to turn the ghost',
        cb: ({ nbParam, param1, param2, param3 }, escaper) => {
            if (nbParam !== 2 && nbParam !== 3) {
                return USAGE
            }
            //checkParam1
            if (!getUdgMonsterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }
            //checkParam2
            const x = S2R(param2)
            if (x < MONSTER_TELEPORT_PERIOD_MIN || x > MONSTER_TELEPORT_PERIOD_MAX) {
                Text.erP(
                    escaper.getPlayer(),
                    'the period must be between ' +
                        R2S(MONSTER_TELEPORT_PERIOD_MIN) +
                        ' and ' +
                        R2S(MONSTER_TELEPORT_PERIOD_MAX)
                )
                return true
            }
            //checkParam3
            if (nbParam === 3 && S2R(param3) === 0 && param3 !== '0') {
                Text.erP(escaper.getPlayer(), 'wrong angle value ; should be a real (-1 for random angle)')
                return true
            }

            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            if (refuseDestructableMonsterType(escaper.getPlayer(), monsterType)) {
                return true
            }
            monsterType &&
                escaper.makeCreateTeleportMonsters('string', monsterType, x, nbParam === 3 ? S2R(param3) : -1)

            Text.mkP(escaper.getPlayer(), 'monster making on')
            return true
        },
    })

    //-next(n)   --> finalize the current multi patrols or teleport monster and start the next one
    registerCommand({
        name: 'next',
        alias: ['n'],
        group,
        argDescription: '',
        description: 'Finalize the current multi patrols or teleport monster and start the next one',
        cb: ({ noParam }, escaper) => {
            if (!noParam) {
                return USAGE
            }
            if (escaper.makeMmpOrMtNext()) {
                Text.mkP(escaper.getPlayer(), 'next')
            } else {
                Text.erP(escaper.getPlayer(), "you're not making multipatrol or teleport monsters")
            }
            return true
        },
    })

    //-monsterTeleportWait(mtw)   --> ajoute une période d'attente le MonsterTeleport en train d'être créé
    registerCommand({
        name: 'monsterTeleportWait',
        alias: ['mtw'],
        group,
        argDescription: '',
        description: 'A wait period for the monster teleport being created',
        cb: ({ noParam }, escaper) => {
            if (!noParam) {
                return USAGE
            }
            if (escaper.makeMonsterTeleportWait()) {
                Text.mkP(escaper.getPlayer(), 'wait period added')
            } else {
                Text.erP(escaper.getPlayer(), 'impossible to add a wait period')
            }
            return true
        },
    })

    //-monsterTeleportHide(mth)   --> ajoute une période où le MonsterTeleport est caché et ne tue pas
    registerCommand({
        name: 'monsterTeleportHide',
        alias: ['mth'],
        group,
        argDescription: '',
        description: 'A hide period for the monster teleport being created',
        cb: ({ noParam }, escaper) => {
            if (!noParam) {
                return USAGE
            }
            if (escaper.makeMonsterTeleportHide()) {
                Text.mkP(escaper.getPlayer(), 'hide period added')
            } else {
                Text.erP(escaper.getPlayer(), 'impossible to add a hide period')
            }
            return true
        },
    })

    //-setUnitTeleportPeriod(setutp) <period>
    registerCommand({
        name: 'setUnitTeleportPeriod',
        alias: ['setutp'],
        group,
        argDescription: '<period>',
        description:
            'Set the period of the teleporting monsters picked - left click for one, left drag or two right clicks for a rectangle - until -stop',
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam !== 1) {
                return USAGE
            }
            //checkParam1
            const x = S2R(param1)
            if (x < MONSTER_TELEPORT_PERIOD_MIN || x > MONSTER_TELEPORT_PERIOD_MAX) {
                Text.erP(
                    escaper.getPlayer(),
                    'the period must be between ' +
                        R2S(MONSTER_TELEPORT_PERIOD_MIN) +
                        ' and ' +
                        R2S(MONSTER_TELEPORT_PERIOD_MAX)
                )
                return true
            }
            //apply command
            escaper.makeSetUnitTeleportPeriod(x)
            Text.mkP(escaper.getPlayer(), 'setting unit teleport period on')
            return true
        },
    })

    //-setUnitTeleportPeriodBetweenPoints(setutpbp) <period>   --> deprecated: -setUnitTeleportPeriod
    registerCommand({
        name: 'setUnitTeleportPeriodBetweenPoints',
        alias: ['setutpbp'],
        group,
        argDescription: '<period>',
        description: 'Deprecated: use -setUnitTeleportPeriod (setutp)',
        cb: (_, escaper) => deprecatedForMonsterPicking(escaper, 'setUnitTeleportPeriod (setutp)'),
    })

    //-getUnitTeleportPeriod(getutp)
    registerCommand({
        name: 'getUnitTeleportPeriod',
        alias: ['getutp'],
        group,
        argDescription: '',
        description: 'Displays the period of any teleporting unit you click',
        cb: ({ noParam }, escaper) => {
            if (!noParam) {
                return USAGE
            }
            //apply command
            escaper.makeGetUnitTeleportPeriod()
            Text.mkP(escaper.getPlayer(), 'getting unit teleport period on')
            return true
        },
    })

    //-setUnitMonsterType(setumt) <monsterLabel>
    registerCommand({
        name: 'setUnitMonsterType',
        alias: ['setumt'],
        group,
        argDescription: '<monsterLabel>',
        description:
            'Give a monster type to the monsters picked - left click for one, left drag or two right clicks for a rectangle - until -stop',
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam !== 1) {
                return USAGE
            }
            //checkParam1
            if (!getUdgMonsterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }
            //apply command
            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            monsterType && escaper.makeSetUnitMonsterType(monsterType)
            Text.mkP(escaper.getPlayer(), 'setting unit monster type on')
            return true
        },
    })

    //-setUnitMonsterTypeBetweenPoints(setumtbp) <monsterLabel>   --> deprecated: -setUnitMonsterType
    registerCommand({
        name: 'setUnitMonsterTypeBetweenPoints',
        alias: ['setumtbp'],
        group,
        argDescription: '<monsterLabel>',
        description: 'Deprecated: use -setUnitMonsterType (setumt)',
        cb: (_, escaper) => deprecatedForMonsterPicking(escaper, 'setUnitMonsterType (setumt)'),
    })

    //-displayMonsters(dm) [<monsterLabel>]   --> displays the characteristics of the kinds of monsters added by the maker(s)
    registerCommand({
        name: 'displayMonsters',
        alias: ['dm'],
        group,
        argDescription: '[<monsterLabel>]',
        description: 'Displays the characteristics of the kinds of monsters added by the maker(s)',
        cb: ({ cmd }, escaper) => {
            getUdgMonsterTypes().displayPaginatedForPlayer(escaper.getPlayer(), cmd)
            return true
        },
    })

    //-deleteMonstersBetweenPoints(delmbp) [<deleteMode>]   --> deprecated: -deleteMonster
    registerCommand({
        name: 'deleteMonstersBetweenPoints',
        alias: ['delmbp'],
        group,
        argDescription: '[<deleteMode>]',
        description: 'Deprecated: use -deleteMonster (delm)',
        cb: (_, escaper) => deprecatedForMonsterPicking(escaper, 'deleteMonster (delm)'),
    })

    //-deleteMonster(delm) [<deleteMode>]   --> delete the monsters picked by the player
    registerCommand({
        name: 'deleteMonster',
        alias: ['delm'],
        group,
        argDescription: '[<deleteMode>]',
        description:
            'Delete the monsters picked - left click for one, left drag or two right clicks for a rectangle - until -stop. ' +
            'deleteMode: all(a) by default, noMove(nm), move(m), simplePatrol(sp), multiplePatrols(mp): only the monsters of that kind are picked',
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam > 1) {
                return USAGE
            }

            const modes: { [alias: string]: string } = {
                all: 'all',
                a: 'all',
                noMove: 'noMove',
                nm: 'noMove',
                move: 'move',
                m: 'move',
                simplePatrol: 'simplePatrol',
                sp: 'simplePatrol',
                multiplePatrols: 'multiplePatrols',
                mp: 'multiplePatrols',
            }
            const mode = nbParam === 1 ? modes[param1] : 'all'
            if (!mode) {
                return USAGE
            }

            escaper.makeDeleteMonsters(mode)
            Text.mkP(escaper.getPlayer(), mode === 'all' ? 'monster deleting on' : 'monster deleting on (' + mode + ')')
            return true
        },
    })

    //-setMonsterWanderable(setmw) <monsterLabel> [<boolean>]
    registerCommand({
        name: 'setMonsterWanderable',
        alias: ['setmw'],
        group,
        argDescription: '<monsterLabel> [<boolean>]',
        description: 'Without a boolean, tells whether it is',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgMonsterTypes().getByLabel(param1),
                    'unknown monster type',
                    mt => 'this monster type is ' + (mt.isWanderable() ? 'wanderable' : 'not wanderable')
                )
            }
            if (!(nbParam === 2)) {
                return USAGE
            }
            //checkParam1
            if (!getUdgMonsterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }
            //checkParam2
            if (!IsBoolString(param2)) {
                Text.erP(escaper.getPlayer(), "wrong \"is wanderable\" value ; should be 'true', 'false', '0' or '1'")
                return true
            }
            if (getUdgMonsterTypes().getByLabel(param1)?.setIsWanderable(S2B(param2))) {
                if (S2B(param2)) {
                    Text.mkP(escaper.getPlayer(), 'this monster type is now wanderable')
                } else {
                    Text.mkP(escaper.getPlayer(), 'this monster type is now unable to wander')
                }
            } else {
                if (S2B(param2)) {
                    Text.erP(escaper.getPlayer(), 'this monster type is already wanderable')
                } else {
                    Text.erP(escaper.getPlayer(), 'this monster type is already unable to wander')
                }
            }
            return true
        },
    })

    //-newCaster(newc) <label> <casterMonsterType> <projectileMonsterType> [<range> [<projectileSpeed> [<loadTime>]]]
    registerCommand({
        name: 'newCaster',
        alias: ['newc'],
        group,
        argDescription:
            '<label> <casterMonsterType> <projectileMonsterType> [<range> [<projectileSpeed> [<loadTime>]]]',
        description: 'Create a new caster monster',
        cb: ({ cmd, nbParam, param1, param2, param3, param4 }, escaper) => {
            if (nbParam < 3 || nbParam > 6) {
                return USAGE
            }
            //checkParam1
            if (getUdgCasterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'Label "' + param1 + '" already used')
                return true
            }
            //checkParam2
            if (!getUdgMonsterTypes().isLabelAlreadyUsed(param2)) {
                Text.erP(escaper.getPlayer(), 'Unknown monster type "' + param2 + '"')
                return true
            }
            //checkParam3
            if (!getUdgMonsterTypes().isLabelAlreadyUsed(param3)) {
                Text.erP(escaper.getPlayer(), 'Unknown monster type "' + param3 + '"')
                return true
            }

            let x = 0
            let y = 0
            let speed = 0

            //checkParam4 range
            if (nbParam >= 4) {
                if (S2R(param4) <= 0) {
                    Text.erP(escaper.getPlayer(), 'The range must be a real higher than 0')
                    return true
                }
                x = S2R(param4)
                //checkParam5 projectile speed
                if (nbParam >= 5) {
                    if (S2R(CmdParam(cmd, 5)) < MIN_CASTER_PROJECTILE_SPEED) {
                        Text.erP(
                            escaper.getPlayer(),
                            'The projectile speed must be a real higher or equals to ' +
                                R2S(MIN_CASTER_PROJECTILE_SPEED)
                        )
                        return true
                    }
                    speed = S2R(CmdParam(cmd, 5))
                    //checkParam6 load time
                    if (nbParam === 6) {
                        if (S2R(CmdParam(cmd, 6)) < MIN_CASTER_LOAD_TIME) {
                            Text.erP(
                                escaper.getPlayer(),
                                'The load time must be a real higher or equals to ' + R2S(MIN_CASTER_LOAD_TIME)
                            )
                            return true
                        }
                        y = S2R(CmdParam(cmd, 6))
                    } else {
                        y = DEFAULT_CASTER_LOAD_TIME
                    }
                } else {
                    y = DEFAULT_CASTER_LOAD_TIME
                    speed = DEFAULT_CASTER_PROJECTILE_SPEED
                }
            } else {
                y = DEFAULT_CASTER_LOAD_TIME
                speed = DEFAULT_CASTER_PROJECTILE_SPEED
                x = DEFAULT_CASTER_RANGE
            }

            //apply command
            const casterMonsterType = getUdgMonsterTypes().getByLabel(param2)
            const projectileMonsterType = getUdgMonsterTypes().getByLabel(param3)
            if (
                refuseDestructableMonsterType(escaper.getPlayer(), casterMonsterType) ||
                refuseDestructableMonsterType(escaper.getPlayer(), projectileMonsterType)
            ) {
                return true
            }

            casterMonsterType &&
                projectileMonsterType &&
                getUdgCasterTypes().new(
                    param1,
                    casterMonsterType,
                    projectileMonsterType,
                    x,
                    speed,
                    y,
                    DEFAULT_CASTER_ANIMATION
                )
            Text.mkP(escaper.getPlayer(), 'new caster type "' + param1 + '" created')
            return true
        },
    })

    //-setCasterLabel(setcl) <oldCasterLabel> <newCasterLabel>
    registerCommand({
        name: 'setCasterLabel',
        alias: ['setcl'],
        group,
        argDescription: '<oldCasterLabel> <newCasterLabel>',
        description: 'Change the label of a caster monster',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (!(nbParam === 2)) {
                return USAGE
            }
            let b = !!getUdgCasterTypes().getByLabel(param1)
            if (b) {
                b = !getUdgCasterTypes().isLabelAlreadyUsed(param2)
            }
            if (b) {
                getUdgCasterTypes().getByLabel(param1)?.setLabel(param2)
                Text.mkP(escaper.getPlayer(), 'label changed to "' + param2 + '"')
            } else {
                Text.erP(escaper.getPlayer(), 'impossible to change label')
            }
            return true
        },
    })

    //-setCasterAlias(setca) <casterLabel> [<alias>]
    registerCommand({
        name: 'setCasterAlias',
        alias: ['setca'],
        group,
        argDescription: '<casterLabel> [<alias>]',
        description: 'Change the alias of a caster monster. Without an alias, tells it',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(escaper, getUdgCasterTypes().getByLabel(param1), 'unknown caster type', ct =>
                    ct.theAlias !== undefined && ct.theAlias !== '' ? 'alias: "' + ct.theAlias + '"' : 'no alias'
                )
            }
            if (!(nbParam === 2)) {
                return USAGE
            }
            let b = !!getUdgCasterTypes().getByLabel(param1)
            if (b) {
                b = !getUdgCasterTypes().isLabelAlreadyUsed(param2)
            }
            if (b) {
                getUdgCasterTypes().getByLabel(param1)?.setAlias(param2)
                Text.mkP(escaper.getPlayer(), 'alias changed to "' + param2 + '"')
            } else {
                Text.erP(escaper.getPlayer(), 'impossible to change alias')
            }
            return true
        },
    })

    //-setCasterCaster(setcc) <casterLabel> [<casterMonsterType>]
    registerCommand({
        name: 'setCasterCaster',
        alias: ['setcc'],
        group,
        argDescription: '<casterLabel> [<casterMonsterType>]',
        description: 'Change the caster monster type of a caster monster. Without a monster type, tells it',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgCasterTypes().getByLabel(param1),
                    'unknown caster type',
                    ct => 'caster monster type: ' + ct.getCasterMonsterType().label
                )
            }
            if (nbParam !== 2) {
                return USAGE
            }
            //checkParam 1
            if (!getUdgCasterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown caster type "' + param1 + '"')
                return true
            }
            //checkParam 2
            if (!getUdgMonsterTypes().isLabelAlreadyUsed(param2)) {
                Text.erP(escaper.getPlayer(), 'unknown monster type "' + param2 + '"')
                return true
            }
            //apply command
            const monsterType = getUdgMonsterTypes().getByLabel(param2)
            if (refuseDestructableMonsterType(escaper.getPlayer(), monsterType)) {
                return true
            }
            monsterType && getUdgCasterTypes().getByLabel(param1)?.setCasterMonsterType(monsterType)
            Text.mkP(escaper.getPlayer(), 'caster monster type changed')
            return true
        },
    })

    //-setCasterProjectile(setcp) <casterLabel> [<projectileMonsterType>]
    registerCommand({
        name: 'setCasterProjectile',
        alias: ['setcp'],
        group,
        argDescription: '<casterLabel> [<projectileMonsterType>]',
        description: 'Change the projectile monster type of a caster monster. Without a monster type, tells it',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgCasterTypes().getByLabel(param1),
                    'unknown caster type',
                    ct => 'projectile monster type: ' + ct.getProjectileMonsterType().label
                )
            }
            if (nbParam !== 2) {
                return USAGE
            }
            //checkParam 1
            if (!getUdgCasterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown caster type "' + param1 + '"')
                return true
            }
            //checkParam 2
            if (!getUdgMonsterTypes().isLabelAlreadyUsed(param2)) {
                Text.erP(escaper.getPlayer(), 'unknown monster type "' + param2 + '"')
                return true
            }
            //apply command
            const monsterType = getUdgMonsterTypes().getByLabel(param2)
            if (refuseDestructableMonsterType(escaper.getPlayer(), monsterType)) {
                return true
            }
            monsterType && getUdgCasterTypes().getByLabel(param1)?.setProjectileMonsterType(monsterType)
            Text.mkP(escaper.getPlayer(), 'projectile monster type changed')
            return true
        },
    })

    //-setCasterRange(setcr) <casterLabel> [<range>]
    registerCommand({
        name: 'setCasterRange',
        alias: ['setcr'],
        group,
        argDescription: '<casterLabel> [<range>]',
        description: 'Change the range of a caster monster. Without a range, tells it',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgCasterTypes().getByLabel(param1),
                    'unknown caster type',
                    ct => 'caster range: ' + R2S(ct.getRange())
                )
            }
            if (nbParam !== 2) {
                return USAGE
            }
            //checkParam 1
            if (!getUdgCasterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown caster type "' + param1 + '"')
                return true
            }
            //checkParam 2
            if (S2R(param2) <= 0) {
                Text.erP(escaper.getPlayer(), 'the range must be a real higher than 0')
                return true
            }
            //apply command
            getUdgCasterTypes().getByLabel(param1)?.setRange(S2R(param2))
            Text.mkP(escaper.getPlayer(), 'range changed')
            return true
        },
    })

    //-setCasterSpeed(setcs) <casterLabel> [<projectileSpeed>]
    registerCommand({
        name: 'setCasterSpeed',
        alias: ['setcs'],
        group,
        argDescription: '<casterLabel> [<projectileSpeed>]',
        description: 'Change the speed of a caster monster. Without a speed, tells it',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgCasterTypes().getByLabel(param1),
                    'unknown caster type',
                    ct => 'caster projectile speed: ' + R2S(ct.getProjectileSpeed())
                )
            }
            if (nbParam !== 2) {
                return USAGE
            }
            //checkParam 1
            if (!getUdgCasterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown caster type "' + param1 + '"')
                return true
            }
            //checkParam 2
            if (S2R(param2) < MIN_CASTER_PROJECTILE_SPEED) {
                Text.erP(
                    escaper.getPlayer(),
                    'the projectile speed must be a real higher or equals to ' + R2S(MIN_CASTER_PROJECTILE_SPEED)
                )
                return true
            }
            //apply command
            getUdgCasterTypes().getByLabel(param1)?.setProjectileSpeed(S2R(param2))
            Text.mkP(escaper.getPlayer(), 'projectile speed changed')
            return true
        },
    })

    //-setCasterLoadtime(setclt) <casterLabel> [<loadTime>]
    registerCommand({
        name: 'setCasterLoadTime',
        alias: ['setclt'],
        group,
        argDescription: '<casterLabel> [<loadTime>]',
        description: 'Change the load time of a caster monster. Without a load time, tells it',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgCasterTypes().getByLabel(param1),
                    'unknown caster type',
                    ct => 'caster load time: ' + R2S(ct.getLoadTime())
                )
            }
            if (nbParam !== 2) {
                return USAGE
            }
            //checkParam 1
            if (!getUdgCasterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown caster type "' + param1 + '"')
                return true
            }
            //checkParam 2
            if (S2R(param2) < MIN_CASTER_LOAD_TIME) {
                Text.erP(
                    escaper.getPlayer(),
                    'the load time must be a real higher or equals to ' + R2S(MIN_CASTER_LOAD_TIME)
                )
                return true
            }
            //apply command
            getUdgCasterTypes().getByLabel(param1)?.setLoadTime(S2R(param2))
            Text.mkP(escaper.getPlayer(), 'load time changed')
            return true
        },
    })

    //-setCasterAnimation(setcan) <casterLabel> [<animation>]   --> "between quotes" if it has spaces
    registerCommand({
        name: 'setCasterAnimation',
        alias: ['setcan'],
        group,
        argDescription: '<casterLabel> [<animation>]',
        description:
            'Change the animation of a caster monster. "Between double quotes" if it has spaces: -setcan <casterLabel> "attack slam". Without an animation, tells it',
        cb: ({ cmd, nbParam, param1 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgCasterTypes().getByLabel(param1),
                    'unknown caster type',
                    ct => 'caster animation: ' + ct.getAnimation()
                )
            }
            const animation = nbParam >= 2 ? parseTextAfterParams(cmd, 1) : null
            if (!animation) {
                return USAGE
            }
            //checkParam 1
            if (!getUdgCasterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown caster type "' + param1 + '"')
                return true
            }
            //apply command
            getUdgCasterTypes().getByLabel(param1)?.setAnimation(animation)
            Text.mkP(escaper.getPlayer(), 'caster animation changed')
            return true
        },
    })

    //-setCasterBlind(setcb) <casterLabel> [<boolean>]
    registerCommand({
        name: 'setCasterBlind',
        alias: ['setcb'],
        group,
        argDescription: '<casterLabel> [<boolean>]',
        description:
            'A blind caster shoots every loadTime seconds straight along its angle, without looking for a hero. Without a boolean, tells whether it is',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgCasterTypes().getByLabel(param1),
                    'unknown caster type',
                    ct => 'this caster type is ' + (ct.isBlind() ? 'blind' : 'not blind')
                )
            }
            if (nbParam !== 2 || !IsBoolString(param2)) {
                return USAGE
            }
            //checkParam 1
            const casterType = getUdgCasterTypes().getByLabel(param1)
            if (!casterType) {
                Text.erP(escaper.getPlayer(), 'unknown caster type "' + param1 + '"')
                return true
            }
            //apply command
            const isBlind = S2B(param2)
            if (!casterType.setIsBlind(isBlind)) {
                Text.erP(escaper.getPlayer(), 'this caster type is already ' + (isBlind ? 'blind' : 'aiming'))
                return true
            }
            Text.mkP(escaper.getPlayer(), 'caster type now ' + (isBlind ? 'shoots blind' : 'aims at heroes'))
            return true
        },
    })

    //-setCasterFan(setcf) <casterLabel> [<nbShots> [<angleStep> [<firstAngle>]]]
    registerCommand({
        name: 'setCasterFan',
        alias: ['setcf'],
        group,
        argDescription: '<casterLabel> [<nbShots> [<angleStep> [<firstAngle>]]]',
        description:
            'One shot of this caster sends <nbShots> projectiles, <angleStep> degrees apart, opening around its angle. Without a number of shots, tells the fan',
        cb: ({ nbParam, param1, param2, param3, param4 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgCasterTypes().getByLabel(param1),
                    'unknown caster type',
                    ct =>
                        'caster fan: ' +
                        I2S(ct.getNbShots()) +
                        ' shots, ' +
                        R2S(ct.getShotAngleStep()) +
                        ' degrees apart, first at ' +
                        R2S(ct.getFirstShotAngle())
                )
            }
            if (nbParam < 2 || nbParam > 4) {
                return USAGE
            }
            //checkParam 1
            const casterType = getUdgCasterTypes().getByLabel(param1)
            if (!casterType) {
                Text.erP(escaper.getPlayer(), 'unknown caster type "' + param1 + '"')
                return true
            }
            //checkParam 2
            if (!IsPositiveInteger(param2) || S2I(param2) < 1 || S2I(param2) > MAX_CASTER_SHOTS) {
                Text.erP(escaper.getPlayer(), `the number of shots must be between 1 and ${I2S(MAX_CASTER_SHOTS)}`)
                return true
            }
            //apply command
            const nbShots = S2I(param2)
            const angleStep = nbParam >= 3 ? S2R(param3) : 0
            const firstAngle = nbParam === 4 ? S2R(param4) : undefined

            if (!casterType.setFan(nbShots, angleStep, firstAngle)) {
                Text.erP(escaper.getPlayer(), 'wrong fan values')
                return true
            }
            Text.mkP(escaper.getPlayer(), 'caster fan changed')
            return true
        },
    })

    //-createCaster(crc) <casterLabel> [<facingAngle>]
    registerCommand({
        name: 'createCaster',
        alias: ['crc'],
        group,
        argDescription: '<casterLabel> [<facingAngle>]',
        description: 'Create a caster monster',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam < 1 || nbParam > 2) {
                return USAGE
            }
            //checkParam 1
            if (!getUdgCasterTypes().isLabelAlreadyUsed(param1)) {
                Text.erP(escaper.getPlayer(), 'unknown caster type "' + param1 + '"')
                return true
            }

            let x = 0

            //checkParam2
            if (nbParam === 2) {
                if (S2R(param2) === 0 && param2 !== '0') {
                    Text.erP(escaper.getPlayer(), 'wrong angle value ; should be a real (-1 for random angle)')
                    return true
                }
                x = S2R(param2)
            } else {
                x = -1
            }
            //apply command
            const casterType = getUdgCasterTypes().getByLabel(param1)
            casterType && escaper.makeCreateCaster(casterType, x)
            Text.mkP(escaper.getPlayer(), 'casters making on')
            return true
        },
    })

    //-deleteCastersBetweenPoints(delcbp)   --> deprecated: -deleteCaster
    registerCommand({
        name: 'deleteCastersBetweenPoints',
        alias: ['delcbp'],
        group,
        argDescription: '',
        description: 'Deprecated: use -deleteCaster (delc)',
        cb: (_, escaper) => deprecatedForMonsterPicking(escaper, 'deleteCaster (delc)'),
    })

    //-deleteCaster(delc)   --> delete the casters clicked by the player
    registerCommand({
        name: 'deleteCaster',
        alias: ['delc'],
        group,
        argDescription: '',
        description:
            'Delete the casters picked - left click for one, left drag or two right clicks for a rectangle - until -stop',
        cb: ({ noParam }, escaper) => {
            if (noParam) {
                escaper.makeDeleteCasters()
                Text.mkP(escaper.getPlayer(), 'casters deleting on')
            }
            return true
        },
    })

    //-displayCasters(dc) [<casterLabel>]
    registerCommand({
        name: 'displayCasters',
        alias: ['dc'],
        group,
        argDescription: '[<casterLabel>]',
        description: 'Display the casters of the map',
        cb: ({ cmd }, escaper) => {
            getUdgCasterTypes().displayPaginatedForPlayer(escaper.getPlayer(), cmd)
            return true
        },
    })

    //-createClearMob(crcm) <disableDuration>
    registerCommand({
        name: 'createClearMob',
        alias: ['crcm'],
        group,
        argDescription: '<disableDuration>',
        description:
            'Create a clear mob: click its trigger mob, then pick its block mobs - left click for one, left drag or two right clicks for a rectangle - until -stop',
        cb: ({ nbParam, param1 }, escaper) => {
            if (!(nbParam === 1)) {
                return USAGE
            }
            const x = S2R(param1)
            if (x !== 0 && (x > CLEAR_MOB_MAX_DURATION || x < FRONT_MONTANT_DURATION)) {
                Text.erP(
                    escaper.getPlayer(),
                    'the disable duration must be a real between ' +
                        R2S(FRONT_MONTANT_DURATION) +
                        ' and ' +
                        R2S(CLEAR_MOB_MAX_DURATION)
                )
                return true
            }
            escaper.makeCreateClearMobs(x)
            Text.mkP(escaper.getPlayer(), 'clear mob making on: click the trigger mob')
            return true
        },
    })

    //-deleteClearMob(delcm)
    registerCommand({
        name: 'deleteClearMob',
        alias: ['delcm'],
        group,
        argDescription: '',
        description: 'Delete the clear mob',
        cb: ({ noParam }, escaper) => {
            if (!noParam) {
                return USAGE
            }
            escaper.makeDeleteClearMobs()
            Text.mkP(escaper.getPlayer(), 'clear mobs deleting on')
            return true
        },
    })

    //-setClearMobEffect(setcme) <effectPath>
    registerCommand({
        name: 'setClearMobEffect',
        alias: ['setcme'],
        group,
        argDescription: '<effectPath>',
        description: 'Set special effect to play when stepping on clear mob trigger',
        cb: ({ nbParam, param1 }, escaper) => {
            if (!(nbParam === 1)) {
                return USAGE
            }
            escaper.makeSetClearMobEffect(param1)
            Text.mkP(escaper.getPlayer(), 'Click on the trigger mob to set its effect')
            return true
        },
    })

    //-setBlockMobEffect(setbme) <effectPath>
    registerCommand({
        name: 'setBlockMobEffect',
        alias: ['setbme', 'setClearMobBlockMobEffect', 'setcmbme'],
        group,
        argDescription: '<effectPath>',
        description: 'Set special effect to play on block mobs when clear mob is triggered',
        cb: ({ nbParam, param1 }, escaper) => {
            if (!(nbParam === 1)) {
                return USAGE
            }
            escaper.makeSetBlockMobEffect(param1)
            Text.mkP(escaper.getPlayer(), 'Click on the trigger mob to set its block mob effect')
            return true
        },
    })

    //-setClearMobDisableDuration(setcmdd) <disableDuration>
    registerCommand({
        name: 'setClearMobDisableDuration',
        alias: ['setcmdd'],
        group,
        argDescription: '<disableDuration>',
        description: 'Set the disable duration of the clear mob',
        cb: ({ nbParam, param1 }, escaper) => {
            if (!(nbParam === 1)) {
                return USAGE
            }
            const x = S2R(param1)
            if (x !== 0 && (x > CLEAR_MOB_MAX_DURATION || x < FRONT_MONTANT_DURATION)) {
                Text.erP(
                    escaper.getPlayer(),
                    'the disable duration must be a real between ' +
                        R2S(FRONT_MONTANT_DURATION) +
                        ' and ' +
                        R2S(CLEAR_MOB_MAX_DURATION)
                )
                return true
            }
            escaper.makeSetClearMobDisableDuration(x)
            Text.mkP(escaper.getPlayer(), 'clear mob disable duration setting on')
            return true
        },
    })

    //-createCircleMob [<speed> [<direction> [<radius>]]]
    registerCommand({
        name: 'createCircleMob',
        alias: ['crcim'],
        group,
        argDescription: '[<speed> [<direction> [<facing [<radius>]]]]',
        description:
            'Create a circle mob: click its center mob, right click where its radius ends if not given, then pick the monsters forming the circle - left click for one, left drag or two right clicks for a rectangle - until -stop',
        cb: ({ param1, param2, param3, param4 }, escaper) => {
            if (param1 !== '' && param1 !== '0' && S2I(param1) === 0) {
                Text.erP(escaper.getPlayer(), 'Speed must be > 0')
                return true
            }

            param2 = param2.toLowerCase()

            if (param2 !== '' && param2 !== 'cw' && param2 !== 'ccw') {
                Text.erP(escaper.getPlayer(), 'Direction must be "cw" or "ccw"')
                return true
            }

            if (param3 !== '' && param3 !== 'cw' && param3 !== 'ccw' && param3 !== 'in' && param3 !== 'out') {
                Text.erP(escaper.getPlayer(), 'Facing must be "cw", "ccw", "in" or "out"')
                return true
            }

            if (param4 !== '' && S2I(param4) === 0) {
                Text.erP(escaper.getPlayer(), 'Radius must be > 0')
                return true
            }

            Text.mkP(escaper.getPlayer(), 'Circle creation on. First click on the center mob')

            escaper.makeCreateCircleMob(
                param1 === '' ? null : S2I(param1),
                param2 === '' ? null : param2,
                param3 === '' ? null : param3,
                param4 === '' ? null : S2I(param4)
            )

            return true
        },
    })

    //-deleteCircleMob
    registerCommand({
        name: 'deleteCircleMob',
        alias: ['delcim'],
        group,
        argDescription: '',
        description: '',
        cb: ({ noParam }, escaper) => {
            if (!noParam) {
                return USAGE
            }
            escaper.makeDeleteCircleMob()
            Text.mkP(escaper.getPlayer(), 'circles deleting on')
            return true
        },
    })

    //-setCircleMobSpeed(setcims) <speed>
    registerCommand({
        name: 'setCircleMobSpeed',
        alias: ['setcims'],
        group,
        argDescription: '<speed>',
        description: '',
        cb: ({ param1 }, escaper) => {
            if (param1 !== '0' && S2R(param1) == 0) {
                Text.erP(escaper.getPlayer(), 'Speed must be > 0')
                return true
            }

            escaper.makeSetCircleMobSpeed(S2R(param1))
            Text.mkP(escaper.getPlayer(), 'Click on the circle to apply')
            return true
        },
    })

    //-setCircleMobDirection(setcimd) <direction>
    registerCommand({
        name: 'setCircleMobDirection',
        alias: ['setcimd'],
        group,
        argDescription: 'cw | ccw',
        description: 'Clockwise of counter-clockwise',
        cb: ({ param1 }, escaper) => {
            param1 = param1.toLowerCase()
            if (param1 !== 'cw' && param1 !== 'ccw') {
                Text.erP(escaper.getPlayer(), 'Direction must be "cw" or "ccw"')
                return true
            }

            escaper.makeSetCircleMobDirection(param1)
            Text.mkP(escaper.getPlayer(), 'Click on the circle to apply')
            return true
        },
    })

    //-setCircleMobFacing(setcimf) <facing>
    registerCommand({
        name: 'setCircleMobFacing',
        alias: ['setcimf'],
        group,
        argDescription: 'cw | ccw | in | out',
        description: 'In or out of the circle',
        cb: ({ param1 }, escaper) => {
            param1 = param1.toLowerCase()
            if (param1 !== 'cw' && param1 !== 'ccw' && param1 !== 'in' && param1 !== 'out') {
                Text.erP(escaper.getPlayer(), 'Facing must be "cw", "ccw", "in" or "out"')
                return true
            }

            escaper.makeSetCircleMobFacing(param1)
            Text.mkP(escaper.getPlayer(), 'Click on the circle to apply')
            return true
        },
    })

    //-setCircleMobShown(setcimsn) <boolean>
    registerCommand({
        name: 'setCircleMobShown',
        alias: ['setcimsn'],
        group,
        argDescription: '<boolean>',
        description:
            'Hides the monsters of circles picked - left click for one, left drag or two right clicks for a rectangle - or shows them again, until -stop. A hidden one leaves a gap turning with its circle, unseen and harmless. A circle keeps one monster shown at least',
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam !== 1 || !IsBoolString(param1)) {
                return USAGE
            }

            const shown = S2B(param1)
            escaper.makeSetCircleMobShown(shown)
            Text.mkP(
                escaper.getPlayer(),
                shown
                    ? 'circle mob showing on: pick monsters of circles'
                    : 'circle mob hiding on: pick monsters of circles'
            )
            return true
        },
    })

    //-setCircleMobShape(setcimsh) <shape>
    registerCommand({
        name: 'setCircleMobShape',
        alias: ['setcimsh'],
        group,
        argDescription:
            'circle | square | triangle | pentagon | hexagon | octagon | eight | star | spiral | heart | infinity | rose | butterfly',
        description: 'Shape of the CircleMob formation',
        cb: ({ param1 }, escaper) => {
            param1 = param1.toLowerCase()
            const validShapes = [
                'circle',
                'square',
                'triangle',
                'pentagon',
                'hexagon',
                'octagon',
                'eight',
                'star',
                'spiral',
                'heart',
                'infinity',
                'rose',
                'butterfly',
            ]
            if (!validShapes.includes(param1)) {
                Text.erP(
                    escaper.getPlayer(),
                    'Shape must be one of: circle, square, triangle, pentagon, hexagon, octagon, eight, star, spiral, heart, infinity, rose, butterfly'
                )
                return true
            }

            escaper.makeSetCircleMobShape(param1 as any)
            Text.mkP(escaper.getPlayer(), 'Click on the circle to apply')
            return true
        },
    })

    //-setCircleMobInitialAngle(setcimia) <angle>
    registerCommand({
        name: 'setCircleMobInitialAngle',
        alias: ['setcimia'],
        group,
        argDescription: '<angle>',
        description: '',
        cb: ({ param1 }, escaper) => {
            const angle = convertTextToAngle(param1)

            if (!angle) {
                Text.erP(escaper.getPlayer(), 'Angle must be > 0 and <= 360')
                return true
            }

            escaper.makeSetCircleMobInitialAngle(angle)
            Text.mkP(escaper.getPlayer(), 'Click on the circle to apply')
            return true
        },
    })

    //-setCircleMobRadius(setcimr) <radius>
    registerCommand({
        name: 'setCircleMobRadius',
        alias: ['setcimr'],
        group,
        argDescription: '<radius>',
        description: '',
        cb: ({ param1 }, escaper) => {
            if (S2I(param1) <= 0) {
                Text.erP(escaper.getPlayer(), 'Radius must be > 0')
                return true
            }

            escaper.makeSetCircleMobRadius(S2I(param1))
            Text.mkP(escaper.getPlayer(), 'Click on the circle to apply')
            return true
        },
    })

    //-setMonsterJumpPad(setmjp) <jumpPadZ> [<jumpPadEffect>] | off
    registerCommand({
        name: 'setMonsterJumpPad',
        alias: ['setmjp'],
        group,
        argDescription: '<jumpPadZ> [<jumpPadEffect>] | off',
        description:
            'Makes the monsters picked - left click for one, left drag or two right clicks for a rectangle - jump pads throwing heroes to jumpPadZ (1 to 100), with jumpPadEffect shown if given, until -stop. "off": they are no longer jump pads, their effect removed',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1 && param1 === 'off') {
                escaper.makeSetMonsterJumpPad({ value: undefined }, { value: undefined })
                Text.mkP(escaper.getPlayer(), 'jump pad removing on: pick monsters')
                return true
            }

            if (nbParam < 1 || nbParam > 2) {
                return USAGE
            }

            const jumpPad = S2I(param1)
            if (!(jumpPad > 0 && jumpPad <= 100)) {
                Text.erP(escaper.getPlayer(), 'JumpPad must be > 0 and <= 100')
                return true
            }

            escaper.makeSetMonsterJumpPad({ value: jumpPad }, nbParam === 2 ? { value: param2 } : undefined)
            Text.mkP(escaper.getPlayer(), 'jump pad setting on: pick monsters')
            return true
        },
    })

    //-setMonsterJumpPadEffect(setmjpe) <jumpPadEffect> | none
    registerCommand({
        name: 'setMonsterJumpPadEffect',
        alias: ['setmjpe'],
        group,
        argDescription: '<jumpPadEffect> | none',
        description:
            'Gives the effect of their jump pad to the monsters picked - left click for one, left drag or two right clicks for a rectangle - until -stop. "none" removes it',
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam !== 1) {
                return USAGE
            }

            escaper.makeSetMonsterJumpPad(undefined, { value: param1 === 'none' ? undefined : param1 })
            Text.mkP(escaper.getPlayer(), 'jump pad effect setting on: pick monsters')
            return true
        },
    })

    //-setMonsterAttackGround(setmag) [<delay>]
    registerCommand({
        name: 'setMonsterAttackGround',
        alias: ['setmag'],
        group,
        argDescription: '[<delay>]',
        description: 'Set monster to attack ground with optional delay',
        cb: ({ param1 }, escaper) => {
            const delay = param1 !== '' ? S2R(param1) : 0

            if (param1 && (delay < 0 || delay > 60)) {
                Text.erP(escaper.getPlayer(), 'Delay must be between 0 and 60 seconds')
                return true
            }

            escaper.makeSetMonsterAttackGroundOrder(delay)

            Text.mkP(escaper.getPlayer(), 'Click on a monster to apply')
            return true
        },
    })
}
