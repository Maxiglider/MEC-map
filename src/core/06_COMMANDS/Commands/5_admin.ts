import {
    getHeroBaseScale,
    getUdgCasterTypes,
    getUdgEscapers,
    getUdgLevels,
    getUdgMonsterTypes,
    getUdgTerrainTypes,
    globals,
    setHeroBaseScale,
    setHeroModelPath,
} from '../../../../globals'
import { ServiceManager } from '../../../Services'
import { MemoryHandler } from '../../../Utils/MemoryHandler'
import { progressionUtils } from '../../../Utils/ProgressionUtils'
import { IsBoolString, IsEscaperInGame, jsonDecode, jsonEncode, S2B } from '../../01_libraries/Basic_functions'
import { Constants } from '../../01_libraries/Constants'
import { IsPositiveInteger } from '../../01_libraries/Functions_on_numbers'
import { Text } from '../../01_libraries/Text'
import { Escaper } from '../../04_STRUCTURES/Escaper/Escaper'
import { GetMirrorEscaper } from '../../04_STRUCTURES/Escaper/Escaper_functions'
import { SaveLoad } from '../../04_STRUCTURES/Escaper/Escaper_StartCommands'
import {
    findGameConstantName,
    GAME_CONSTANT_NAMES,
    gameConstantDescriptionText,
    gameConstantText,
    setGameConstantFromText,
} from '../../04_STRUCTURES/GameConstants/GameConstants'
import {
    auditContactChunks,
    getContactChunkStats,
    getContactChunkTierSizes,
    isContactChunksAuditWatched,
    rebuildContactChunks,
    setContactChunksAuditWatch,
    setContactChunkTierSizes,
} from '../../04_STRUCTURES/Monster/ContactChunks'
import {
    getRaceModeAutoreviveDelay,
    getRaceModeDeathTerrain,
    getRaceModeLevelStartTimer,
    getRaceModeStartSound,
    RACE_DEFAULT_AUTOREVIVE_DELAY,
    RACE_DEFAULT_HEROES_ARE_OBSTACLES,
    RACE_DEFAULT_LEVEL_START_TIMER,
    RACE_DEFAULT_SKILL_BANANA_LIFE_TIME,
    RACE_DEFAULT_SKILL_COOLDOWN,
    RACE_DEFAULT_SKILL_PASSIVE_SHIELD_DURATION,
    RACE_DEFAULT_SKILL_REFLECT_SHIELD_DURATION,
    RACE_DEFAULT_SKILL_SHELL_CAN_PIERCE,
    RACE_DEFAULT_SKILL_SHELL_LIFE_TIME,
    RACE_DEFAULT_SKILL_SHELL_MINIMUM_SPEED,
    RACE_DEFAULT_SKILL_SHELL_SPEED,
    RACE_DEFAULT_START_SOUND,
    RACE_MAX_LEVEL_START_TIMER,
    RACE_MIN_SKILL_SHELL_SPEED,
    raceMode,
    setRaceHeroesAreObstacles,
    setRaceModeAutoreviveDelay,
    setRaceModeDeathTerrain,
    setRaceModeEnabled,
    setRaceModeLevelStartTimer,
    setRaceModeStartSound,
    setRaceSkillBananaLifeTime,
    setRaceSkillCooldown,
    setRaceSkillMonster,
    setRaceSkillPassiveShieldDuration,
    setRaceSkillReflectShieldDuration,
    setRaceSkillShellCanPierce,
    setRaceSkillShellLifeTime,
    setRaceSkillShellMinimumSpeed,
    setRaceSkillShellSpeed,
} from '../../04_STRUCTURES/RaceMode/RaceMode'
import { HorizontalRegionDirection } from '../../04_STRUCTURES/Region/HorizontalRectangleRegion'
import {
    getFavouriteMinimap,
    resetMinimap,
    setFavouriteMinimap,
} from '../../04_STRUCTURES/TerrainSave/TerrainSaveMinimaps'
import { MakeMECRegionMode } from '../../05_MAKE_STRUCTURES/Make_create_region/MakeMECRegion'
import { AUTO_SMIC_MIN_PERIOD, startAutoSmic, stopAutoSmic } from '../../07_TRIGGERS/Save_map_in_gamecache/AutoSmic'
import { SaveMapInCache } from '../../07_TRIGGERS/Save_map_in_gamecache/SaveMapInCache'
import { ReinitTerrains } from '../../07_TRIGGERS/Triggers_to_modify_terrains/Reinit_terrains'
import { ReinitTerrainsPositions } from '../../07_TRIGGERS/Triggers_to_modify_terrains/Reinit_terrains_position_Change_variations_and_ut_at_beginning'
import { AfkMode } from '../../08_GAME/Afk_mode/Afk_mode'
import { refreshStartZoneHints } from '../../08_GAME/Init_game/Start_zone_hints'
import { setCoopModeActive } from '../../08_GAME/Mode_coop/creation_dialogue'
import { Globals } from '../../09_From_old_Worldedit_triggers/globals_variables_and_triggers'
import { MEC_core_API } from '../../API/MEC_core_API'
import { udg_doubleHeroesEnabled } from '../../Double_heroes/double_heroes_config'
import { setDesyncProbeEnabled } from '../../Log/DesyncProbe'
import { flushLogs, log } from '../../Log/log'
import { startTurnMeasure } from '../../Log/TurnMeasure'
import { e2e } from '../../Test/e2e-tests/base/e2e-tests-base'
import {
    DEFAULT_LEAKED_TABLES_PER_SECOND,
    startLuaLeaksSimulation,
    stopLuaLeaksSimulation,
} from '../../Test/luaLeaksSimulation'
import { startWaypointWatchBench, stopWaypointWatchBench } from '../../Test/waypointWatchBench'
import { Natives } from '../../wc3_natives_unsecured/Natives'
import { countInLevels, FORCE_FLAG, isPlayerId, resolvePlayerId, tellValue, USAGE } from '../Helpers/Command_functions'
import { displayPaginated } from '../Helpers/Pagination'
import { ActivateTeleport, DisableTeleport } from '../Helpers/Teleport'

