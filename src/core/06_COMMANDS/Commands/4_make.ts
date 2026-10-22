import {
    getUdgLevels,
    getUdgMonsterTypes,
    getUdgTerrainTypes,
    globals,
    setHeroBaseCollisionSize,
    setHeroBaseHitbox,
} from '../../../../globals'
import { ServiceManager } from '../../../Services'
import {
    B2S,
    convertAngleToDirection,
    convertTextToAngle,
    IsBoolString,
    S2B,
    tileset2tilesetString,
} from '../../01_libraries/Basic_functions'
import { Constants } from '../../01_libraries/Constants'
import { IsPositiveInteger } from '../../01_libraries/Functions_on_numbers'
import { ColorString2Id, udg_colorCode } from '../../01_libraries/Init_colorCodes'
import { Text } from '../../01_libraries/Text'
import { IsHeroCollisionSizeValid } from '../../04_STRUCTURES/Escaper/Escaper'
import { Level } from '../../04_STRUCTURES/Level/Level'
import { MAX_HERO_STARTS } from '../../04_STRUCTURES/Level/LevelHeroStarts'
import { moveLevel } from '../../04_STRUCTURES/Level/MoveLevel'
import { MonsterMultiplePatrols } from '../../04_STRUCTURES/Monster/MonsterMultiplePatrols'
import { MonsterNoMove } from '../../04_STRUCTURES/Monster/MonsterNoMove'
import { MonsterSimplePatrol } from '../../04_STRUCTURES/Monster/MonsterSimplePatrol'
import { PORTAL_MOB_MAX_FREEZE_DURATION } from '../../04_STRUCTURES/Monster_properties/PortalMob'
import { TEXT_TAG_MAX_SIZE, TEXT_TAG_MIN_SIZE } from '../../04_STRUCTURES/TextTag/LevelTextTag'
import {
    HeroStartsChange,
    MakeHeroStartsAction,
    refreshAllHeroStartMarkers,
    snapshotHeroStarts,
} from '../../05_MAKE_STRUCTURES/MakeLastActions/MakeHeroStartsAction'
import { setSlideTurnDebugEnabled } from '../../Async_slide/SlideTurnDebug'
import { CmdParam, deprecatedForMonsterPicking, parseText, USAGE } from '../Helpers/Command_functions'
import { adaptMonstersImmolation, snapPatrolsToSlideOffsetMap, snapPointToSlide } from '../Helpers/commands-helpers'