export const initExecuteCommandMax = () => {
    const { registerCommand } = ServiceManager.getService('Cmd')
    const group = 'max'

    //-coopModeChoice on|off   --> whether the first player chooses coop or solo at the start (saved by -smic)
    registerCommand({
        name: 'coopModeChoice',
        alias: [],
        group,
        argDescription: 'on | off',
        description:
            'Whether the first player chooses coop or solo at the start of the game (on by default); off: no choice, solo. With the race mode played, never asked: coop. Saved by -smic',
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam === 0) {
                Text.P(escaper.getPlayer(), 'Coop mode choice is ' + (globals.coopModeChoice ? 'on' : 'off'))
                return true
            }
            if (nbParam !== 1 || !IsBoolString(param1)) {
                Text.erP(escaper.getPlayer(), 'param should be on or off')
                return true
            }
            globals.coopModeChoice = S2B(param1)
            Text.mkP(
                escaper.getPlayer(),
                globals.coopModeChoice
                    ? 'coop mode choice on: the first player chooses coop or solo at the start'
                    : 'coop mode choice off: the game starts in solo, without a choice'
            )
            return true
        },
    })

    //-autoSpawnHeroes [<boolean>]   --> whether the heroes appear by themselves at the start (saved by -smic)
    registerCommand({
        name: 'autoSpawnHeroes',
        alias: [],
        group,
        argDescription: '[<boolean>]',
        description:
            "Whether the heroes appear by themselves at level 0's start when the game starts, after the start sound (on by default: the sound at 2 s, the heroes at 3 s). Off, both wait for MEC_core.spawnHeroes(), which a map's own intro calls when it ends: the sound, then the heroes 1 s later. Without a param, tells the current setting. Saved by -smic, and taken into account from the next game",
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam === 0) {
                Text.P(escaper.getPlayer(), 'Auto spawn of the heroes is ' + (globals.autoSpawnHeroes ? 'on' : 'off'))
                return true
            }
            if (nbParam !== 1 || !IsBoolString(param1)) {
                return USAGE
            }
            globals.autoSpawnHeroes = S2B(param1)
            Text.mkP(
                escaper.getPlayer(),
                globals.autoSpawnHeroes
                    ? 'auto spawn of the heroes on: they appear by themselves at the start of the game'
                    : 'auto spawn of the heroes off: they wait for MEC_core.spawnHeroes()'
            )
            return true
        },
    })

    //-setHub [<boolean>]   --> whether level 0 is a hub rather than a real level (saved by -smic)
    registerCommand({
        name: 'setHub',
        alias: [],
        group,
        argDescription: '[<boolean>]',
        description:
            "Whether level 0 is a hub rather than a real level (off by default). On, the hints written under the start zone stand under level 1's, and the race mode lays no countdown at level 0's start. Without a param, tells the current setting. Saved by -smic.",
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam === 0) {
                Text.P(escaper.getPlayer(), 'Hub is ' + (globals.isHub ? 'on' : 'off'))
                return true
            }
            if (nbParam !== 1 || !IsBoolString(param1)) {
                return USAGE
            }
            globals.isHub = S2B(param1)
            // the hints move to the start zone of the first real level
            refreshStartZoneHints()
            Text.mkP(
                escaper.getPlayer(),
                globals.isHub
                    ? 'hub on: level 0 is a hub, level 1 is the first real level'
                    : 'hub off: level 0 is the first real level'
            )
            return true
        },
    })

    //-setRaceMode(setrm) [<boolean> | <setting> [<value>]]   --> the race mode and its skills (saved by -smic)
    registerCommand({
        name: 'setRaceMode',
        alias: ['setrm'],
        group,
        argDescription: '[<boolean> | <setting> [<value>]]',
        description:
            'Race mode: at each level start and each team revival, in the all level progression only (never allied nor solo), the slide tiles touching the start and leading into the level, and the slide tiles up to levelStartTimer - 1 tiles beyond, become a death terrain. Each second the farthest of them become slide again, counted down from levelStartTimer to "Go!" at the start: every hero sets off at once. ' +
            'enabled <boolean> (or just <boolean>): off by default, off at once. ' +
            'deathTerrain <deathTerrainLabel>|default: a death or burn terrain (a burn terrain laid there does not spread), the first one registered by default. ' +
            'startSound <soundFile>|default: the sound at "Go!", ' +
            RACE_DEFAULT_START_SOUND +
            ' by default. ' +
            'levelStartTimer <seconds>|default: how long the countdown lasts, a whole number of seconds from 0 (no countdown, no death terrain laid: the race starts at once) to ' +
            RACE_MAX_LEVEL_START_TIMER +
            ', ' +
            RACE_DEFAULT_LEVEL_START_TIMER +
            ' by default, the death terrain laid on as many tiles beyond the start. ' +
            'autoreviveDelay <time>|default: coop or solo, no revive by another hero, a dead hero revives by itself that many seconds after its death, where it died, as if saved (' +
            RACE_DEFAULT_AUTOREVIVE_DELAY +
            ' s by default); no life is lost. ' +
            'Skills, cast with the abilities of the map Aban for the banana and Ashe for the shell, thrown while sliding and given to every hero while the race mode is played and the monster of the skill set, and Aref for the shield, given to every hero while the race mode is played, each its own cooldown, started at "Go!": ' +
            'skillBananaMonster <monsterLabel>|default: the immobile monster laid behind the hero, none by default (no banana). It goes once it has killed. ' +
            'skillBananaLifeTime <time>|default: in seconds, how long a banana that kills nobody stays, ' +
            RACE_DEFAULT_SKILL_BANANA_LIFE_TIME +
            ' by default. ' +
            'skillShellMonster <monsterLabel>|default: the monster thrown in front of the hero, none by default (no shell). ' +
            'skillShellSpeed <ratio>|default: the speed of a shell as a ratio of the hero slide speed, at least ' +
            RACE_MIN_SKILL_SHELL_SPEED +
            ', ' +
            RACE_DEFAULT_SKILL_SHELL_SPEED +
            ' by default. ' +
            'skillShellMinimumSpeed <ratio>|default: the slowest a shell flies, however slow its hero slides, as a ratio of the normal speed of the slide the hero is on, ' +
            RACE_DEFAULT_SKILL_SHELL_MINIMUM_SPEED +
            ' by default. ' +
            'skillShellLifeTime <time>|default: in seconds, ' +
            RACE_DEFAULT_SKILL_SHELL_LIFE_TIME +
            ' by default. ' +
            'skillShellCanPierce <boolean>|default: whether a shell carries on after killing a hero, off by default. ' +
            'skillReflectShieldDuration <time>|default: in seconds, how long the shield lasts, ' +
            RACE_DEFAULT_SKILL_REFLECT_SHIELD_DURATION +
            ' by default: no banana nor shell kills its hero, the shells bounce off it and the bananas are pushed out of it slowly. ' +
            'skillPassiveShieldDuration <time>|default: in seconds, how long the passive shield lasts, ' +
            RACE_DEFAULT_SKILL_PASSIVE_SHIELD_DURATION +
            ' by default: with the ability Apsd, raised by touching a banana or a shell while the defense cooldown it shares is not running, and destroying the bananas and shells instead of pushing them. ' +
            'skillBananaCooldown, skillShellCooldown <time>|default: in seconds, the cooldown of each skill, ' +
            RACE_DEFAULT_SKILL_COOLDOWN +
            ' by default. ' +
            'skillDefenseCooldownFromActive, skillDefenseCooldownFromPassive <time>|default: in seconds, the defense cooldown both shields share, as long as the first when the shield is cast and as the second when the passive shield is raised, ' +
            RACE_DEFAULT_SKILL_COOLDOWN +
            ' by default each. ' +
            'heroesAreObstacles <boolean>|default: whether the heroes block each other as the obstacle monsters block them, sliding or walking, each put back at the edge of the others, off by default. ' +
            'Without a param, tells every setting, cut into pages that -page turns; with a setting alone, tells that one. Applies from the next level start or team revival. Saved by -smic, every setting but enabled only when set',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            const p = escaper.getPlayer()

            const enabledText = () => 'Race mode is ' + (raceMode.enabled ? 'on' : 'off')
            const tellEnabled = () => Text.mkP(p, enabledText())

            const deathTerrainText = () => {
                const used = getRaceModeDeathTerrain()
                return (
                    'Race mode death terrain: ' +
                    (raceMode.deathTerrain && raceMode.deathTerrain === used
                        ? used.label
                        : 'default (the first death terrain registered: ' + (used ? used.label : 'none yet') + ')')
                )
            }
            const tellDeathTerrain = () => Text.mkP(p, deathTerrainText())

            const startSoundText = () =>
                'Race mode start sound: ' + (raceMode.startSound ?? 'default (' + RACE_DEFAULT_START_SOUND + ')')
            const tellStartSound = () => Text.mkP(p, startSoundText())

            const autoreviveDelayText = () =>
                'Race mode autorevive delay: ' +
                (raceMode.autoreviveDelay !== undefined
                    ? R2S(raceMode.autoreviveDelay) + ' s'
                    : 'default (' + R2S(RACE_DEFAULT_AUTOREVIVE_DELAY) + ' s)')
            const tellAutoreviveDelay = () => Text.mkP(p, autoreviveDelayText())

            const levelStartTimerText = () =>
                'Race mode level start timer: ' +
                (raceMode.levelStartTimer !== undefined
                    ? I2S(raceMode.levelStartTimer) + ' s'
                    : 'default (' + I2S(RACE_DEFAULT_LEVEL_START_TIMER) + ' s)')

            const isTime = (value: string) => S2R(value) > 0 || value === '0'

            const defaultOr = (value: string | undefined, defaultValue: string) =>
                value !== undefined ? value : 'default (' + defaultValue + ')'

            const cooldownText = (cooldown: number | undefined) =>
                defaultOr(
                    cooldown !== undefined ? String(cooldown) + ' s' : undefined,
                    String(RACE_DEFAULT_SKILL_COOLDOWN) + ' s'
                )

            const skillSettings: { [setting: string]: () => string } = {
                skillBananaMonster: () =>
                    raceMode.skillBananaMonster ? raceMode.skillBananaMonster.label : 'default (none: no banana)',
                skillBananaLifeTime: () =>
                    defaultOr(
                        raceMode.skillBananaLifeTime !== undefined
                            ? String(raceMode.skillBananaLifeTime) + ' s'
                            : undefined,
                        String(RACE_DEFAULT_SKILL_BANANA_LIFE_TIME) + ' s'
                    ),
                skillShellMonster: () =>
                    raceMode.skillShellMonster ? raceMode.skillShellMonster.label : 'default (none: no shell)',
                skillShellSpeed: () =>
                    defaultOr(
                        raceMode.skillShellSpeed !== undefined ? String(raceMode.skillShellSpeed) : undefined,
                        String(RACE_DEFAULT_SKILL_SHELL_SPEED)
                    ),
                skillShellMinimumSpeed: () =>
                    defaultOr(
                        raceMode.skillShellMinimumSpeed !== undefined
                            ? String(raceMode.skillShellMinimumSpeed)
                            : undefined,
                        String(RACE_DEFAULT_SKILL_SHELL_MINIMUM_SPEED)
                    ),
                skillShellLifeTime: () =>
                    defaultOr(
                        raceMode.skillShellLifeTime !== undefined
                            ? String(raceMode.skillShellLifeTime) + ' s'
                            : undefined,
                        String(RACE_DEFAULT_SKILL_SHELL_LIFE_TIME) + ' s'
                    ),
                skillShellCanPierce: () =>
                    defaultOr(
                        raceMode.skillShellCanPierce !== undefined
                            ? raceMode.skillShellCanPierce
                                ? 'on'
                                : 'off'
                            : undefined,
                        RACE_DEFAULT_SKILL_SHELL_CAN_PIERCE ? 'on' : 'off'
                    ),
                skillReflectShieldDuration: () =>
                    defaultOr(
                        raceMode.skillReflectShieldDuration !== undefined
                            ? String(raceMode.skillReflectShieldDuration) + ' s'
                            : undefined,
                        String(RACE_DEFAULT_SKILL_REFLECT_SHIELD_DURATION) + ' s'
                    ),
                skillPassiveShieldDuration: () =>
                    defaultOr(
                        raceMode.skillPassiveShieldDuration !== undefined
                            ? String(raceMode.skillPassiveShieldDuration) + ' s'
                            : undefined,
                        String(RACE_DEFAULT_SKILL_PASSIVE_SHIELD_DURATION) + ' s'
                    ),
                skillBananaCooldown: () => cooldownText(raceMode.skillBananaCooldown),
                skillShellCooldown: () => cooldownText(raceMode.skillShellCooldown),
                skillDefenseCooldownFromActive: () => cooldownText(raceMode.skillDefenseCooldownFromActive),
                skillDefenseCooldownFromPassive: () => cooldownText(raceMode.skillDefenseCooldownFromPassive),
                heroesAreObstacles: () =>
                    defaultOr(
                        raceMode.heroesAreObstacles !== undefined
                            ? raceMode.heroesAreObstacles
                                ? 'on'
                                : 'off'
                            : undefined,
                        RACE_DEFAULT_HEROES_ARE_OBSTACLES ? 'on' : 'off'
                    ),
            }

            const skillSettingText = (setting: string) => 'Race mode ' + setting + ': ' + skillSettings[setting]()
            const tellSkillSetting = (setting: string) => Text.mkP(p, skillSettingText(setting))

            /** USAGE, an error told, or done */
            const setSkillSetting = (setting: string, value: string): true | typeof USAGE => {
                const isDefault = value === 'default'

                switch (setting) {
                    case 'skillBananaMonster':
                    case 'skillShellMonster':
                        if (
                            !setRaceSkillMonster(
                                setting === 'skillBananaMonster' ? 'banana' : 'shell',
                                isDefault ? undefined : value
                            )
                        ) {
                            Text.erP(p, 'unknown monster type "' + value + '", or one made with a destructable')
                            return true
                        }
                        break

                    case 'skillBananaLifeTime':
                        if (!isDefault && !setRaceSkillBananaLifeTime(S2R(value))) {
                            Text.erP(p, 'the banana life time must be above 0')
                            return true
                        }
                        isDefault && setRaceSkillBananaLifeTime(undefined)
                        break

                    case 'skillShellSpeed':
                        if (!isDefault && !setRaceSkillShellSpeed(S2R(value))) {
                            Text.erP(p, 'the shell speed ratio must be at least ' + R2S(RACE_MIN_SKILL_SHELL_SPEED))
                            return true
                        }
                        isDefault && setRaceSkillShellSpeed(undefined)
                        break

                    case 'skillShellMinimumSpeed':
                        if (!isDefault && !setRaceSkillShellMinimumSpeed(S2R(value))) {
                            Text.erP(p, 'the shell minimum speed ratio must be above 0')
                            return true
                        }
                        isDefault && setRaceSkillShellMinimumSpeed(undefined)
                        break

                    case 'skillShellLifeTime':
                        if (!isDefault && !setRaceSkillShellLifeTime(S2R(value))) {
                            Text.erP(p, 'the shell life time must be above 0')
                            return true
                        }
                        isDefault && setRaceSkillShellLifeTime(undefined)
                        break

                    case 'skillShellCanPierce':
                        if (!isDefault && !IsBoolString(value)) {
                            return USAGE
                        }
                        setRaceSkillShellCanPierce(isDefault ? undefined : S2B(value))
                        break

                    case 'heroesAreObstacles':
                        if (!isDefault && !IsBoolString(value)) {
                            return USAGE
                        }
                        setRaceHeroesAreObstacles(isDefault ? undefined : S2B(value))
                        break

                    case 'skillReflectShieldDuration':
                        if (!isDefault && !setRaceSkillReflectShieldDuration(S2R(value))) {
                            Text.erP(p, 'the shield duration must be above 0')
                            return true
                        }
                        isDefault && setRaceSkillReflectShieldDuration(undefined)
                        break

                    case 'skillPassiveShieldDuration':
                        if (!isDefault && !setRaceSkillPassiveShieldDuration(S2R(value))) {
                            Text.erP(p, 'the passive shield duration must be above 0')
                            return true
                        }
                        isDefault && setRaceSkillPassiveShieldDuration(undefined)
                        break

                    case 'skillBananaCooldown':
                    case 'skillShellCooldown':
                    case 'skillDefenseCooldownFromActive':
                    case 'skillDefenseCooldownFromPassive':
                        if (!isDefault && !isTime(value)) {
                            return USAGE
                        }
                        setRaceSkillCooldown(
                            setting === 'skillBananaCooldown'
                                ? 'banana'
                                : setting === 'skillShellCooldown'
                                  ? 'shell'
                                  : setting === 'skillDefenseCooldownFromActive'
                                    ? 'defenseFromActive'
                                    : 'defenseFromPassive',
                            isDefault ? undefined : S2R(value)
                        )
                        break
                }

                Text.mkP(p, 'race mode ' + setting + ': ' + skillSettings[setting]())
                return true
            }

            const setEnabled = (value: string) => {
                if (!IsBoolString(value)) {
                    return USAGE
                }
                setRaceModeEnabled(S2B(value))
                Text.mkP(p, 'race mode ' + (raceMode.enabled ? 'on' : 'off'))
                if (raceMode.enabled && !getRaceModeDeathTerrain()) {
                    Text.erP(p, 'no death terrain registered: the race mode has nothing to lay')
                }
                return true
            }

            if (nbParam === 0) {
                const lines = [
                    enabledText(),
                    deathTerrainText(),
                    startSoundText(),
                    levelStartTimerText(),
                    autoreviveDelayText(),
                ]
                for (const setting of [
                    'skillBananaMonster',
                    'skillBananaLifeTime',
                    'skillShellMonster',
                    'skillShellSpeed',
                    'skillShellMinimumSpeed',
                    'skillShellLifeTime',
                    'skillShellCanPierce',
                    'skillReflectShieldDuration',
                    'skillPassiveShieldDuration',
                    'skillBananaCooldown',
                    'skillShellCooldown',
                    'skillDefenseCooldownFromActive',
                    'skillDefenseCooldownFromPassive',
                    'heroesAreObstacles',
                ]) {
                    lines.push(skillSettingText(setting))
                }
                displayPaginated(p, 'Race mode', lines)
                return true
            }

            if (nbParam === 1 && IsBoolString(param1)) {
                return setEnabled(param1)
            }

            if (nbParam > 2) {
                return USAGE
            }

            switch (param1) {
                case 'enabled':
                    if (nbParam === 1) {
                        tellEnabled()
                        return true
                    }
                    return setEnabled(param2)

                case 'deathTerrain':
                    if (nbParam === 1) {
                        tellDeathTerrain()
                        return true
                    }
                    if (!setRaceModeDeathTerrain(param2 === 'default' ? undefined : param2)) {
                        Text.erP(p, 'unknown death or burn terrain "' + param2 + '"')
                        return true
                    }
                    Text.mkP(
                        p,
                        'race mode death terrain: ' +
                            (raceMode.deathTerrain ? raceMode.deathTerrain.label : 'the first registered')
                    )
                    return true

                case 'startSound':
                    if (nbParam === 1) {
                        tellStartSound()
                        return true
                    }
                    setRaceModeStartSound(param2 === 'default' ? undefined : param2)
                    Text.mkP(p, 'race mode start sound: ' + getRaceModeStartSound())
                    return true

                case 'levelStartTimer':
                    if (nbParam === 1) {
                        Text.mkP(p, levelStartTimerText())
                        return true
                    }
                    if (param2 === 'default') {
                        setRaceModeLevelStartTimer(undefined)
                    } else if (!IsPositiveInteger(param2) || !setRaceModeLevelStartTimer(S2I(param2))) {
                        Text.erP(
                            p,
                            'the level start timer must be a whole number of seconds from 0 to ' +
                                I2S(RACE_MAX_LEVEL_START_TIMER)
                        )
                        return true
                    }
                    Text.mkP(p, 'race mode level start timer: ' + I2S(getRaceModeLevelStartTimer()) + ' s')
                    return true

                case 'autoreviveDelay':
                    if (nbParam === 1) {
                        tellAutoreviveDelay()
                        return true
                    }
                    if (param2 !== 'default' && !(S2R(param2) > 0 || param2 === '0')) {
                        return USAGE
                    }
                    setRaceModeAutoreviveDelay(param2 === 'default' ? undefined : S2R(param2))
                    Text.mkP(p, 'race mode autorevive delay: ' + R2S(getRaceModeAutoreviveDelay()) + ' s')
                    return true
            }

            if (skillSettings[param1]) {
                if (nbParam === 1) {
                    tellSkillSetting(param1)
                    return true
                }
                return setSkillSetting(param1, param2)
            }

            return USAGE
        },
    })

    //-setGameConstant(setgc) [<constant> [<value>|default]]   --> the constants of the game (saved by -smic)
    registerCommand({
        name: 'setGameConstant',
        alias: ['setgc'],
        group,
        argDescription: '[<constant> [<value>|default]]',
        description:
            'The constants of the game. Without a param, tells every constant. With a constant alone, tells its value and what it does. "default" gives a constant back to the engine\'s own',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            const p = escaper.getPlayer()

            if (nbParam === 0) {
                displayPaginated(
                    p,
                    'Game constants',
                    GAME_CONSTANT_NAMES.map(name => gameConstantText(name))
                )
                return true
            }

            if (nbParam > 2) {
                return USAGE
            }

            const name = findGameConstantName(param1)

            if (!name) {
                Text.erP(p, 'unknown game constant "' + param1 + '"')
                return true
            }

            if (nbParam === 1) {
                Text.mkP(p, gameConstantText(name))
                Text.P(p, gameConstantDescriptionText(name))
                return true
            }

            if (!setGameConstantFromText(name, param2)) {
                return USAGE
            }

            Text.mkP(p, gameConstantText(name))
            return true
        },
    })

    //-enableCoop <boolean>   --> coop or solo from now on, for this game only (not saved by -smic)
    registerCommand({
        name: 'enableCoop',
        alias: [],
        group,
        argDescription: '<boolean>',
        description: 'Coop mode (true) or solo mode (false) from now on, for this game only: not saved by -smic',
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam !== 1 || !IsBoolString(param1)) {
                Text.erP(escaper.getPlayer(), 'one boolean param for this command')
                return true
            }
            setCoopModeActive(S2B(param1))
            return true
        },
    })

    //-reinitTerrains(rit)   --> rekinds of terrain
    registerCommand({
        name: 'reinitTerrains',
        alias: ['rit'],
        group,
        argDescription: '',
        description: 'ReinitTerrains(<nb>): reinitializes terrains type with <nb> terrains',
        cb: ({ noParam }) => {
            if (noParam) {
                ReinitTerrains.ReinitTerrains()
            }
            return true
        },
    })

    //-reinitTerrainsPosition(ritp)   --> rethe terrain on the map
    registerCommand({
        name: 'reinitTerrainsPosition',
        alias: ['ritp'],
        group,
        argDescription: '',
        description: 'Reinitializes the terrain on the map as it was at start of the game, and its minimap',
        cb: ({ noParam }, escaper) => {
            if (!noParam) {
                return USAGE
            }
            ReinitTerrainsPositions.ReinitTerrainsPosition()
            resetMinimap()
            Text.mkP(escaper.getPlayer(), 'terrain of the map back as it was at the start of the game')
            return true
        },
    })

    //-favouriteMinimap [warcraft|mec]
    registerCommand({
        name: 'favouriteMinimap',
        alias: [],
        group,
        argDescription: '[warcraft|mec]',
        description:
            'The minimap shown when no terrain save shows its own: warcraft (the default), the war3mapMap.blp of the map; mec, the mec-generated-minimap.blp mec-smic-loader made. Without a value, tells the current one. Persistent between "smiced" games.',
        cb: ({ noParam, nbParam, param1 }, escaper) => {
            if (noParam) {
                Text.P(escaper.getPlayer(), 'favourite minimap: ' + getFavouriteMinimap())
                return true
            }
            const minimap = param1.toLowerCase()
            if (nbParam !== 1 || (minimap !== 'warcraft' && minimap !== 'mec')) {
                return USAGE
            }
            setFavouriteMinimap(minimap)
            Text.mkP(escaper.getPlayer(), 'favourite minimap: ' + minimap)
            return true
        },
    })

    //-control(cl) <Pcolor1>|all(a) [<Pcolor2>]   --> gives the control of a hero to player <Pcolor2>
    registerCommand({
        name: 'control',
        alias: ['cl'],
        group,
        argDescription: '<Pcolor1>|all(a) [<Pcolor2>]',
        description: 'Gives the control of a hero to player <Pcolor2>',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (!(nbParam === 1 || nbParam === 2)) {
                return USAGE
            }

            let escaper2: Escaper | null

            if (nbParam === 2) {
                if (!isPlayerId(param2)) {
                    Text.erP(escaper.getPlayer(), 'param2 should be a player color')
                    return true
                }
                escaper2 = getUdgEscapers().get(resolvePlayerId(param2))
                if (escaper2 === null) {
                    Text.erP(escaper.getPlayer(), 'escaper ' + param2 + " doesn't exist")
                    return true
                }
            } else {
                escaper2 = escaper
            }
            if (param1 === 'all' || param1 === 'a') {
                let i = 0
                while (true) {
                    if (i >= Constants.NB_ESCAPERS) break
                    if (getUdgEscapers().get(i) !== null) {
                        getUdgEscapers().get(i)?.giveHeroControl(escaper2)
                    }
                    i = i + 1
                }
                if (escaper === escaper2) {
                    Text.P(escaper.getPlayer(), 'all heroes are now yours')
                } else {
                    Text.P(escaper.getPlayer(), 'all heroes are now to player ' + param2)
                }
                return true
            }
            if (isPlayerId(param1)) {
                let n = resolvePlayerId(param1)
                if (getUdgEscapers().get(n) !== null) {
                    getUdgEscapers().get(n)?.giveHeroControl(escaper2)
                    GetMirrorEscaper(getUdgEscapers().get(n))?.giveHeroControl(escaper2)
                } else {
                    Text.erP(escaper.getPlayer(), 'escaper ' + param1 + " doesn't exist")
                    return true
                }
                if (escaper === escaper2) {
                    Text.P(escaper.getPlayer(), 'hero of player ' + param1 + ' is now yours')
                } else {
                    Text.P(escaper.getPlayer(), 'hero of player ' + param1 + ' is now to player ' + param2)
                }
            }
            return true
        },
    })

    //-resetOwners(ro)   --> gives back the control of heroes to their owner
    registerCommand({
        name: 'resetOwners',
        alias: ['ro'],
        group,
        argDescription: '',
        description: 'Gives back the control of heroes to their owner',
        cb: ({ noParam }, escaper) => {
            if (noParam) {
                let i = 0
                while (true) {
                    if (i >= Constants.NB_ESCAPERS) break
                    if (getUdgEscapers().get(i) !== null) {
                        getUdgEscapers().get(i)?.resetOwner()
                    }
                    i = i + 1
                }
                Text.P(escaper.getPlayer(), 'all heroes are now to their owners')
            }
            return true
        },
    })

    //-setlives(setl) [<nbLives>]
    registerCommand({
        name: 'setlives',
        alias: ['setl'],
        group,
        argDescription: '[<nbLives>]',
        description: 'Sets the number of lives. Without a number, tells it',
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam === 0) {
                Text.P(escaper.getPlayer(), 'lives: ' + I2S(ServiceManager.getService('Lives').get()))
                return true
            }
            if (!(nbParam === 1 && IsPositiveInteger(param1))) {
                return USAGE
            }
            ServiceManager.getService('Lives').setNb(S2I(param1))
            return true
        },
    })

    //-teleport(t) <boolean status>   --> enable or disable teleport trigger
    registerCommand({
        name: 'teleport',
        alias: ['t'],
        group,
        argDescription: '<boolean status>',
        description: 'Enables or disables teleport trigger',
        cb: ({ nbParam, param1 }, escaper) => {
            if (!(nbParam === 1)) {
                return USAGE
            }
            if (!IsBoolString(param1)) {
                Text.erP(escaper.getPlayer(), 'param1 should be a boolean or a real')
                return true
            }

            const hero = escaper.getHero()
            if (hero) {
                if (S2B(param1)) {
                    ActivateTeleport(hero, false)
                    Text.P(escaper.getPlayer(), 'teleport on')
                } else {
                    DisableTeleport(hero)
                    Text.P(escaper.getPlayer(), 'teleport off')
                }
            }
            return true
        },
    })

    //-redRights(redr) <boolean status>
    registerCommand({
        name: 'redRights',
        alias: ['redr'],
        group,
        argDescription: '<boolean status>',
        description: 'Enables or disables red rights',
        cb: ({ nbParam, param1 }, escaper) => {
            if (!(nbParam === 1 && IsBoolString(param1))) {
                return USAGE
            }
            Globals.udg_areRedRightsOn = S2B(param1)
            if (S2B(param1)) {
                Text.P(escaper.getPlayer(), 'red rights on')
            } else {
                Text.P(escaper.getPlayer(), 'red rights off')
            }
            return true
        },
    })

    //-autorevive(ar) [<boolean status> [<Pcolor>|all(a)]]
    registerCommand({
        name: 'autorevive',
        alias: ['ar'],
        group,
        argDescription: '<boolean status> [<Pcolor>|all(a)]',
        description: 'Enables or disables autorevive',
        cb: ({ noParam, nbParam, param1, param2 }, escaper) => {
            if (noParam) {
                escaper.setHasAutorevive(true)
                Text.P(escaper.getPlayer(), 'you have now autorevive to on')
                return true
            }
            if (!IsBoolString(param1)) {
                Text.erP(escaper.getPlayer(), 'param1 should be a boolean')
                return true
            }
            let b = S2B(param1)
            if (nbParam === 1) {
                escaper.setHasAutorevive(b)
                if (b) {
                    Text.P(escaper.getPlayer(), 'you have now autorevive to on')
                } else {
                    Text.P(escaper.getPlayer(), 'you have now autorevive to off')
                }
                return true
            }
            if (!(nbParam === 2)) {
                Text.erP(escaper.getPlayer(), 'no more than 2 params allowed for this command')
                return true
            }
            if (param2 === 'all' || param2 === 'a') {
                let i = 0
                while (true) {
                    if (i >= Constants.NB_ESCAPERS) break
                    if (getUdgEscapers().get(i) !== null) {
                        getUdgEscapers().get(i)?.setHasAutorevive(b)
                    }
                    i = i + 1
                }
                if (b) {
                    Text.P(escaper.getPlayer(), 'autorevive to on for all')
                } else {
                    Text.P(escaper.getPlayer(), 'autorevive to off for all')
                }
                return true
            }
            if (isPlayerId(param2)) {
                let n = resolvePlayerId(param2)
                if (getUdgEscapers().get(n) !== null) {
                    getUdgEscapers().get(n)?.setHasAutorevive(b)
                    if (b) {
                        Text.P(escaper.getPlayer(), 'autorevive to on for player ' + param2)
                    } else {
                        Text.P(escaper.getPlayer(), 'autorevive to off for player ' + param2)
                    }
                } else {
                    Text.erP(escaper.getPlayer(), 'escaper ' + param2 + " doesn't exist")
                }
            } else {
                Text.erP(escaper.getPlayer(), 'param2 should be a player color or "all"')
            }
            return true
        },
    })

    //-createHero(crh) [<Pcolor>|all(a)]
    registerCommand({
        name: 'createHero',
        alias: ['crh'],
        group,
        argDescription: '<Pcolor>|all(a)',
        description: 'Creates a hero for the player',
        cb: ({ noParam, nbParam, param1 }, escaper) => {
            if (noParam) {
                if (!escaper.createHeroAtStart()) {
                    Text.erP(escaper.getPlayer(), 'You already have a hero !')
                }

                getUdgLevels().deactivateEmptyLevels()
                return true
            }
            if (!(nbParam === 1)) {
                Text.erP(escaper.getPlayer(), 'no more than one param allowed for this command')
                return true
            }
            if (param1 === 'all' || param1 === 'a') {
                let i = 0
                while (true) {
                    if (i >= Constants.NB_ESCAPERS) break
                    if (getUdgEscapers().get(i) == null) {
                        getUdgEscapers().newAt(i)
                        if (udg_doubleHeroesEnabled) {
                            getUdgEscapers().newAt(i + Constants.NB_PLAYERS_MAX)
                        }
                    }
                    getUdgEscapers().get(i)?.createHeroAtStart()
                    if (udg_doubleHeroesEnabled) {
                        getUdgEscapers()
                            .get(i + Constants.NB_PLAYERS_MAX)
                            ?.createHeroAtStart()
                    }
                    i = i + 1
                }

                getUdgLevels().deactivateEmptyLevels()
                return true
            }
            if (isPlayerId(param1)) {
                let n = resolvePlayerId(param1)
                if (getUdgEscapers().get(n) == null) {
                    getUdgEscapers().newAt(n)
                    if (udg_doubleHeroesEnabled) {
                        getUdgEscapers().newAt(n + Constants.NB_PLAYERS_MAX)
                    }
                }
                if (!getUdgEscapers().get(n)?.createHeroAtStart()) {
                    Text.erP(escaper.getPlayer(), 'this player already has a hero')
                }
                if (udg_doubleHeroesEnabled) {
                    getUdgEscapers()
                        .get(n + Constants.NB_PLAYERS_MAX)
                        ?.createHeroAtStart()
                }

                getUdgLevels().deactivateEmptyLevels()
            }

            return true
        },
    })

    //-deleteHero(delh) [<Pcolor>|all(a)]
    registerCommand({
        name: 'deleteHero',
        alias: ['delh'],
        group,
        argDescription: '<Pcolor>|all(a)',
        description: 'Deletes a hero for the player',
        cb: ({ noParam, nbParam, param1 }, escaper) => {
            if (noParam) {
                escaper.removeHero()
                getUdgLevels().deactivateEmptyLevels()
                return true
            }

            if (!(nbParam === 1)) {
                Text.erP(escaper.getPlayer(), 'no more than one param allowed for this command')
                return true
            }

            if (param1 === 'all' || param1 === 'a') {
                let i = 0
                while (i < Constants.NB_ESCAPERS) {
                    if (
                        getUdgEscapers().get(i) != null &&
                        getUdgEscapers().get(i) != escaper &&
                        !getUdgEscapers().get(i)?.isEscaperSecondary()
                    ) {
                        if (IsEscaperInGame(i)) {
                            getUdgEscapers().get(i)?.removeHero()
                        } else {
                            getUdgEscapers().destroyEscaper(i)
                        }
                    }
                    i = i + 1
                }

                getUdgLevels().deactivateEmptyLevels()
                return true
            }

            if (isPlayerId(param1)) {
                let n = resolvePlayerId(param1)
                if (getUdgEscapers().get(n) != null) {
                    if (IsEscaperInGame(n)) {
                        getUdgEscapers().get(n)?.removeHero()
                    } else {
                        getUdgEscapers().destroyEscaper(n)
                    }
                } else {
                    Text.erP(escaper.getPlayer(), 'escaper ' + param1 + " doesn't exist")
                }

                getUdgLevels().deactivateEmptyLevels()
            } else {
                Text.erP(escaper.getPlayer(), 'param1 should be a player color or "all"')
            }
            return true
        },
    })

    //-canCheat(cc) <Pcolor>|all(a) [<boolean status>]
    registerCommand({
        name: 'canCheat',
        alias: ['cc'],
        group,
        argDescription: '<Pcolor>|all(a) [<boolean status>]',
        description: 'Sets the canCheat status for the player',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (!(nbParam === 1 || nbParam === 2)) {
                Text.erP(escaper.getPlayer(), 'one or two params for this command')
                return true
            }

            let b = false

            if (nbParam === 2) {
                if (IsBoolString(param2)) {
                    b = S2B(param2)
                } else {
                    Text.erP(escaper.getPlayer(), 'param2 must be a boolean')
                    return true
                }
            } else {
                b = true
            }
            if (param1 === 'all' || param1 === 'a') {
                let i = 0
                while (true) {
                    if (i >= Constants.NB_ESCAPERS) break
                    if (getUdgEscapers().get(i) != null && getUdgEscapers().get(i) != escaper) {
                        if (!getUdgEscapers().get(i)?.isMaximaxou()) {
                            getUdgEscapers().get(i)?.setCanCheat(b)
                        }
                    }
                    i = i + 1
                }
                if (b) {
                    Text.P(escaper.getPlayer(), 'all players can now cheat and make')
                } else {
                    Text.P(escaper.getPlayer(), "all players who haven't Maximaxou rights can't cheat or make anymore")
                }
                return true
            }
            if (isPlayerId(param1)) {
                let n = resolvePlayerId(param1)
                if (getUdgEscapers().get(n) != null) {
                    if (getUdgEscapers().get(n) != escaper) {
                        if (!getUdgEscapers().get(n)?.isMaximaxou()) {
                            getUdgEscapers().get(n)?.setCanCheat(b)
                            if (b) {
                                Text.P(escaper.getPlayer(), 'player ' + param1 + ' can now cheat and make')
                            } else {
                                Text.P(escaper.getPlayer(), 'player ' + param1 + ' no longer can cheat and make')
                            }
                        } else {
                            Text.erP(
                                escaper.getPlayer(),
                                "you can't change rights of player " + param1 + ', he has Maximaxou rights like you'
                            )
                        }
                    } else {
                        Text.erP(escaper.getPlayer(), "you can't change your own rights")
                    }
                } else {
                    Text.erP(escaper.getPlayer(), 'escaper ' + param1 + " doesn't exist")
                }
            } else {
                Text.erP(escaper.getPlayer(), 'param1 must be a player color or "all"')
            }
            return true
        },
    })

    //-setAfkTime(setafkt) [<time>]
    registerCommand({
        name: 'setAfkTime',
        alias: ['setafkt'],
        group,
        argDescription: '[<time>]',
        description: 'Sets the afk time. Without a time, tells it',
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam === 0) {
                Text.P(escaper.getPlayer(), 'afk time: ' + R2S(AfkMode.timeMinAfk))
                return true
            }
            if (nbParam !== 1 || S2I(param1) <= 0) {
                return USAGE
            }
            AfkMode.timeMinAfk = S2R(param1)
            Text.P(escaper.getPlayer(), 'afk time to ' + param1)
            return true
        },
    })

    //-setAutoreviveDelay(setard) [<time>]   --> maximum 15 seconds
    registerCommand({
        name: 'setAutoreviveDelay',
        alias: ['setard'],
        group,
        argDescription: '[<time>]',
        description: 'Sets the autorevive delay, maximum 15 seconds. Without a time, tells it',
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam === 0) {
                Text.P(escaper.getPlayer(), 'autorevive delay: ' + R2S(globals.autoreviveDelay ?? 0) + ' s')
                return true
            }
            if (!(nbParam === 1 && (S2R(param1) > 0 || param1 === '0') && S2R(param1) <= 15)) {
                return USAGE
            }
            let x = S2R(param1)
            globals.autoreviveDelay = x
            if (x > 1) {
                Text.P(escaper.getPlayer(), 'autorevive delay to ' + R2S(x) + ' seconds')
            } else {
                Text.P(escaper.getPlayer(), 'autorevive delay to ' + R2S(x) + ' second')
            }
            return true
        },
    })

    //-saveMapInCache(smic)
    registerCommand({
        name: 'saveMapInCache',
        alias: ['smic'],
        group,
        argDescription: '[<outputFilename> [withoutTerrain|wt]]',
        description:
            'Saves the map in cache for usage with mec-smic-loader. If you specify "withoutTerrain" as second parameter, the data will be lighter but the terrain changes made in the game (terrain types, terrain heights) are not saved: mec-smic-loader keeps the terrain of the map as it is.',
        cb: ({ noParam, param1, param2, nbParam }, escaper) => {
            if (nbParam > 2) {
                return USAGE
            }

            let withTerrain = true
            if (nbParam === 2) {
                if (param2 !== 'withoutTerrain' && param2 !== 'wt') {
                    return USAGE
                }
                withTerrain = false
            }

            if (noParam) {
                SaveMapInCache.smic(escaper.getPlayer(), withTerrain)
            } else {
                SaveMapInCache.smic(escaper.getPlayer(), withTerrain, `MEC/mec-smic-data-custom_${param1}.txt`)
            }
            return true
        },
    })

    //-autoSaveMapInCache(autosmic) <name> <period> <lastSavesToKeep> | off
    registerCommand({
        name: 'autoSaveMapInCache',
        alias: ['autosmic'],
        group,
        argDescription: '<name> <period> <lastSavesToKeep> | off',
        description:
            'Saves the map in cache every period seconds (10 at least), as -smic <name> does, into the files <name>-autosave-1 up to <name>-autosave-<lastSavesToKeep>, then from 1 again over the oldest one. Only tells each save is done. off stops it.',
        cb: ({ nbParam, param1, param2, param3 }, escaper) => {
            const p = escaper.getPlayer()

            if (nbParam === 1 && param1 === 'off') {
                if (stopAutoSmic(p)) {
                    Text.mkP(p, 'autosmic stopped')
                } else {
                    Text.erP(p, 'autosmic is not on')
                }
                return true
            }

            if (nbParam !== 3) {
                return USAGE
            }

            const period = S2R(param2)
            if (period < AUTO_SMIC_MIN_PERIOD) {
                Text.erP(p, `wrong period "${param2}": it has to be at least ${AUTO_SMIC_MIN_PERIOD} seconds`)
                return true
            }

            if (!IsPositiveInteger(param3) || S2I(param3) < 1) {
                Text.erP(p, `wrong number of saves to keep "${param3}": it has to be a whole number, at least 1`)
                return true
            }

            const savesToKeep = S2I(param3)
            startAutoSmic(p, param1, period, savesToKeep)
            Text.mkP(
                p,
                `autosmic every ${R2S(period)} s into "${param1}-autosave-1" up to "${param1}-autosave-${savesToKeep}"`
            )
            return true
        },
    })

    //-loadMapFromCache(lmfc)
    registerCommand({
        name: 'loadMapFromCache',
        alias: ['lmfc'],
        group,
        argDescription: '[<smicName>]',
        description:
            'Loads the specified map from cache created with -smic. If no parameter, loads the last cache saved during this game.',
        cb: ({ noParam, nbParam, param1 }, escaper) => {
            if (nbParam > 1) {
                return USAGE
            }

            if (noParam && SaveMapInCache.lastSaveFile === '') {
                Text.erP(escaper.getPlayer(), 'First use -smic in this game, or specify a smicName')
                return true
            }

            Text.A('Loading map from cache...')
            SaveLoad.readFile(
                noParam ? SaveMapInCache.lastSaveFile : `MEC/mec-smic-data-custom_${param1}.txt`,
                Natives.UGetTriggerPlayer(),
                data => {
                    const gameData = (jsonDecode(data) as any).gameData

                    MEC_core_API.setGameData(jsonEncode(gameData), false)
                    Text.A('Loading map from cache done.')
                },
                false
            )

            return true
        },
    })

    //-removeTerrain(remt) <terrainLabel>
    registerCommand({
        name: 'removeTerrain',
        alias: ['remt'],
        group,
        argDescription: '<terrainLabel>',
        description: 'Removes a terrain from the map',
        cb: ({ nbParam, param1 }, escaper) => {
            if (!(nbParam === 1)) {
                return USAGE
            }
            if (getUdgTerrainTypes().remove(param1)) {
                Text.mkP(escaper.getPlayer(), 'Terrain removed')
            } else {
                Text.erP(escaper.getPlayer(), 'Unknown terrain')
            }
            return true
        },
    })

    //-removeMonster(remm) <monsterLabel> [--force]
    registerCommand({
        name: 'removeMonster',
        alias: ['remm'],
        group,
        argDescription: '<monsterLabel> [--force]',
        description:
            'Removes a monster type from the map. --force also removes every monster and monster spawn of that type, in every level',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam < 1 || nbParam > 2 || (nbParam === 2 && param2 !== FORCE_FLAG)) {
                return USAGE
            }
            const monsterType = getUdgMonsterTypes().getByLabel(param1)
            if (!monsterType) {
                Text.erP(escaper.getPlayer(), 'unknown monster type')
                return true
            }

            // getMonsterType() is what the removal goes by, so casters shooting from this type count too
            const monsters = countInLevels(level => level.monsters.countMonstersOfType(monsterType))
            const spawns = countInLevels(level => level.monsterSpawns.countOfMonsterType(monsterType))
            const usage = countInLevels(
                level =>
                    level.monsters.countMonstersOfType(monsterType) +
                    level.monsterSpawns.countOfMonsterType(monsterType)
            )
            const removed = I2S(monsters.count) + ' monsters and ' + I2S(spawns.count) + ' monster spawns'

            if (usage.count > 0 && nbParam !== 2) {
                Text.erP(
                    escaper.getPlayer(),
                    'monster type "' +
                        param1 +
                        '" is used by ' +
                        removed +
                        ' in ' +
                        usage.levels +
                        ' - add ' +
                        FORCE_FLAG +
                        ' to remove it and them'
                )
                return true
            }

            getUdgMonsterTypes().remove(param1)
            Text.mkP(escaper.getPlayer(), 'monster type removed, with ' + removed)
            return true
        },
    })

    //-removeLastLevel(remll)
    registerCommand({
        name: 'removeLastLevel',
        alias: ['remll'],
        group,
        argDescription: '',
        description: 'Removes the last level from the map',
        cb: ({ noParam }, escaper) => {
            if (noParam) {
                if (getUdgLevels().destroyLastLevel()) {
                    Text.mkP(
                        escaper.getPlayer(),
                        'level number ' + I2S(getUdgLevels().getLastLevelId() + 1) + ' destroyed'
                    )
                } else {
                    Text.erP(escaper.getPlayer(), 'impossible to destroy the first level')
                }
            }
            return true
        },
    })

    //-removeCaster(remc) <casterLabel> [--force]
    registerCommand({
        name: 'removeCaster',
        alias: ['remc'],
        group,
        argDescription: '<casterLabel> [--force]',
        description:
            'Removes a caster type from the map. --force also removes every caster of that type, in every level',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam < 1 || nbParam > 2 || (nbParam === 2 && param2 !== FORCE_FLAG)) {
                return USAGE
            }
            //checkParam 1
            const casterType = getUdgCasterTypes().getByLabel(param1)
            if (!casterType) {
                Text.erP(escaper.getPlayer(), 'unknown caster type "' + param1 + '"')
                return true
            }

            const usage = countInLevels(level => level.monsters.countCastersOfType(casterType))
            if (usage.count > 0 && nbParam !== 2) {
                Text.erP(
                    escaper.getPlayer(),
                    'caster type "' +
                        param1 +
                        '" is used by ' +
                        I2S(usage.count) +
                        ' casters in ' +
                        usage.levels +
                        ' - add ' +
                        FORCE_FLAG +
                        ' to remove it and those casters'
                )
                return true
            }

            //apply command
            getUdgCasterTypes().remove(param1)
            Text.mkP(escaper.getPlayer(), 'caster type removed, with ' + I2S(usage.count) + ' casters')
            return true
        },
    })

    //-setTerrainsOrder(setto) [<terrainLabels>]
    registerCommand({
        name: 'setTerrainsOrder',
        alias: ['setto'],
        group,
        argDescription: '[<terrainLabels>]',
        description: 'Sets the order of the terrains. Without parameter, displays the current order',
        cb: ({ cmd, noParam }, escaper) => {
            if (noParam) {
                Text.mkP(escaper.getPlayer(), 'terrains order: ' + getUdgTerrainTypes().getOrderStr())
                return true
            }
            if (getUdgTerrainTypes().setOrder(cmd)) {
                Text.mkP(escaper.getPlayer(), 'terrains order set')
            } else {
                Text.erP(
                    escaper.getPlayer(),
                    "couldn't terrains order. Usage : put all the terrain types as parameters, once each"
                )
            }
            return true
        },
    })

    //-setTerrainCliffClass(settcc) <terrainLabel> [<cliffClass>]
    registerCommand({
        name: 'setTerrainCliffClass',
        alias: ['settcc'],
        group,
        argDescription: '<terrainLabel> [<cliffClass>]',
        description: 'Sets the cliff class of a terrain. Without a cliff class, tells it',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1) {
                return tellValue(
                    escaper,
                    getUdgTerrainTypes().getByLabel(param1),
                    'unknown terrain',
                    tt => 'cliff class: ' + I2S(tt.getCliffClassId())
                )
            }
            if (nbParam !== 2) {
                return USAGE
            }
            //checkParam 1
            let b = getUdgTerrainTypes().getByLabel(param1) != null
            if (!b) {
                Text.erP(escaper.getPlayer(), 'unknown terrain')
                return true
            }
            //checkParam 2
            if (param2 !== '1' && param2 !== '2') {
                Text.erP(escaper.getPlayer(), 'cliff class must be 1 or 2')
            }
            //apply command
            getUdgTerrainTypes().getByLabel(param1)?.setCliffClassId(S2I(param2))
            Text.mkP(escaper.getPlayer(), 'cliff class changed to ' + param2)
            return true
        },
    })

    //-setMainTile[<tileset>]
    registerCommand({
        name: 'setMainTileset',
        alias: [],
        group,
        argDescription: '[<tileset>]',
        description:
            'Sets the main tileset mec-smic-loader writes in the map, which decides its lighting; auto: the one of the MEC base map (Ashenvale). Persistent between "smiced" games. Without a tileset, tells it.',
        cb: ({ nbParam, param1 }, escaper) => {
            if (nbParam === 0) {
                Text.mkP(escaper.getPlayer(), 'main tileset: ' + getUdgTerrainTypes().getMainTileset())
                return true
            }
            if (nbParam > 1) {
                return USAGE
            }
            if (getUdgTerrainTypes().setMainTileset(param1)) {
                Text.mkP(escaper.getPlayer(), 'main tilechanged')
            } else {
                Text.P(
                    escaper.getPlayer(),
                    'available tilesets : ' +
                        Text.MAKE_TEXT_COLORCODE +
                        'auto|r ; ' +
                        Text.MAKE_TEXT_COLORCODE +
                        'A|r = Ashenvale ; ' +
                        Text.MAKE_TEXT_COLORCODE +
                        'B|r = Barrens ; ' +
                        Text.MAKE_TEXT_COLORCODE +
                        'C|r = Felwood ; ' +
                        Text.MAKE_TEXT_COLORCODE +
                        'D|r = Dungeon ; ' +
                        Text.MAKE_TEXT_COLORCODE +
                        'F|r = Lordaeron Fall ; ' +
                        Text.MAKE_TEXT_COLORCODE +
                        'G|r = Underground ; ' +
                        Text.MAKE_TEXT_COLORCODE +
                        'L|r = Lordaeron Summer ; ' +
                        Text.MAKE_TEXT_COLORCODE +
                        'N|r = Northrend ; ' +
                        Text.MAKE_TEXT_COLORCODE +
                        'Q|r = Village Fall ; ' +
                        Text.MAKE_TEXT_COLORCODE +
                        'V|r = Village ; ' +
                        Text.MAKE_TEXT_COLORCODE +
                        'W|r = Lordaeron Winter ; ' +
                        Text.MAKE_TEXT_COLORCODE +
                        'X|r = Dalaran ; ' +
                        Text.MAKE_TEXT_COLORCODE +
                        'Y|r = Cityscape ; ' +
                        Text.MAKE_TEXT_COLORCODE +
                        'Z|r = Sunken Ruins ; ' +
                        Text.MAKE_TEXT_COLORCODE +
                        'I|r = Icecrown ; ' +
                        Text.MAKE_TEXT_COLORCODE +
                        'J|r = Dalaran Ruins ; ' +
                        Text.MAKE_TEXT_COLORCODE +
                        'O|r = Outland ; ' +
                        Text.MAKE_TEXT_COLORCODE +
                        'K|r = Black Citadel'
                )
            }
            return true
        },
    })

    //-logs
    registerCommand({
        name: 'logs',
        alias: [],
        group,
        argDescription: '',
        description: '',
        cb: ({ noParam }) => {
            if (noParam) {
                flushLogs()
            }

            return true
        },
    })

    //-clickWhereYouAre
    registerCommand({
        name: 'clickWhereYouAre',
        alias: ['cwya'],
        group,
        argDescription: '[<boolean status> [<Pcolor>|all(a)]]',
        description: 'Toggles or sets click where you are feature',
        cb: ({ noParam, nbParam, param1, param2 }, escaper) => {
            if (noParam) {
                // Toggle for self
                const currentState = escaper.tClickWhereYouAre !== null
                escaper.enableClickWhereYouAre(!currentState)
                if (!currentState) {
                    Text.P(escaper.getPlayer(), 'you now turn')
                } else {
                    Text.P(escaper.getPlayer(), 'you stop turn')
                }
                return true
            }

            if (!(nbParam === 1 || nbParam === 2)) {
                Text.erP(escaper.getPlayer(), 'zero, one or two params for this command')
                return true
            }

            let b = false

            if (nbParam === 2) {
                if (IsBoolString(param1)) {
                    b = S2B(param1)
                } else {
                    Text.erP(escaper.getPlayer(), 'param1 must be a boolean')
                    return true
                }
            } else if (nbParam === 1) {
                if (IsBoolString(param1)) {
                    // Single boolean param applies to self
                    b = S2B(param1)
                    escaper.enableClickWhereYouAre(b)
                    if (b) {
                        Text.P(escaper.getPlayer(), 'you now turn')
                    } else {
                        Text.P(escaper.getPlayer(), 'you stop turn')
                    }
                    return true
                } else {
                    Text.erP(escaper.getPlayer(), 'param1 must be a boolean')
                    return true
                }
            }

            if (param2 === 'all' || param2 === 'a') {
                let i = 0
                while (true) {
                    if (i >= Constants.NB_ESCAPERS) break
                    getUdgEscapers().get(i)?.enableClickWhereYouAre(b)
                    i = i + 1
                }
                if (b) {
                    Text.P(escaper.getPlayer(), 'all players now turn')
                } else {
                    Text.P(escaper.getPlayer(), 'all players stop turn')
                }
                return true
            }
            if (isPlayerId(param2)) {
                let n = resolvePlayerId(param2)
                if (getUdgEscapers().get(n) != null) {
                    getUdgEscapers().get(n)?.enableClickWhereYouAre(b)
                    if (b) {
                        Text.P(escaper.getPlayer(), 'player ' + param2 + ' now turn')
                    } else {
                        Text.P(escaper.getPlayer(), 'player ' + param2 + ' no longer turn')
                    }
                } else {
                    Text.erP(escaper.getPlayer(), 'escaper ' + param2 + " doesn't exist")
                }
            } else {
                Text.erP(escaper.getPlayer(), 'param2 must be a player color or "all"')
            }
            return true
        },
    })

    //-reinitProgressionMap
    registerCommand({
        name: 'reinitProgressionMap',
        alias: ['reinitpm'],
        group,
        argDescription: '',
        description: 'Computes again the progression of the levels being played',
        cb: (_, escaper) => {
            Text.P(escaper.getPlayer(), 'Reinitializing progression map')
            progressionUtils.init()

            Text.P(escaper.getPlayer(), 'Done')
            return true
        },
    })

    //-createDebugMecRegion(crdebmr)
    registerCommand({
        name: 'createDebugMecRegion',
        alias: ['crdebmr'],
        group,
        argDescription: '[<mode> [<directionForHorizontal>]]',
        description:
            'Mode can be "horizRect", "rect", "parallelogram", "trapeze", "circle" or "line" (defaults to "horizRect"). Direction for horizRect can be "up", "down", "left" or "right" (defaults to "up")',
        cb: ({ param1, param2, nbParam }, escaper) => {
            if (nbParam > 2) {
                return USAGE
            }

            let mode: MakeMECRegionMode = 'horizRect'
            if (nbParam >= 1) {
                if (
                    param1 === 'horizRect' ||
                    param1 === 'rect' ||
                    param1 === 'circle' ||
                    param1 === 'line' ||
                    param1 == 'parallelogram' ||
                    param1 == 'trapeze'
                ) {
                    mode = param1
                } else {
                    return USAGE
                }
            }

            let directionForHorizontal: HorizontalRegionDirection = 'up'
            if (nbParam === 2) {
                if (!['up', 'down', 'left', 'right'].includes(param2)) {
                    return USAGE
                } else {
                    directionForHorizontal = param2 as HorizontalRegionDirection
                }
            }

            escaper.makeCreateDebugMECRegions(mode, directionForHorizontal)

            Text.mkP(escaper.getPlayer(), 'MakeCreateDebugMECRegions enabled')
            return true
        },
    })

    //-setHeroBaseScale(sethbs) [<scale>|default]
    registerCommand({
        name: 'setHeroBaseScale',
        alias: ['sethbs'],
        group,
        argDescription: '[<scale>|default]',
        description:
            'Sets the scale of every hero, unit and effect, at once: 1 is the size of its model. A hero given a scale of its own (-scale) keeps it. "default" gives back the scale of the hero type in the editor. ' +
            'Persistent between "smiced" games. Without an argument, tells the one in use.',
        cb: ({ nbParam, param1 }, escaper) => {
            const p = escaper.getPlayer()

            if (nbParam === 0) {
                const scale = getHeroBaseScale()
                Text.mkP(
                    p,
                    'Hero base scale: ' +
                        (scale !== undefined ? R2S(scale) : '?') +
                        (globals.customHeroBaseScale === undefined ? ' (default, of the hero type)' : '')
                )
                return true
            }

            if (nbParam !== 1) {
                return USAGE
            }

            if (param1 === 'default' || param1 === 'd') {
                setHeroBaseScale(undefined)
                Text.mkP(p, 'Hero base scale back to the one of the hero type')
                return true
            }

            const scale = S2R(param1)
            if (scale <= 0) {
                Text.erP(p, 'the scale must be a real above 0')
                return true
            }

            setHeroBaseScale(scale)
            Text.mkP(p, 'Hero base scale set to ' + R2S(scale))
            return true
        },
    })

    //-setHeroModelPath(shmp) [<modelPath>]
    registerCommand({
        name: 'setHeroModelPath',
        alias: [],
        group,
        argDescription: '[<modelPath>]',
        description:
            'Sets the model the hero is drawn with while an effect stands in for its unit, during an async slide. ' +
            'Persistent between "smiced" games. Without an argument, tells the one in use.',
        cb: ({ nbParam, param1 }, escaper) => {
            const p = escaper.getPlayer()

            if (nbParam === 0) {
                Text.mkP(p, `Hero model path: ${globals.heroModelPath}`)
                return true
            }

            if (nbParam !== 1) {
                return USAGE
            }

            setHeroModelPath(param1)

            Text.mkP(p, `Hero model path set to "${param1}"`)

            return true
        },
    })

    //-desyncProbe <boolean>   --> writes, on every machine, what must be the same on all of them
    registerCommand({
        name: 'desyncProbe',
        alias: [],
        group,
        argDescription: '<boolean> [--verbose]',
        description:
            'Writes, five times a second and on every machine, values that must be the same on all of them, to ' +
            'CustomMapData/MEC/desync_probe_p<player number>.txt (the last minute, written every 4 seconds) and ' +
            'desync_probe_p<player number>_last.txt (the last 6 seconds, written at every probe, which the machine ' +
            'a desync drops still has). After a desync, every player sends both files: the first value that ' +
            'differs at the same probe tick shows what diverged. ' +
            '--verbose adds a line naming where each agent was made from, which finds the code behind a lot of ' +
            'agents made on one machine only - it reads the stack at every agent made, so it is meant for a test ' +
            'game, not for a real one.',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam < 1 || nbParam > 2 || !IsBoolString(param1)) {
                return USAGE
            }

            const isVerbose = nbParam === 2

            if (isVerbose && param2 !== '--verbose') {
                return USAGE
            }

            const isEnabled = S2B(param1)

            setDesyncProbeEnabled(isEnabled, isVerbose)
            Text.mkP(
                escaper.getPlayer(),
                isEnabled
                    ? 'Desync probe on' +
                          (isVerbose ? ' (verbose: where every agent is made from, heavy)' : '') +
                          ': every machine writes its last minute to CustomMapData/MEC/desync_probe_p<player number>.txt and its last 6 seconds to desync_probe_p<player number>_last.txt'
                    : 'Desync probe off'
            )

            return true
        },
    })

    //-measureTurn   --> measures how the native SetUnitFacing turns your hero, into CustomMapData/MEC/turn_measure.txt
    registerCommand({
        name: 'measureTurn',
        alias: [],
        group,
        argDescription: '',
        description:
            'Measures how the native SetUnitFacing turns your hero, for about 40 seconds, into CustomMapData/MEC/turn_measure.txt. ' +
            'Stand on walkable ground and give your hero no order until it is done.',
        cb: ({ noParam }, escaper) => {
            if (!noParam) {
                return USAGE
            }

            const error = startTurnMeasure(escaper)

            if (error) {
                Text.erP(escaper.getPlayer(), 'Turn measure not started: ' + error)
                return true
            }

            Text.mkP(escaper.getPlayer(), 'Turn measure started: give your hero no order until it is done')

            return true
        },
    })

    //-contactChunks [stats | audit | rebuild | tiers <chunkSize> [<chunkSize> ...]]
    registerCommand({
        name: 'contactChunks',
        alias: [],
        group,
        argDescription: '[stats | audit | auditWatch | auditUnwatch | rebuild | tiers <chunkSize> [<chunkSize> ...]]',
        description:
            "Reads or retunes the contact chunks, the index MEC's own contact check finds the monsters of a hero with. " +
            'Chunk sizes are given in units, from the finest up; a tier holding the whole map is always added on top of them.',
        cb: ({ nbParam, param1, param2, param3, param4, param5, param6, param7 }, escaper) => {
            const p = escaper.getPlayer()

            if (nbParam === 0 || param1 === 'stats') {
                if (nbParam > 1) {
                    return USAGE
                }

                for (const line of getContactChunkStats()) {
                    Text.mkP(p, line)
                }

                return true
            }

            if (param1 === 'audit') {
                if (nbParam !== 1) {
                    return USAGE
                }

                const offenders = auditContactChunks()

                if (offenders.length === 0) {
                    Text.mkP(p, 'Contact chunks audit: every registered monster stands in its own chunks.')
                    return true
                }

                Text.erP(p, `Contact chunks audit: ${offenders.length} monsters outside their chunks:`)

                for (const line of offenders) {
                    Text.erP(p, line)
                }

                return true
            }

            if (param1 === 'auditWatch' || param1 === 'auditUnwatch') {
                if (nbParam !== 1) {
                    return USAGE
                }

                const isWatching = param1 === 'auditWatch'

                if (isWatching === isContactChunksAuditWatched()) {
                    Text.erP(p, `The contact chunks audit is already ${isWatching ? 'watched' : 'unwatched'}.`)
                    return true
                }

                setContactChunksAuditWatch(isWatching)

                Text.mkP(
                    p,
                    isWatching
                        ? 'Contact chunks audited every second. Nothing is said while nothing is wrong.'
                        : 'Contact chunks no longer audited.'
                )

                return true
            }

            if (param1 === 'rebuild') {
                if (nbParam !== 1) {
                    return USAGE
                }

                rebuildContactChunks(true)
                return true
            }

            if (param1 !== 'tiers') {
                return USAGE
            }

            if (nbParam < 2) {
                Text.mkP(p, `Contact chunk tiers: ${getContactChunkTierSizes().join(', ')} units`)
                return true
            }

            const tierSizes: number[] = []

            for (const param of [param2, param3, param4, param5, param6, param7]) {
                if (param === '') {
                    break
                }

                const chunkSize = S2I(param)

                if (!IsPositiveInteger(param) || chunkSize < Constants.LARGEUR_CASE) {
                    Text.erP(p, `Wrong chunk size "${param}": at least ${Constants.LARGEUR_CASE} units expected.`)
                    return true
                }

                if (tierSizes.length > 0 && chunkSize <= tierSizes[tierSizes.length - 1]) {
                    Text.erP(p, 'The chunk sizes have to be given from the finest up.')
                    return true
                }

                tierSizes[tierSizes.length] = chunkSize
            }

            setContactChunkTierSizes(tierSizes)
            Text.mkP(p, `Contact chunk tiers set to ${tierSizes.join(', ')} units.`)

            return true
        },
    })

    //-e2e tests
    registerCommand({
        name: 'e2e',
        alias: [],
        group,
        argDescription: '[run] <testName> | ls | speed <percentage> | stop | pause | resume',
        description: 'Handles the e2e tests.',
        cb: ({ param1, param2, nbParam }, escaper) => {
            if (nbParam > 2 || nbParam === 0) {
                return USAGE
            }

            switch (param1) {
                case 'ls':
                    if (nbParam !== 1) {
                        return USAGE
                    }
                    e2e.listTests(escaper)
                    break

                case 'stop':
                    if (nbParam !== 1) {
                        return USAGE
                    }
                    e2e.stop()
                    break

                case 'speed':
                    if (nbParam !== 2) {
                        return USAGE
                    }
                    const speed = Number(param2)
                    e2e.setSpeed(speed)
                    break

                case 'pause':
                    if (nbParam !== 1) {
                        return USAGE
                    }
                    e2e.pause()
                    break

                case 'resume':
                    if (nbParam !== 1) {
                        return USAGE
                    }
                    e2e.resume()
                    break

                case 'nextStep':
                    if (nbParam !== 1) {
                        return USAGE
                    }
                    e2e.nextStep()
                    break

                case 'run':
                    if (nbParam !== 2) {
                        return USAGE
                    }
                    e2e.startTest(param2)
                    break

                default:
                    e2e.startTest(param1)
            }

            return true
        },
    })

    //-debugLongDistanceMoves
    registerCommand({
        name: 'debugLongDistanceMoves',
        alias: [],
        group,
        argDescription: '<boolean>',
        description: 'Disables all effects',
        cb: ({ param1, nbParam }, escaper) => {
            if (nbParam != 1 || !IsBoolString(param1)) {
                return USAGE
            }

            globals.debugLongDistanceMoves = S2B(param1)
            Text.mkP(escaper.getPlayer(), 'debugLongDistanceMoves set to ' + param1)

            return true
        },
    })

    //-debugMemoryGiveBacks(debmgb) <boolean> --> a table given back twice to the pool also tells the last places it was handed out and given back from
    registerCommand({
        name: 'debugMemoryGiveBacks',
        alias: ['debmemgb'],
        group,
        argDescription: '<boolean>',
        description:
            'A table given back twice to the pool also tells the last places it was handed out (out) and given ' +
            'back (back) from: a table given back by code that still had it, then handed to another owner, ' +
            'shows there. These lines also go to the log file, written at once (MEC/MEC_log.txt, as -logs). ' +
            'Reads the stack at every table handed out or given back, so it is meant for a test game, not for a ' +
            'real one.',
        cb: ({ param1, nbParam }, escaper) => {
            if (nbParam !== 1 || !IsBoolString(param1)) {
                return USAGE
            }

            MemoryHandler.setTraceGiveBacks(
                S2B(param1),
                line => log(line),
                () => flushLogs()
            )
            Text.mkP(escaper.getPlayer(), `Memory hand-outs and give-backs traced: ${S2B(param1) ? 'on' : 'off'}`)

            return true
        },
    })

    //-simulateLuaLeaks(sll) <boolean> [<tablesPerSecond>] --> makes Lua tables and lets them go at once, as code not using MemoryHandler does, to see what Warcraft III does with that garbage; tells every 5 s the time it takes
    registerCommand({
        name: 'simulateLuaLeaks',
        alias: [''],
        group,
        argDescription: '<boolean> [<tablesPerSecond>]',
        description:
            'Makes Lua tables and lets them go at once - objects, arrays, closures and strings - as code not using ' +
            `MemoryHandler does, ${DEFAULT_LEAKED_TABLES_PER_SECOND} a second by default, to see what Warcraft III ` +
            'does with that garbage. Tells every 5 s the time making them takes, the garbage collector included: ' +
            'the memory itself is read on the Warcraft III process, collectgarbage being out of reach since patch 1.32.',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam < 1 || nbParam > 2 || !IsBoolString(param1)) {
                return USAGE
            }

            if (nbParam === 2 && (!IsPositiveInteger(param2) || S2I(param2) === 0)) {
                return USAGE
            }

            if (!S2B(param1)) {
                stopLuaLeaksSimulation()
                Text.mkP(escaper.getPlayer(), 'Lua leaks simulation off')
                return true
            }

            const tablesPerSecond = nbParam === 2 ? S2I(param2) : DEFAULT_LEAKED_TABLES_PER_SECOND
            startLuaLeaksSimulation(tablesPerSecond)
            Text.mkP(escaper.getPlayer(), `Lua leaks simulation on: ${tablesPerSecond} tables a second`)

            return true
        },
    })

    //-debugWaypointWatchBench(debwwb) <count> <boolean> --> count hidden units cross the map, watched by the waypoint system of the long distance moves if the boolean is true, standing still if false; tells every 5 s the time the region watch takes; 0 removes them
    registerCommand({
        name: 'debugWaypointWatchBench',
        alias: ['debwwb'],
        group,
        argDescription: '<count> <boolean>',
        description:
            'count hidden units cross the map, watched by the waypoint system of the long distance moves if the boolean is true, standing still if false; tells every 5 s the time the region watch takes; 0 removes them',
        cb: ({ nbParam, param1, param2 }, escaper) => {
            if (nbParam === 1 && param1 === '0') {
                stopWaypointWatchBench()
                Text.mkP(escaper.getPlayer(), 'waypoint watch bench stopped')
                return true
            }

            if (nbParam !== 2 || !IsPositiveInteger(param1) || S2I(param1) === 0 || !IsBoolString(param2)) {
                return USAGE
            }

            startWaypointWatchBench(S2I(param1), S2B(param2))
            Text.mkP(escaper.getPlayer(), 'waypoint watch bench started')

            return true
        },
    })

    //-exec
    registerCommand({
        name: 'exec',
        alias: ['e'],
        group,
        argDescription: '<string>',
        description: 'Executes raw lua code',
        cb: ({ name }, escaper) => {
            const args = Natives.UGetEventPlayerChatString().substring(name.length + 2)

            const [func, err] = load(`return function() return ${args} end`)

            if (func) {
                const [ok, f] = pcall(func)

                if (ok) {
                    Text.P(escaper.getPlayer(), `Ran: '${args}'`)
                    const out = f()

                    if (out) {
                        Text.P(escaper.getPlayer(), `Out: '${out}'`)
                    }
                } else {
                    Text.erP(escaper.getPlayer(), `Execution error: ${f}`)
                }
            } else {
                if (typeof err === 'string') {
                    Text.erP(escaper.getPlayer(), err)
                } else {
                    Text.erP(escaper.getPlayer(), 'Syntax error')
                }
            }

            return true
        },
    })
}