export const initExecuteCommandMake = () => {
    const { registerCommand } = ServiceManager.getService('Cmd')
    const group = 'make'

    //-placeHeroesForStart(phfs) [add | del | delAll | delAllFromAllLevels]
    registerCommand({
        name: 'placeHeroesForStart',
        alias: ['phfs'],
        group,
        argDescription: '[add | del | delAll | delAllFromAllLevels]',
        description:
            'Start positions of the making level, up to ' +
            MAX_HERO_STARTS +
            ', shown by fake heroes until -stop. ' +
            'add (default): a right click places a hero, as -crmi: facing a random way, or with shift held the way the ghost is turned to. ' +
            'del: the positions picked as with -deleteMonster go. delAll: every position of the level goes, delAllFromAllLevels: of every level.',
        cb: ({ noParam, nbParam, param1 }, escaper) => {
            if (nbParam > 1) {
                return USAGE
            }

            const mode = noParam ? 'add' : param1.toLowerCase()
            const level = escaper.getMakingLevel()

            if (mode === 'add') {
                escaper.makeHeroStartsAdd()
                Text.mkP(
                    escaper.getPlayer(),
                    'start positions placing on (' + level.heroStarts.count() + '/' + MAX_HERO_STARTS + ')'
                )
                return true
            }

            if (mode === 'del') {
                escaper.makeHeroStartsDelete()
                Text.mkP(escaper.getPlayer(), 'start positions deleting on')
                return true
            }

            if (mode === 'delall') {
                const count = level.heroStarts.count()
                const before = snapshotHeroStarts(level)
                level.heroStarts.removeAll()
                refreshAllHeroStartMarkers()
                count > 0 &&
                    escaper.newAction(
                        new MakeHeroStartsAction([{ level, before, after: [] }], 'start positions deleting')
                    )
                Text.mkP(escaper.getPlayer(), count + ' start positions removed from level ' + level.getId())
                return true
            }

            if (mode === 'delallfromalllevels') {
                let count = 0
                const changes: HeroStartsChange[] = []
                getUdgLevels().forAll(level => {
                    if (level.heroStarts.count() > 0) {
                        count += level.heroStarts.count()
                        changes.push({ level, before: snapshotHeroStarts(level), after: [] })
                        level.heroStarts.removeAll()
                    }
                })
                refreshAllHeroStartMarkers()
                changes.length > 0 &&
                    escaper.newAction(new MakeHeroStartsAction(changes, 'start positions deleting of all levels'))
                Text.mkP(escaper.getPlayer(), count + ' start positions removed from all levels')
                return true
            }

            return USAGE
        },
    })

    //-createRegion(crr) <regionLabel>
    registerCommand({
        name: 'createRegion',
        alias: ['crr'],
        group,
        argDescription: '<regionLabel>',
        description: 'Create a region',
        cb: ({ param1 }, escaper) => {
            if (param1.length === 0) {
                Text.erP(escaper.getPlayer(), 'regionLabel required')
                return true
            }

            if (escaper.getMakingLevel().monsterSpawns.getByLabel(param1)) {
                Text.erP(escaper.getPlayer(), 'a region with label "' + param1 + '" already exists for this level')
                return true
            }

            escaper.makeCreateRegion(param1)
            Text.mkP(escaper.getPlayer(), 'region making on')
            return true
        },
    })

    //-moveRegionPoint(mrp)
    registerCommand({
        name: 'moveRegionPoint',
        alias: ['mrp'],
        group,
        argDescription: '',
        description: 'Move a region point',
        cb: ({ noParam }, escaper) => {
            if (!noParam) {
                return USAGE
            }
            escaper.makeMoveRegionPoint()
            Text.mkP(escaper.getPlayer(), 'region point moving on')
            return true
        },
    })

    //-displayRegions(drs) [<regionLabel>]
    registerCommand({
        name: 'displayRegions',
        alias: ['drs'],
        group,
        argDescription: '[<regionLabel>]',
        description: 'Displays the regions for this level',
        cb: ({ cmd }, escaper) => {
            escaper.getMakingLevel().regions.displayPaginatedForPlayer(escaper.getPlayer(), cmd)
            return true
        },
    })

    //-getRegionAtPoint(getr|getrap)
    registerCommand({
        name: 'getRegionAtPoint',
        alias: ['getr', 'getrap'],
        group,
        argDescription: '',
        description: '',
        cb: ({ noParam }, escaper) => {
            if (!noParam) {
                return USAGE
            }
            escaper.makeGetRegionAtPoint()
            Text.mkP(escaper.getPlayer(), 'Getting region at point enabled')
            return true
        },
    })

    //-deleteRegion(delr) <regionLabel>
    registerCommand({
        name: 'deleteRegion',
        alias: ['delr'],
        group,
        argDescription: '<regionLabel>',
        description: '',
        cb: ({ nbParam, param1 }, escaper) => {
            if (!(nbParam === 1)) {
                return USAGE
            }
            if (escaper.getMakingLevel().regions.clearRegion(param1)) {
                Text.mkP(escaper.getPlayer(), 'region deleted')
            } else {
                Text.erP(escaper.getPlayer(), 'unknown region for this level')
            }
            return true
        },
    })

    //-setRegionFlag(setrf) <regionLabel> <flag> [<boolean>]
    registerCommand({
        name: 'setRegionFlag',
        alias: ['setrf'],
        group,
        argDescription: '<regionLabel> <flag> [<boolean>]',
        description: 'Without a boolean, tells whether the region has the flag',
        cb: ({ nbParam, param1, param2, param3 }, escaper) => {
            if (!(nbParam === 2 || nbParam === 3)) {
                return USAGE
            }

            const targetRegion = getUdgLevels().getCurrentLevel(escaper).regions.getByLabel(param1)

            if (!targetRegion) {
                Text.erP(escaper.getPlayer(), 'unknown region')
                return true
            }

            if (nbParam === 2) {
                Text.mkP(
                    escaper.getPlayer(),
                    `Region: ${targetRegion.getLabel()}, flag: ${param2}, value: ${B2S(targetRegion.hasFlag(param2))}`
                )
                return true
            }

            if (!IsBoolString(param3)) {
                Text.erP(escaper.getPlayer(), "wrong \"flag boolean\" value ; should be 'true', 'false', '0' or '1'")
                return true
            }

            targetRegion.setFlag(param2, S2B(param3))
            Text.mkP(escaper.getPlayer(), `Region: ${targetRegion.getLabel()}, flag: ${param2}, value: ${param3}`)

            return true
        },
    })

    //-createMeteor(crmr)   --> create meteors used to kill clickable monsters
    registerCommand({
        name: 'createMeteor',
        alias: ['crmr'],
        group,
        argDescription: '',
        description: 'Create meteors used to kill clickable monsters',
        cb: ({ noParam }, escaper) => {
            if (noParam) {
                escaper.makeCreateMeteor()
                Text.mkP(escaper.getPlayer(), 'meteor making on')
            }
            return true
        },
    })

    //-deleteMeteorsBetweenPoints(delmrbp)   --> delete meteors in a rectangle formed with two clicks
    registerCommand({
        name: 'deleteMeteorsBetweenPoints',
        alias: ['delmrbp'],
        group,
        argDescription: '',
        description: 'Delete meteors in a rectangle formed with two clicks',
        cb: ({ noParam }, escaper) => {
            if (noParam) {
                escaper.makeDeleteMeteors('twoClics')
                Text.mkP(escaper.getPlayer(), 'meteors deleting on')
            }
            return true
        },
    })

    //-deleteMeteor(delmr)   --> delete the meteors clicked by the player
    registerCommand({
        name: 'deleteMeteor',
        alias: ['delmr'],
        group,
        argDescription: '',
        description: 'Delete the meteors clicked by the player',
        cb: ({ noParam }, escaper) => {
            if (noParam) {
                escaper.makeDeleteMeteors('oneByOne')
                Text.mkP(escaper.getPlayer(), 'meteors deleting on')
            }
            return true
        },
    })

    //-createTextTag(crtt) <text>   --> click where the text goes
    registerCommand({
        name: 'createTextTag',
        alias: ['crtt'],
        group,
        argDescription: '<text>',
        description:
            'Write a text on the ground of your making level, one per click until -stop. Put a text with spaces between double quotes: -crtt "Hello, have fun!"',
        cb: ({ cmd }, escaper) => {
            const text = parseText(cmd)
            if (text === null) {
                return USAGE
            }

            escaper.makeCreateTextTag(text)
            Text.mkP(escaper.getPlayer(), 'text tag making on: click where the text goes')
            return true
        },
    })

    //-deleteTextTag(deltt)   --> click a text tag
    registerCommand({
        name: 'deleteTextTag',
        alias: ['deltt'],
        group,
        argDescription: '',
        description: 'Delete the text tags of your making level clicked, until -stop',
        cb: ({ noParam }, escaper) => {
            if (!noParam) {
                return USAGE
            }

            escaper.makeDeleteTextTag()
            Text.mkP(escaper.getPlayer(), 'text tag deleting on: click a text tag')
            return true
        },
    })

    //-setTextTagText(setttt) <text>   --> click a text tag
    registerCommand({
        name: 'setTextTagText',
        alias: ['setttt'],
        group,
        argDescription: '<text>',
        description:
            'Change the text of the text tags of your making level clicked, until -stop. Put a text with spaces between double quotes',
        cb: ({ cmd }, escaper) => {
            const text = parseText(cmd)
            if (text === null) {
                return USAGE
            }

            escaper.makeChangeTextTag({ text })
            Text.mkP(escaper.getPlayer(), 'text tag text changing on: click a text tag')
            return true
        },
    })

    //-setTextTagColor(setttc) <playerColor>|default   --> click a text tag
    registerCommand({
        name: 'setTextTagColor',
        alias: ['setttc'],
        group,
        argDescription: '<playerColor>|default',
        description:
            'Change the color of the text tags of your making level clicked, until -stop. "default" gives them back their white',
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam !== 1) {
                return USAGE
            }
            const color = param1.toLowerCase()
            const colorId = color === 'default' ? -1 : ColorString2Id(color)
            if (color !== 'default' && (colorId < 0 || colorId >= udg_colorCode.length)) {
                Text.erP(escaper.getPlayer(), `unknown color "${param1}"`)
                return true
            }

            escaper.makeChangeTextTag({ colorId })
            Text.mkP(escaper.getPlayer(), 'text tag color changing on: click a text tag')
            return true
        },
    })

    //-setTextTagSize(setttsz) <size>   --> click a text tag
    registerCommand({
        name: 'setTextTagSize',
        alias: ['setttsz'],
        group,
        argDescription: '<size>',
        description:
            'Change the font size of the text tags of your making level clicked, until -stop. From 1 to 50, 10 by default',
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam !== 1) {
                return USAGE
            }
            const size = S2R(param1)
            if (size < TEXT_TAG_MIN_SIZE || size > TEXT_TAG_MAX_SIZE) {
                Text.erP(
                    escaper.getPlayer(),
                    `the size has to be between ${TEXT_TAG_MIN_SIZE} and ${TEXT_TAG_MAX_SIZE}`
                )
                return true
            }

            escaper.makeChangeTextTag({ size })
            Text.mkP(escaper.getPlayer(), 'text tag size changing on: click a text tag')
            return true
        },
    })

    //-moveTextTag(mvtt)   --> click a text tag, then where it goes
    registerCommand({
        name: 'moveTextTag',
        alias: ['mvtt'],
        group,
        argDescription: '',
        description:
            'Move the text tags of your making level: a first click picks a text tag, which follows the mouse for everybody, a second one moves it there; then the next one, until -stop. -cancel right after the first click puts it back',
        cb: ({ noParam }, escaper) => {
            if (!noParam) {
                return USAGE
            }

            escaper.makeMoveTextTag()
            Text.mkP(escaper.getPlayer(), 'text tag moving on: click a text tag')
            return true
        },
    })

    //-copyPasteTextTag(cptt)   --> click a text tag, then where its copy goes
    registerCommand({
        name: 'copyPasteTextTag',
        alias: ['cptt'],
        group,
        argDescription: '',
        description:
            'Copy the text tags of your making level: a first click picks a text tag, a second one writes a copy of it there; then the next one, until -stop',
        cb: ({ noParam }, escaper) => {
            if (!noParam) {
                return USAGE
            }

            escaper.makeCopyPasteTextTag()
            Text.mkP(escaper.getPlayer(), 'text tag copying on: click a text tag')
            return true
        },
    })

    //-createStart(crs) [next(n)]   --> create the start (a rectangle formed with two clicks) of the current level or the next one if specified
    registerCommand({
        name: 'createStart',
        alias: ['crs'],
        group,
        argDescription: '[current(c)|next(n)] [facing]',
        description:
            'create the start (a rectangle formed with two clicks) of the current level or the next one if specified',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            let forNext = false
            let facing = param2 !== '' ? convertTextToAngle(param2) : undefined

            //checkParam1
            if (nbParam === 1 || nbParam === 2) {
                if (!(param1 === 'next' || param1 === 'n' || param1 === 'current' || param1 === 'c')) {
                    Text.erP(escaper.getPlayer(), 'param1 should be "next" or "n" or "current" or "c"')
                    return true
                }

                if (param1 === 'next' || param1 === 'n') {
                    forNext = true
                }
            } else {
                forNext = false
            }
            escaper.makeCreateStart(forNext, facing) //b signifie si le "Start" est créé pour le niveau suivant (sinon pour le niveau en cours de mapping pour l'escaper)
            Text.mkP(escaper.getPlayer(), 'start making on')
            return true
        },
    })

    //-createEnd(cre)   --> create the end (a rectangle formed with two clicks) of the current level
    registerCommand({
        name: 'createEnd',
        alias: ['cre'],
        group,
        argDescription: '',
        description: 'Create the end (a rectangle formed with two clicks) of the current level',
        cb: ({ noParam }, escaper) => {
            if (!noParam) {
                return USAGE
            }
            escaper.makeCreateEnd()
            Text.mkP(escaper.getPlayer(), 'end making on')
            return true
        },
    })

    //-createTpForEnd(cre)   --> create the (facultative) TP for end (a rectangle formed with two clicks) of the current level
    registerCommand({
        name: 'createTpForEnd',
        alias: ['crtpfe'],
        group,
        argDescription: '',
        description:
            'Create the (facultative) TP for end (a rectangle formed with two clicks) of the current level => the hero will teleported to center of end rect',
        cb: ({ noParam }, escaper) => {
            if (!noParam) {
                return USAGE
            }
            escaper.makeCreateTpForEnd()
            Text.mkP(escaper.getPlayer(), 'TP for end making on')
            return true
        },
    })

    //-getMakingLevel(getmkl)   --> displays the id of the level the player is creating (the first one is id 0)
    registerCommand({
        name: 'getMakingLevel',
        alias: ['getmkl'],
        group,
        argDescription: '',
        description: 'Displays the id of the level the player is creating (the first one is id 0)',
        cb: ({ noParam }, escaper) => {
            if (!noParam) {
                return USAGE
            }

            let str = ''

            if (getUdgLevels().getCurrentLevel() == escaper.getMakingLevel()) {
                str = ' (same as current level)'
            } else {
                str = ''
            }
            Text.P(
                escaper.getPlayer(),
                'the level you are making is number ' + I2S(escaper.getMakingLevel().getId()) + str
            )
            return true
        },
    })

    //-setMakingLevel(setmkl) [<levelId> | current(c)]   --> sets the level the players chose to continue creating
    registerCommand({
        name: 'setMakingLevel',
        alias: ['setmkl'],
        group,
        argDescription: '[<levelId> | current(c)]',
        description: 'Sets the level the players chose to continue creating. Without a level, tells it',
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam === 0) {
                Text.mkP(escaper.getPlayer(), 'you are making level ' + I2S(escaper.getMakingLevel().getId()))
                return true
            }
            if (!(nbParam === 1)) {
                return USAGE
            }
            if (IsPositiveInteger(param1)) {
                const n = S2I(param1)
                if (getUdgLevels().getLastLevelId() < n) {
                    if (n - getUdgLevels().getLastLevelId() == 1) {
                        if (!!getUdgLevels().new()) {
                            Text.mkP(escaper.getPlayer(), 'level number ' + I2S(n) + ' created')
                        } else {
                            Text.erP(escaper.getPlayer(), 'nombre maximum de niveaux atteint')
                            return true
                        }
                    } else {
                        Text.erP(escaper.getPlayer(), "this level doesn't exist")
                        return true
                    }
                }

                const level = getUdgLevels().get(n)
                if (level && escaper.setMakingLevel(level)) {
                    Text.mkP(escaper.getPlayer(), 'you are now making level ' + I2S(n))
                } else {
                    Text.erP(escaper.getPlayer(), 'you are already making this level')
                }
            } else {
                if (param1 === 'current' || param1 === 'c') {
                    if (escaper.setMakingLevel(null)) {
                        Text.mkP(
                            escaper.getPlayer(),
                            'you are now making current level (which is at the moment number ' +
                                I2S(getUdgLevels().getCurrentLevel().getId()) +
                                ')'
                        )
                    } else {
                        Text.erP(escaper.getPlayer(), 'you are already making current level')
                    }
                } else {
                    Text.erP(escaper.getPlayer(), 'param1 should be a level id or "current"')
                }
            }
            return true
        },
    })

    //-newLevel(newl)   --> creates a new level after the last one
    registerCommand({
        name: 'newLevel',
        alias: ['newl'],
        group,
        argDescription: '',
        description: 'Creates a new level after the last one',
        cb: ({ noParam }, escaper) => {
            if (noParam) {
                if (!!getUdgLevels().new()) {
                    Text.mkP(escaper.getPlayer(), 'level number ' + I2S(getUdgLevels().getLastLevelId()) + ' created')
                } else {
                    Text.erP(escaper.getPlayer(), 'nombre maximum de niveaux atteint')
                }
            }
            return true
        },
    })

    //-copyLevel
    registerCommand({
        name: 'copyLevel',
        alias: [],
        group,
        argDescription: '',
        description: 'Creates a new level after the last one by copying the current make level',
        cb: ({ noParam }, escaper) => {
            if (noParam) {
                const currentLevel = escaper.getMakingLevel()

                getUdgLevels().newFromJson([currentLevel.toJson()], true, true)

                Text.mkP(
                    escaper.getPlayer(),
                    `Copied level: ${currentLevel.getId()} to ${getUdgLevels().getLastLevelId()}`
                )
            }
            return true
        },
    })

    //-moveLevel <levelA> before|after|switch <levelB>   --> changes the order of the levels
    registerCommand({
        name: 'moveLevel',
        alias: [],
        group,
        argDescription: '<levelA> before|after|switch <levelB>',
        description:
            'Changes the order of the levels: levelA put just before or just after levelB, the levels between shifted by one, or the two levels switched. Everything of a level goes with it: its monsters, spawns, start, end, hero starts, terrain saves, and the level start and end events of the terrain saves and spawns. The players in a level stay in it, under its new number',
        cb: ({ nbParam, param1, param2, param3 }, escaper) => {
            if (
                nbParam !== 3 ||
                !IsPositiveInteger(param1) ||
                !IsPositiveInteger(param3) ||
                (param2 !== 'before' && param2 !== 'after' && param2 !== 'switch')
            ) {
                return USAGE
            }

            const levelA = getUdgLevels().get(S2I(param1))
            const levelB = getUdgLevels().get(S2I(param3))

            if (!levelA || !levelB) {
                Text.erP(escaper.getPlayer(), "this level doesn't exist")
                return true
            }

            if (levelA === levelB) {
                Text.erP(escaper.getPlayer(), 'a level cannot be moved around itself')
                return true
            }

            if (!moveLevel(levelA, param2, levelB)) {
                Text.mkP(escaper.getPlayer(), `level ${param1} is already ${param2} level ${param3}: nothing moved`)
                return true
            }

            Text.mkP(
                escaper.getPlayer(),
                param2 === 'switch'
                    ? `level ${param1} is now level ${levelA.getId()}, level ${param3} level ${levelB.getId()}`
                    : `level ${param1} is now level ${levelA.getId()}, the levels between shifted by one`
            )
            return true
        },
    })

    //-copyLevelPatrol <targetLvl>
    registerCommand({
        name: 'copyLevelPatrol',
        alias: ['clp'],
        group,
        argDescription: '<targetLvl>',
        description:
            'Copy the monsters picked to a level - left click for one, left drag or two right clicks for a rectangle - until -stop',
        cb: ({ param1 }, escaper) => {
            const targetLevel = getUdgLevels().get(S2I(param1))

            if (!targetLevel || param1 === '') {
                Text.erP(escaper.getPlayer(), 'Target level does not exist')
                return true
            }

            escaper.makeCopyLevelPatrol(targetLevel)
            Text.mkP(
                escaper.getPlayer(),
                `Pick monsters to copy to level ${targetLevel.getId()}: left click for one, left drag or two right clicks for a rectangle`
            )
            return true
        },
    })

    //-copyLevelPatrolBetweenPoints(clpbp) <targetLvl>   --> deprecated: -copyLevelPatrol
    registerCommand({
        name: 'copyLevelPatrolBetweenPoints',
        alias: ['clpbp'],
        group,
        argDescription: '<targetLvl>',
        description: 'Deprecated: use -copyLevelPatrol (clp)',
        cb: (_, escaper) => deprecatedForMonsterPicking(escaper, 'copyLevelPatrol (clp)'),
    })

    //-setLivesEarned(setle) [<livesNumber> [<levelID>]]   --> the number of lives earned at the specified level
    registerCommand({
        name: 'setLivesEarned',
        alias: ['setle'],
        group,
        argDescription: '[<livesNumber> [<levelID>]]',
        description:
            'The number of lives earned at the specified level. Without a number, tells the one of your making level',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 0) {
                const level = escaper.getMakingLevel()
                Text.mkP(
                    escaper.getPlayer(),
                    level.getId() > 0
                        ? 'the number of lives earned at level ' + I2S(level.getId()) + ' is ' + I2S(level.getNbLives())
                        : 'the number of lives at the beginning of the game is ' + I2S(level.getNbLives())
                )
                return true
            }
            if (!(nbParam >= 1 && nbParam <= 2)) {
                return USAGE
            }
            //check param1
            if (!IsPositiveInteger(param1)) {
                Text.erP(escaper.getPlayer(), 'the number of lives must be a positive integer')
                return true
            }

            let level: Level | null = null

            //check param2
            if (nbParam === 2) {
                if (!IsPositiveInteger(param2)) {
                    Text.erP(escaper.getPlayer(), 'the level number must be a positive integer')
                    return true
                }
                level = getUdgLevels().get(S2I(param2))
                if (!level) {
                    Text.erP(escaper.getPlayer(), 'level number ' + param2 + " doesn't exist")
                    return true
                }
            } else {
                level = escaper.getMakingLevel()
            }
            level.setNbLivesEarned(S2I(param1))
            if (level.getId() > 0) {
                Text.mkP(
                    escaper.getPlayer(),
                    'the number of lives earned at level ' + I2S(level.getId()) + ' is now ' + param1
                )
            } else {
                Text.mkP(escaper.getPlayer(), 'the number of lives at the beginning of the game is now ' + param1)
            }
            return true
        },
    })

    //-setStartMessage(setsm) [<message>]   --> sets the start message of the current level (spaces allowed)
    registerCommand({
        name: 'setStartMessage',
        alias: ['setsm'],
        group,
        argDescription: '[<message>]',
        description: 'Sets the start message of the current level (spaces allowed)',
        cb: ({ cmd }, escaper) => {
            escaper.getMakingLevel().setStartMessage(CmdParam(cmd, 0))
            Text.mkP(
                escaper.getPlayer(),
                'start message for level ' + I2S(escaper.getMakingLevel().getId()) + ' changed'
            )
            return true
        },
    })

    //-getStartMessage(getsm)   --> displays the start message of the current level
    registerCommand({
        name: 'getStartMessage',
        alias: ['getsm'],
        group,
        argDescription: '',
        description: 'Displays the start message of the current level',
        cb: ({}, escaper) => {
            const str = escaper.getMakingLevel().getStartMessage()
            if (str === '' || str === null) {
                Text.mkP(
                    escaper.getPlayer(),
                    'start message for level ' + I2S(escaper.getMakingLevel().getId()) + ' is not defined'
                )
            } else {
                Text.mkP(
                    escaper.getPlayer(),
                    'start message for level ' + I2S(escaper.getMakingLevel().getId()) + ' is "' + str + '"'
                )
            }
            return true
        },
    })

    //-cancel(z)   --> cancel the last action made on the map
    registerCommand({
        name: 'cancel',
        alias: ['z'],
        group,
        argDescription: '',
        description: 'Cancel the last action made on the map',
        cb: ({ noParam }, escaper) => {
            if (noParam) {
                if (!escaper.cancelLastAction()) {
                    Text.erP(escaper.getPlayer(), 'nothing to cancel')
                }
            }
            return true
        },
    })

    //-redo(y)   --> redo the last action cancelled
    registerCommand({
        name: 'redo',
        alias: ['y'],
        group,
        argDescription: '',
        description: 'Redo the last action cancelled',
        cb: ({ noParam }, escaper) => {
            if (noParam) {
                if (!escaper.redoLastAction()) {
                    Text.erP(escaper.getPlayer(), 'nothing to redo')
                }
            }
            return true
        },
    })

    //-nbLevels(nbl)   --> display the number of levels that are currently in the map
    registerCommand({
        name: 'nbLevels',
        alias: ['nbl'],
        group,
        argDescription: '',
        description: 'Display the number of levels that are currently in the map',
        cb: ({ noParam }, escaper) => {
            if (noParam) {
                const n = getUdgLevels().count()

                if (n > 1) {
                    Text.P(escaper.getPlayer(), 'there are currently ' + I2S(n) + ' levels in the map')
                } else {
                    Text.P(escaper.getPlayer(), 'there is currently ' + I2S(n) + ' level in the map')
                }
            }
            return true
        },
    })

    //-createStaticSlide(crss) <angle> <speed>
    registerCommand({
        name: 'createStaticSlide',
        alias: ['crss'],
        group,
        argDescription: '<angle> <speed>',
        description: '',
        cb: ({ param1, param2 }, escaper) => {
            const angle = convertTextToAngle(param1)

            if (!angle) {
                Text.erP(escaper.getPlayer(), 'Angle must be > 0 and <= 360')
                return true
            }

            if (!(S2I(param2) > 0 && S2I(param2) <= 1000)) {
                Text.erP(escaper.getPlayer(), 'Speed must be > 0 and <= 1000')
                return true
            }

            Text.mkP(escaper.getPlayer(), 'Static slide creation on. Click for regions')

            escaper.makeCreateStaticSlide(angle, S2I(param2))

            return true
        },
    })

    //-deleteStaticSlide
    registerCommand({
        name: 'deleteStaticSlide',
        alias: ['delss'],
        group,
        argDescription: '',
        description: '',
        cb: ({ noParam }, escaper) => {
            if (!noParam) {
                return USAGE
            }
            escaper.makeDeleteStaticSlide()
            Text.mkP(escaper.getPlayer(), 'static slide deletion on')
            return true
        },
    })

    //-getStaticSlideInfo
    registerCommand({
        name: 'getStaticSlideInfo',
        alias: ['gssi', 'getssi'],
        group,
        argDescription: '',
        description: '',
        cb: ({ noParam }, escaper) => {
            if (!noParam) {
                return USAGE
            }
            escaper.makeStaticSlideInfo()
            Text.mkP(escaper.getPlayer(), 'Click on a static slide')
            return true
        },
    })

    //-setStaticSlideSpeed(setsss) <speed>
    registerCommand({
        name: 'setStaticSlideSpeed',
        alias: ['setsss'],
        group,
        argDescription: '<speed>',
        description: '',
        cb: ({ param1 }, escaper) => {
            if (!(S2I(param1) > 0 && S2I(param1) <= 1000)) {
                Text.erP(escaper.getPlayer(), 'Speed must be > 0 and <= 1000')
                return true
            }

            escaper.makeSetStaticSlideSpeed(S2R(param1))
            Text.mkP(escaper.getPlayer(), 'Click on the staticSlide to apply')
            return true
        },
    })

    //-setStaticSlideAngle(setssa) <angle>
    registerCommand({
        name: 'setStaticSlideAngle',
        alias: ['setssa'],
        group,
        argDescription: '<angle>',
        description: '',
        cb: ({ param1 }, escaper) => {
            const angle = convertTextToAngle(param1)

            if (!angle) {
                Text.erP(escaper.getPlayer(), 'Angle must be > 0 and <= 360')
                return true
            }

            escaper.makeSetStaticSlideAngle(angle)
            Text.mkP(escaper.getPlayer(), 'Click on the staticSlide to apply')
            return true
        },
    })

    //-setStaticSlideCanTurnAngle(setsscta) <angle>
    registerCommand({
        name: 'setStaticSlideCanTurnAngle',
        alias: ['setsscta'],
        group,
        argDescription: '<angle>',
        description: '',
        cb: ({ param1 }, escaper) => {
            escaper.makeSetStaticSlideCanTurnAngle(convertTextToAngle(param1))
            Text.mkP(escaper.getPlayer(), 'Click on the staticSlide to apply')
            return true
        },
    })

    //-debugRegions <active>
    registerCommand({
        name: 'debugRegions',
        alias: ['dr'],
        group,
        argDescription: '<active> [monsters]',
        description: '',
        cb: ({ param1, param2 }, escaper) => {
            if (!IsBoolString(param1)) {
                Text.erP(escaper.getPlayer(), 'the property "active" must be a boolean (true or false)')
                return true
            }

            if (param2.length > 0 && !IsBoolString(param2)) {
                Text.erP(escaper.getPlayer(), 'the property "monsters" must be a boolean (true or false)')
                return true
            }

            const mode =
                param2.length > 0 ? (S2B(param1) && S2B(param2) ? 'on_monsters' : 'off') : S2B(param1) ? 'on' : 'off'

            // Kept for every level, so that the next one to start draws its lines too: until now it
            // was set on the level being made only, which lost it when it ended.
            Level.debugRegionsMode = mode

            escaper.getMakingLevel().setDebugRegionsVisible(mode)

            for (const [_, level] of pairs(getUdgLevels().getAll())) {
                if (level.isActivated() && level !== escaper.getMakingLevel()) {
                    level.setDebugRegionsVisible(mode)
                }
            }

            Text.mkP(escaper.getPlayer(), `debugRegions ${S2B(param1) ? 'on' : 'off'}`)
            return true
        },
    })

    // -debugCollisions
    registerCommand({
        name: 'debugCollisions',
        alias: ['debc'],
        group,
        argDescription: '<boolean>',
        description:
            'Enable of debug collisions for yourself. Shows collisions circles around units, and the hitboxes of the immobile monsters in green.',
        cb: ({ param1, nbParam }, escaper) => {
            if (nbParam !== 1 || !IsBoolString(param1)) {
                return USAGE
            }

            escaper.setDisplayCollisionLandmarks(S2B(param1))
            Text.mkP(escaper.getPlayer(), `Debug collisions ${S2B(param1) ? 'enabled' : 'disabled'}`)

            return true
        },
    })

    // -debugSlideInertia
    registerCommand({
        name: 'debugSlideInertia',
        alias: ['debsi'],
        group,
        argDescription: '<boolean>',
        description:
            'Shows two rays from your sliding hero, 700 long, the acceleration degrees of -physicalTurn times the inertia on each side of where it heads: ' +
            'how far your hero turns from no rotation before reaching its maximum rotation speed. Red while your cursor is between them, green otherwise, none while your cursor is not known. ' +
            'Only you see them. Nothing is shown while -legacySlideInertia is on.',
        cb: ({ param1, nbParam }, escaper) => {
            if (nbParam !== 1 || !IsBoolString(param1)) {
                return USAGE
            }

            setSlideTurnDebugEnabled(escaper.getId(), S2B(param1))
            Text.mkP(escaper.getPlayer(), `Debug slide inertia ${S2B(param1) ? 'enabled' : 'disabled'}`)

            return true
        },
    })

    //-createPortalMob(crpm) <freezeDuration> [<portalEffect> [<portalEffectDuration>]]
    registerCommand({
        name: 'createPortalMob',
        alias: ['crpm'],
        group,
        argDescription: '<freezeDuration> [<portalEffect> [<portalEffectDuration>]]',
        description:
            'Create a portal mob: click its trigger mob, then pick its target mob - left click, left drag or two right clicks for a rectangle',
        cb: ({ nbParam, param1, param2, param3 }, escaper) => {
            if (!(nbParam === 1 || nbParam === 2 || nbParam === 3)) {
                return USAGE
            }
            const x = S2R(param1)
            if (x !== 0 && (x > PORTAL_MOB_MAX_FREEZE_DURATION || x < 0)) {
                Text.erP(
                    escaper.getPlayer(),
                    'the disable duration must be a real between ' +
                        R2S(0) +
                        ' and ' +
                        R2S(PORTAL_MOB_MAX_FREEZE_DURATION)
                )
                return true
            }

            if (param3 !== '') {
                if (!(S2R(param3) > 0)) {
                    Text.erP(escaper.getPlayer(), 'the portal effect duration must be > 0')
                    return true
                }
            }

            escaper.makeCreatePortalMobs(x, param2, param3 === '' ? null : S2R(param3))
            Text.mkP(escaper.getPlayer(), 'portal mob making on: click the trigger mob')
            return true
        },
    })

    //-deletePortalMob(delpm)
    registerCommand({
        name: 'deletePortalMob',
        alias: ['delpm'],
        group,
        argDescription: '',
        description: 'Delete the portal mob',
        cb: ({ noParam }, escaper) => {
            if (!noParam) {
                return USAGE
            }
            escaper.makeDeletePortalMobs()
            Text.mkP(escaper.getPlayer(), 'portal mobs deleting on')
            return true
        },
    })

    //-setPortalMobFreezeDuration(spmfd) <freezeDuration>
    registerCommand({
        name: 'setPortalMobFreezeDuration',
        alias: ['setpmfd'],
        group,
        argDescription: '<freezeDuration>',
        description: 'Set the freeze duration of the portal mob',
        cb: ({ nbParam, param1 }, escaper) => {
            if (!(nbParam === 1)) {
                return USAGE
            }
            const x = S2R(param1)
            if (x !== 0 && (x > PORTAL_MOB_MAX_FREEZE_DURATION || x < 0)) {
                Text.erP(
                    escaper.getPlayer(),
                    'the disable duration must be a real between ' +
                        R2S(0) +
                        ' and ' +
                        R2S(PORTAL_MOB_MAX_FREEZE_DURATION)
                )
                return true
            }
            escaper.makeSetPortalMobFreezeDuration(x)
            Text.mkP(escaper.getPlayer(), 'portal mob freeze duration setting on')
            return true
        },
    })

    //-setPortalMobEffect(spme) <portalEffect>
    registerCommand({
        name: 'setPortalMobEffect',
        alias: ['setpme'],
        group,
        argDescription: '<portalEffect>',
        description: 'Set the portal effect of the portal mob',
        cb: ({ nbParam, param1 }, escaper) => {
            if (!(nbParam === 1)) {
                return USAGE
            }

            escaper.makeSetPortalMobPortalEffect(param1)
            Text.mkP(escaper.getPlayer(), 'portal mob portal effect setting on')
            return true
        },
    })

    //-setPortalMobEffectDuration(spmed) <portalEffectDuration>
    registerCommand({
        name: 'setPortalMobEffectDuration',
        alias: ['setpmed'],
        group,
        argDescription: '<portalEffectDuration>',
        description: 'Set the portal effect duration of the portal mob',
        cb: ({ param1 }, escaper) => {
            if (param1 !== '') {
                if (!(S2R(param1) > 0)) {
                    Text.erP(escaper.getPlayer(), 'the portal effect duration must be > 0')
                    return true
                }
            }

            escaper.makeSetPortalMobPortalEffectDuration(param1 === '' ? null : S2R(param1))
            Text.mkP(escaper.getPlayer(), 'portal mob portal effect duration setting on')
            return true
        },
    })

    //-setPortalMobOneWay(setpmow) <boolean>
    registerCommand({
        name: 'setPortalMobOneWay',
        alias: ['setpmow'],
        group,
        argDescription: '<boolean>',
        description:
            'Set whether the portal mob is one-way: heroes only go from its trigger mob to its target mob, and touching its target mob does nothing',
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam !== 1 || !IsBoolString(param1)) {
                return USAGE
            }

            escaper.makeSetPortalMobOneWay(S2B(param1))
            Text.mkP(escaper.getPlayer(), 'portal mob one-way setting on')
            return true
        },
    })

    //-getTerrainCliffClass(gettcc) <terrainLabel>
    registerCommand({
        name: 'getTerrainCliffClass',
        alias: ['gettcc'],
        group,
        argDescription: '<terrainLabel>',
        description: 'Get the cliff class of the terrain',
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam !== 1) {
                return USAGE
            }

            //checkParam 1
            const terrainType = getUdgTerrainTypes().getByLabel(param1)

            if (!terrainType) {
                Text.erP(escaper.getPlayer(), 'unknown terrain')

                return true
            }

            //apply command
            terrainType &&
                Text.mkP(escaper.getPlayer(), 'cliff class for that terrain is ' + I2S(terrainType.getCliffClassId()))

            return true
        },
    })

    //-getMainTileset
    registerCommand({
        name: 'getMainTileset',
        alias: [],
        group,
        argDescription: '',
        description: 'Get the main tileset',
        cb: ({ noParam }, escaper) => {
            if (!noParam) {
                return USAGE
            }
            if (getUdgTerrainTypes().getMainTileset() == 'auto') {
                Text.mkP(escaper.getPlayer(), 'main tile: auto')
            } else {
                Text.mkP(
                    escaper.getPlayer(),
                    'main tile: ' +
                        getUdgTerrainTypes().getMainTileset() +
                        ' = ' +
                        tileset2tilesetString(getUdgTerrainTypes().getMainTileset())
                )
            }
            return true
        },
    })

    // -setHeroCollisionSize [<value>]
    registerCommand({
        name: 'setHeroBaseCollisionSize',
        alias: ['sethbcs'],
        group,
        argDescription: '[<value>]',
        description:
            'Sets the base hero collision size. Persistent between "smiced" games. Value between 0 and 200, by steps of 5. Without a value, tells it.',
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam === 0) {
                Text.mkP(escaper.getPlayer(), 'Hero base collision size currently is ' + globals.heroBaseCollisionSize)
                return true
            }

            if (nbParam !== 1) {
                return USAGE
            }

            const value = S2I(param1)
            if (!IsHeroCollisionSizeValid(value)) {
                return USAGE
            }

            setHeroBaseCollisionSize(value)

            Text.mkP(escaper.getPlayer(), 'Hero base collision size set to ' + I2S(value))

            return true
        },
    })

    // -getHeroCollisionSize
    registerCommand({
        name: 'getHeroBaseCollisionSize',
        alias: ['gethbcs'],
        group,
        argDescription: '',
        description: 'Displays the base hero collision size.',
        cb: ({ nbParam }, escaper) => {
            if (nbParam !== 0) {
                return USAGE
            }

            Text.mkP(escaper.getPlayer(), 'Hero base collision size currently is ' + globals.heroBaseCollisionSize)

            return true
        },
    })

    //-setHeroBaseHitboxSize(sethbhs) [off | <width> <height>]
    registerCommand({
        name: 'setHeroBaseHitboxSize',
        alias: ['sethbhs'],
        group,
        argDescription: '[off | <width> <height>]',
        description:
            'Gives every hero a rectangle instead of its collision circle, turned with it: its width across where it looks, its height along it. Everything the circle was used for uses it: monsters and their hitboxes, power circles, obstacles, mortars. off (the default) gives the circle back. Without an argument, tells the one in use. Saved by -smic',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            const p = escaper.getPlayer()

            if (nbParam === 0) {
                const hitbox = globals.heroBaseHitbox
                Text.mkP(
                    p,
                    hitbox
                        ? 'Hero base hitbox: ' + R2S(hitbox.width) + ' x ' + R2S(hitbox.height) + ' (width x height)'
                        : 'Hero base hitbox: off (its collision circle, ' + globals.heroBaseCollisionSize + ')'
                )
                return true
            }

            if (nbParam === 1 && (param1 === 'off' || param1 === 'false' || param1 === '0')) {
                setHeroBaseHitbox(undefined)
                Text.mkP(p, 'Hero base hitbox off: every hero has its collision circle again')
                return true
            }

            if (nbParam !== 2) {
                return USAGE
            }

            const width = S2R(param1)
            const height = S2R(param2)
            if (width <= 0 || height <= 0) {
                Text.erP(p, 'the width and the height must be reals above 0')
                return true
            }

            setHeroBaseHitbox({ width, height })
            Text.mkP(p, 'Hero base hitbox set to ' + R2S(width) + ' x ' + R2S(height) + ' (width x height)')
            return true
        },
    })

    // -patchImmo [<heroBaseCollisionSize>]
    registerCommand({
        name: 'patchImmo',
        alias: [],
        group,
        argDescription: '[<heroBaseCollisionSize>]',
        description:
            'Change the hero base collision size to the given value (between 0 and 200, by steps of 5, default 25) and change all monsters immolation to keep the same gameplay.',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam > 1) {
                return USAGE
            }

            let newHeroBaseCollisionSize = Constants.RECOMMANDED_HERO_BASE_COLLISION_SIZE
            if (nbParam === 1) {
                newHeroBaseCollisionSize = S2I(param1)
                if (!IsHeroCollisionSizeValid(newHeroBaseCollisionSize)) {
                    return USAGE
                }
            }

            if (newHeroBaseCollisionSize === globals.heroBaseCollisionSize) {
                Text.erP(
                    escaper.getPlayer(),
                    `The hero base collision size is already set to ${newHeroBaseCollisionSize}.`
                )
                return true
            }

            const delta = globals.heroBaseCollisionSize - newHeroBaseCollisionSize
            adaptMonstersImmolation(delta)
            setHeroBaseCollisionSize(newHeroBaseCollisionSize)

            Text.mkP(
                escaper.getPlayer(),
                `Hero base collision size set to ${newHeroBaseCollisionSize} and all monsters immolation radius adapted accordingly.`
            )
            return true
        },
    })

    // -setClickGrid [<value>]
    registerCommand({
        name: 'setClickGrid',
        alias: ['setcg', 'snapClicks'],
        group,
        argDescription: '[<value>]',
        description: 'Snap clicks to nearest <value>. Without a value, tells it',
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam === 0) {
                Text.mkP(
                    escaper.getPlayer(),
                    escaper.roundToGrid ? `Snapping clicks to: '${escaper.roundToGrid}'` : 'Not snapping clicks'
                )
                return true
            }

            if (nbParam === 1) {
                escaper.roundToGrid = S2I(param1) > 1 && S2I(param1) <= 128 ? S2I(param1) : null

                if (escaper.roundToGrid) {
                    Text.mkP(escaper.getPlayer(), `Now snapping clicks to: '${escaper.roundToGrid}'`)
                } else {
                    Text.erP(escaper.getPlayer(), `Disabled snapping clicks`)
                }
            }

            return true
        },
    })

    // -snapPatrolsToGrid <value>
    registerCommand({
        name: 'snapPatrolsToGrid',
        alias: ['sptg'],
        group,
        argDescription: '<value>',
        description: 'Snap all patrols to nearest <value>',
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam === 1) {
                const roundToGrid = S2I(param1) > 1 && S2I(param1) <= 128 ? S2I(param1) : null

                // todo should turn this into a ctrl+z able action
                if (roundToGrid) {
                    for (const [_, level] of pairs(getUdgLevels().getAll())) {
                        for (const [_, monster] of pairs(level.monsters.getAll())) {
                            if (monster instanceof MonsterSimplePatrol) {
                                monster.x1 = Math.round(monster.x1 / roundToGrid) * roundToGrid + GetRandomInt(-4, 4)
                                monster.y1 = Math.round(monster.y1 / roundToGrid) * roundToGrid + GetRandomInt(-4, 4)
                                monster.x2 = Math.round(monster.x2 / roundToGrid) * roundToGrid + GetRandomInt(-4, 4)
                                monster.y2 = Math.round(monster.y2 / roundToGrid) * roundToGrid + GetRandomInt(-4, 4)
                            } else if (monster instanceof MonsterNoMove) {
                                monster.x = Math.round(monster.x / roundToGrid) * roundToGrid + GetRandomInt(-4, 4)
                                monster.y = Math.round(monster.y / roundToGrid) * roundToGrid + GetRandomInt(-4, 4)
                            } else if (monster instanceof MonsterMultiplePatrols) {
                                for (let i = 0; i < monster.x.length; i++) {
                                    monster.x[i] =
                                        Math.round(monster.x[i] / roundToGrid) * roundToGrid + GetRandomInt(-4, 4)
                                    monster.y[i] =
                                        Math.round(monster.y[i] / roundToGrid) * roundToGrid + GetRandomInt(-4, 4)
                                }
                            }
                        }
                    }
                }

                getUdgLevels().reloadAllLevels()

                Text.mkP(escaper.getPlayer(), `Snapped all monsters to: '${roundToGrid}'`)
                return true
            }

            return USAGE
        },
    })

    // -snapPatrolsToSlideOffset [<mt> <angle> <offset>]
    registerCommand({
        name: 'snapPatrolsToSlideOffset',
        alias: ['sptso'],
        group,
        argDescription: '[<mt> <angle> <offset>]',
        description: '',
        cb: ({ nbParam, param1, param2, param3 }, escaper) => {
            if (nbParam === 0) {
                for (const [mt, item] of pairs(snapPatrolsToSlideOffsetMap)) {
                    Text.mkP(escaper.getPlayer(), `${mt}: ${convertAngleToDirection(item.angle)} ${item.offset}`)
                }

                return true
            } else {
                const mt = param1
                const angle = convertTextToAngle(param2)
                const offset = S2I(param3)

                if (!getUdgMonsterTypes().getByLabel(mt) && mt !== 'all') {
                    Text.erP(escaper.getPlayer(), `Invalid monster type`)
                    return true
                }

                if (!angle) {
                    snapPatrolsToSlideOffsetMap[mt] = null
                    Text.P(escaper.getPlayer(), `Disabled offset for ${mt}`)
                    return true
                }

                if (param3 === '' || offset < -256 || offset > 256) {
                    Text.erP(escaper.getPlayer(), `Offset must be between -256 and 256`)
                    return true
                }

                snapPatrolsToSlideOffsetMap[mt] = { angle, offset }

                Text.mkP(
                    escaper.getPlayer(),
                    `Set angle to ${convertAngleToDirection(angle)} and offset to ${offset} for ${mt}`
                )
                return true
            }
        },
    })

    // -snapPatrolsToSlide <value> [boolean fixStartOnSlidePatrols]
    registerCommand({
        name: 'snapPatrolsToSlide',
        alias: ['spts'],
        group,
        argDescription: '<value> [boolean fixStartOnSlidePatrols]',
        description: 'Snap all patrols to nearest slide terrain with an offset of <value>',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1 || nbParam === 2) {
                const snapToSlide = S2I(param1)

                if (snapToSlide > 256) {
                    Text.erP(escaper.getPlayer(), `Snap to slide value must be between -256 and 256`)
                    return true
                }

                const fixStartOnSlidePatrols = S2B(param2)

                // todo should turn this into a ctrl+z able action
                if (!!snapToSlide) {
                    const currentVtoto = globals.USE_VTOTO_SLIDE_LOGIC
                    globals.USE_VTOTO_SLIDE_LOGIC = true

                    for (const [_, level] of pairs(getUdgLevels().getAll())) {
                        for (const [_, monster] of pairs(level.monsters.getAll())) {
                            if (!monster.mt) {
                                continue
                            }

                            if (monster instanceof MonsterSimplePatrol) {
                                const p1 = snapPointToSlide(
                                    `${monster.id}_1`,
                                    monster.x1,
                                    monster.y1,
                                    monster.x2,
                                    monster.y2,
                                    snapToSlide,
                                    fixStartOnSlidePatrols,
                                    monster.mt
                                )

                                const p2 = snapPointToSlide(
                                    `${monster.id}_2`,
                                    monster.x2,
                                    monster.y2,
                                    monster.x1,
                                    monster.y1,
                                    snapToSlide,
                                    fixStartOnSlidePatrols,
                                    monster.mt
                                )

                                monster.x1 = p1.x
                                monster.y1 = p1.y
                                monster.x2 = p2.x
                                monster.y2 = p2.y

                                p1.__destroy()
                                p2.__destroy()
                            } else if (monster instanceof MonsterMultiplePatrols) {
                                for (let i = 0; i < monster.x.length; i++) {
                                    const nx = i + 1 > monster.x.length - 1 ? 0 : i + 1
                                    const ny = i + 1 > monster.y.length - 1 ? 0 : i + 1

                                    const p1 = snapPointToSlide(
                                        `${monster.id}_${i}`,
                                        monster.x[i],
                                        monster.y[i],
                                        monster.x[nx],
                                        monster.y[ny],
                                        snapToSlide,
                                        fixStartOnSlidePatrols,
                                        monster.mt
                                    )

                                    monster.setLocAt(i, p1.x, p1.y)
                                    p1.__destroy()
                                }
                            }
                        }
                    }

                    globals.USE_VTOTO_SLIDE_LOGIC = currentVtoto
                }

                getUdgLevels().reloadAllLevels()

                Text.mkP(escaper.getPlayer(), `Snapped all monsters to: '${snapToSlide}'`)
            }

            return true
        },
    })
}
