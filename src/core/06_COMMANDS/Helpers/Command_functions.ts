import { getUdgEscapers, getUdgLevels } from '../../../../globals'
import { MemoryHandler } from '../../../Utils/MemoryHandler'
import { forRange, runInTrigger } from '../../../Utils/mapUtils'
import { arrayPush, IsBoolString, S2B, stringReplaceAll } from '../../01_libraries/Basic_functions'
import { Constants } from '../../01_libraries/Constants'
import { ColorString2Id } from '../../01_libraries/Init_colorCodes'
import { Text } from '../../01_libraries/Text'
import { Escaper } from '../../04_STRUCTURES/Escaper/Escaper'
import type { Level } from '../../04_STRUCTURES/Level/Level'
import { TerrainTypeWalk } from '../../04_STRUCTURES/TerrainType/TerrainTypeWalk'
import { HERO_START_ANGLE } from '../../08_GAME/Init_game/Heroes'
import { DeplacementHeroHorsDeathPath } from '../../08_GAME/Mode_coop/deplacement_heros_hors_death_path'
import { Natives } from '../../wc3_natives_unsecured/Natives'

// A command's cb can return this instead of true when the parameters are wrong, instead of building/printing
// its own "wrong parameters"/usage text - ExecuteCommandSingle (Command_execution.ts) then displays a generic
// "Usage: -name argDescription" message using the command's own registered fields, so it can never drift out
// of sync with argDescription and every command gets consistent wording for free.
// Deliberately defined here, not in Command_execution.ts: that file imports every Commands/*.ts module, so a
// command file importing USAGE back from it would be a circular require - this file has no such back-edge.
export const USAGE = 'USAGE' as const

/**
 * What a -setXxx <label> [<value>] command answers without its value: the current value of the thing of this label,
 * or an error when there is none
 */
export const tellValue = <T>(
    escaper: Escaper,
    thing: T | undefined | null,
    unknownText: string,
    valueText: (thing: T) => string
): true => {
    if (thing === undefined || thing === null) {
        Text.erP(escaper.getPlayer(), unknownText)
    } else {
        Text.mkP(escaper.getPlayer(), valueText(thing))
    }
    return true
}

/**
 * What a deprecated command answers, kept so that whoever still types it learns which one replaces it: the commands
 * "...BetweenPoints" are replaced by their base one, which picks monsters as MakeSelectMonsters does
 */
export const deprecatedForMonsterPicking = (escaper: Escaper, replacement: string): true => {
    Text.erP(
        escaper.getPlayer(),
        'this command is deprecated: use -' +
            replacement +
            ' instead, which picks one monster by a left click, or a rectangle by a left drag or two right clicks'
    )
    return true
}

// The last parameter a removing command asks for when what it removes is still used in some level, since there is
// no undoing it afterwards (-delvt, -removeDoor, -removeKeyForDoor, -removeCaster, -removeMonster).
export const FORCE_FLAG = '--force'

/** How many things countIn finds across every level, and which levels they are in, for a refusal to say what is at stake */
export const countInLevels = (countIn: (level: Level) => number) => {
    let count = 0
    const levelIds: string[] = []

    getUdgLevels().forAll((level, levelId) => {
        const n = countIn(level)

        if (n > 0) {
            count += n
            arrayPush(levelIds, I2S(levelId))
        }
    })

    return {
        count,
        levels: levelIds.length === 1 ? 'level ' + levelIds[0] : 'levels ' + levelIds.join(', '),
    }
}

export const rawPlayerNames: string[] = []

const cachedPlayerNames: { [x: string]: number } = {}

export const removeHash = (name: string) => {
    const i = name.indexOf('#')

    if (i === -1) {
        return name
    }

    return name.substring(0, i)
}

export const initCachedPlayerNames = () => {
    forRange(24, i => {
        cachedPlayerNames[
            removeHash(stringReplaceAll(' ', '_', Natives.UGetPlayerName(Natives.UPlayer(i)).toLowerCase()))
        ] = i
        rawPlayerNames.push(Natives.UGetPlayerName(Natives.UPlayer(i)))
    })
}

//gives the name of the entered command  ////the name of the entered command is <command_name>
export const CmdName = (str: string): string => {
    let length = StringLength(str)
    let outputStr = ''
    let car: string
    let i = 0

    if (SubString(str, 0, 1) === '-' && length > 1) {
        car = SubString(str, 1, 2) ?? ''
        i = 1
        while (true) {
            if (i >= length || car === ' ') break
            outputStr = outputStr + car
            i = i + 1
            car = SubString(str, i, i + 1) ?? ''
        }
    }
    if (StringLength(outputStr) >= 1) {
        return outputStr
    }

    return ''
}

export const IsCmd = (str: string): boolean => {
    return CmdName(str) !== ''
}

//gives the parameter number 'paramNumber' of the entered command : <paramX>
export const CmdParam = (str: string, paramNumber: number): string => {
    let length = StringLength(str)
    let nameLength = StringLength(CmdName(str))
    let outputStr: string = ''
    let char: string
    let i = 0
    let currentParamNumber = 1
    let lastSpaceFound_pos = nameLength + 2

    if (!IsCmd(str)) {
        return ''
    }

    i = lastSpaceFound_pos + 1

    if (paramNumber === 0) {
        return SubStringBJ(str, i, length) ?? ''
    }

    while (true) {
        if (currentParamNumber === paramNumber || i > length) break
        char = SubStringBJ(str, i, i) ?? ''
        if (char === ' ' && i - 1 === lastSpaceFound_pos) {
            return ''
        }
        if (char === ' ') {
            lastSpaceFound_pos = i
            currentParamNumber = currentParamNumber + 1
        }
        i = i + 1
    }

    if (currentParamNumber === paramNumber) {
        while (true) {
            if (i > length) break
            char = SubStringBJ(str, i, i) ?? ''
            if (char === ' ') break
            outputStr = outputStr + char
            i = i + 1
        }
        return outputStr
    }
    return ''
}

export const NbParam = (str: string): number => {
    let i = 1
    while (CmdParam(str, i) !== '') {
        i = i + 1
    }
    return i - 1
}

/**
 * The text given to a command: a single word, or any text between double quotes (spaces and commas included, the
 * command line not splitting a command on the commas between quotes). Null if neither.
 */
export const parseText = (cmd: string): string | null => parseRawText(CmdParam(cmd, 0))

/**
 * The same, for the text given after the first `skippedParams` params of a command: -setCasterAnimation <label>
 * "<animation>". Null if there is none.
 */
export const parseTextAfterParams = (cmd: string, skippedParams: number): string | null => {
    const raw = rawAfterParams(cmd, skippedParams)
    return raw === null ? null : parseRawText(raw)
}

/**
 * The text given after the first `skippedParams` params - a single word, or any text between double quotes - and
 * what follows it, its leading spaces left out ('' if nothing): -setMonsterAnimation <label> <period> "<animation>"
 * <effect>. Null if there is no text, or an unclosed quote.
 */
export const parseTextAndRestAfterParams = (
    cmd: string,
    skippedParams: number
): { text: string; rest: string } | null => {
    const raw = rawAfterParams(cmd, skippedParams)
    if (raw === null || raw === '') {
        return null
    }

    let text: string
    let rest: string
    if (raw.startsWith('"')) {
        const closingIndex = raw.indexOf('"', 1)
        if (closingIndex <= 1) {
            return null
        }
        text = raw.substring(1, closingIndex)
        rest = raw.substring(closingIndex + 1)
    } else {
        const spaceIndex = raw.indexOf(' ')
        text = spaceIndex === -1 ? raw : raw.substring(0, spaceIndex)
        rest = spaceIndex === -1 ? '' : raw.substring(spaceIndex)
    }

    while (rest.startsWith(' ')) {
        rest = rest.substring(1)
    }

    return { text, rest }
}

/** What is given after the first `skippedParams` params, null if there are not that many */
/**
 * The named params given after the first `skippedParams` params: key=value, the value "between double quotes" if it
 * has spaces - -setMonsterAnimation <label> anim="stand second" when=5. The keys in lower case, as typed otherwise.
 * Null for a word that is no key=value, an empty value, an unclosed quote, or a key given twice.
 */
export const parseNamedParamsAfterParams = (cmd: string, skippedParams: number): { [key: string]: string } | null => {
    let raw = rawAfterParams(cmd, skippedParams)
    if (raw === null) {
        return null
    }

    const params: { [key: string]: string } = {}
    while (true) {
        while (raw.startsWith(' ')) {
            raw = raw.substring(1)
        }
        if (raw === '') {
            return params
        }

        const equalIndex = raw.indexOf('=')
        const spaceIndex = raw.indexOf(' ')
        if (equalIndex <= 0 || (spaceIndex !== -1 && spaceIndex < equalIndex)) {
            return null
        }
        const key = raw.substring(0, equalIndex).toLowerCase()
        raw = raw.substring(equalIndex + 1)

        let value: string
        if (raw.startsWith('"')) {
            const closingIndex = raw.indexOf('"', 1)
            if (closingIndex === -1) {
                return null
            }
            value = raw.substring(1, closingIndex)
            raw = raw.substring(closingIndex + 1)
        } else {
            const valueEnd = raw.indexOf(' ')
            value = valueEnd === -1 ? raw : raw.substring(0, valueEnd)
            raw = valueEnd === -1 ? '' : raw.substring(valueEnd)
        }

        if (value === '' || params[key] !== undefined) {
            return null
        }
        params[key] = value
    }
}

const rawAfterParams = (cmd: string, skippedParams: number): string | null => {
    let raw = CmdParam(cmd, 0)

    for (let i = 0; i < skippedParams; i++) {
        const spaceIndex = raw.indexOf(' ')
        if (spaceIndex === -1) {
            return null
        }
        raw = raw.substring(spaceIndex + 1)
    }

    return raw
}

const parseRawText = (raw: string): string | null => {
    const length = StringLength(raw)

    if (SubString(raw, 0, 1) === '"') {
        if (length < 3 || SubString(raw, length - 1, length) !== '"') {
            return null
        }
        return SubString(raw, 1, length - 1) ?? null
    }

    return raw !== '' && raw.indexOf(' ') === -1 ? raw : null
}

export const NoParam = (str: string): boolean => {
    return CmdParam(str, 0) === ''
}

export const IsColorString = (colorString: string): boolean => {
    return ColorString2Id(colorString) >= 0
}

export const IsPlayerColorString = (colorString: string): boolean => {
    return ColorString2Id(colorString) >= 0 && ColorString2Id(colorString) <= Constants.NB_PLAYERS_MAX
}

export const isPlayerId = (arg: string) => {
    try {
        return !!resolvePlayerId(arg)
    } catch {
        return false
    }
}

const blzColors2ids = new Map<playercolor, number>()

for (let i = 0; i < Constants.NB_PLAYERS_MAX_REFORGED; i++) {
    blzColors2ids.set(Natives.UConvertPlayerColor(i), i)
}

export const BlzColor2Id = (color: playercolor) => {
    return blzColors2ids.get(color)
}

export function colorId2playerId(colorId: number) {
    for (let i = 0; i < Constants.NB_PLAYERS_MAX; i++) {
        if (BlzColor2Id(GetPlayerColor(Natives.UPlayer(i))) == colorId) {
            return i
        }
    }

    return -1
}

export function playerId2colorId(playerId: number) {
    return BlzColor2Id(GetPlayerColor(Natives.UPlayer(playerId))) || -1
}

export const resolvePlayerId = (arg: string) => {
    const larg = arg.toLowerCase()
    let targetPlayer = -1

    if (larg === 's' || larg === 'sel' || larg === 'select' || larg === 'selected') {
        const a = (getUdgEscapers().get(GetPlayerId(Natives.UGetTriggerPlayer()))?.getSelectedPlayerId() || 0) + 1

        if (a > 0 && a <= Constants.NB_ESCAPERS) {
            targetPlayer = a - 1
        }
    } else if (IsPlayerColorString(larg)) {
        targetPlayer = colorId2playerId(ColorString2Id(larg))
    } else if (S2I(larg) !== 0) {
        const a = S2I(larg)

        if (a > 0 && a <= Constants.NB_ESCAPERS) {
            targetPlayer = colorId2playerId(a - 1)
        }
    } else if (cachedPlayerNames[removeHash(larg)]) {
        return cachedPlayerNames[removeHash(larg)]
    } else if (removeHash(larg).length > 3) {
        const m = MemoryHandler.getEmptyArray<number>()

        for (const [playerName, playerId] of pairs(cachedPlayerNames)) {
            if (playerName.toString().includes(removeHash(larg))) {
                m.push(playerId)
            }
        }

        if (m.length === 1) {
            const playerId = m[0]
            MemoryHandler.destroyArray(m)
            return playerId
        }

        MemoryHandler.destroyArray(m)
    }

    if (targetPlayer === -1) {
        throw `Invalid player: '${arg}'`
    }

    return targetPlayer
}

export const resolvePlayerIdsArray = (arg: string) => {
    const larg = arg.toLowerCase()
    const escapers = MemoryHandler.getEmptyArray<Escaper>()

    if (larg === 'a' || larg === 'all') {
        for (let i = 0; i < Constants.NB_ESCAPERS; i++) {
            const escaper = getUdgEscapers().get(i)

            if (escaper) {
                arrayPush(escapers, escaper)
            }
        }
    } else if (larg === 'ai' || larg === 'computer' || larg === 'computers') {
        for (let i = 0; i < Constants.NB_ESCAPERS; i++) {
            const escaper = getUdgEscapers().get(i)

            if (
                escaper &&
                GetPlayerSlotState(Natives.UPlayer(i)) === PLAYER_SLOT_STATE_PLAYING &&
                GetPlayerController(Natives.UPlayer(i)) === MAP_CONTROL_COMPUTER
            ) {
                arrayPush(escapers, escaper)
            }
        }
    } else if (larg === 'gamer' || larg === 'gamers' || larg === 'player' || larg === 'players') {
        for (let i = 0; i < Constants.NB_ESCAPERS; i++) {
            const escaper = getUdgEscapers().get(i)

            if (
                escaper &&
                GetPlayerSlotState(Natives.UPlayer(i)) === PLAYER_SLOT_STATE_PLAYING &&
                GetPlayerController(Natives.UPlayer(i)) === MAP_CONTROL_USER
            ) {
                arrayPush(escapers, escaper)
            }
        }
    } else if (isPlayerId(arg)) {
        const escaper = getUdgEscapers().get(resolvePlayerId(arg))

        if (escaper) {
            arrayPush(escapers, escaper)
        }
    } else {
        throw `Invalid player: '${arg}'`
    }

    return escapers
}

/** Whether any player was found: none for a name, colour or number no player answers to */
export const resolvePlayerIds = (arg: string, cb: (targetPlayer: Escaper) => void): boolean => {
    const escapers = resolvePlayerIdsArray(arg)
    const isFound = escapers.length > 0

    for (const escaper of escapers) {
        cb(escaper)
    }

    escapers.__destroy()
    return isFound
}

export const reviveCb = (escaper: Escaper) => escaper.reviveAtStart()

export const revivePositionCb = (escaper: Escaper) => {
    const hero = escaper.getHero()

    if (!hero) {
        return
    }

    if (!escaper.isAlive()) {
        DeplacementHeroHorsDeathPath.DeplacementHeroHorsDeathPath(hero)
        runInTrigger(escaper.coopReviveHero)
    }
}

export const skinCb = (escaper: Escaper, skin: string) => {
    const hero = escaper.getHero()

    if (!hero) {
        return
    }

    const oldSkin = escaper.getSkin()

    if (IsBoolString(skin) && !S2B(skin)) {
        escaper.setSkin(undefined)
    } else {
        escaper.setSkin(FourCC(skin))
    }

    if (oldSkin !== escaper.getSkin()) {
        const x =
            escaper.getLastTerrainType() instanceof TerrainTypeWalk
                ? escaper.getHeroX()
                : getUdgLevels().getCurrentLevel(this).getStartRandomX()

        const y =
            escaper.getLastTerrainType() instanceof TerrainTypeWalk
                ? escaper.getHeroY()
                : getUdgLevels().getCurrentLevel(this).getStartRandomY()

        const a = escaper.getLastTerrainType() instanceof TerrainTypeWalk ? escaper.getHeroFacing() : HERO_START_ANGLE

        escaper.removeHero()
        escaper.createHero(x, y, a)
    }
}

export const abilityCb = (escaper: Escaper, abilityId: string) => {
    const hero = escaper.getHero()

    if (!hero) {
        return
    }

    const abilityCode = FourCC(abilityId)

    if (GetUnitAbilityLevel(hero, abilityCode) > 0) {
        UnitRemoveAbility(hero, abilityCode)
        escaper.removeAbilityEffects(abilityCode)
    } else {
        UnitAddAbility(hero, abilityCode)
        // the unit is unseen while the hero slides async: its effect shows the ability instead
        escaper.addAbilityEffects(abilityCode)
    }
}

export const scaleCb = (escaper: Escaper, scale: string) => {
    const hero = escaper.getHero()

    if (!hero) {
        return
    }

    const oldScale = escaper.getScale()

    if (IsBoolString(scale) && !S2R(scale)) {
        escaper.setScale(undefined)
    } else {
        escaper.setScale(S2R(scale))
    }

    if (oldScale !== escaper.getScale()) {
        const x =
            escaper.getLastTerrainType() instanceof TerrainTypeWalk
                ? escaper.getHeroX()
                : getUdgLevels().getCurrentLevel(this).getStartRandomX()

        const y =
            escaper.getLastTerrainType() instanceof TerrainTypeWalk
                ? escaper.getHeroY()
                : getUdgLevels().getCurrentLevel(this).getStartRandomY()

        const a = escaper.getLastTerrainType() instanceof TerrainTypeWalk ? escaper.getHeroFacing() : HERO_START_ANGLE

        escaper.removeHero()
        escaper.createHero(x, y, a)
    }
}

export const glowCb = (escaper: Escaper, glow: boolean) => {
    const hero = escaper.getHero()

    if (!hero) {
        return
    }

    escaper.setGlow(glow)
}

// For example for -createTerrainSaveEvent/-editTerrainSaveEvent's "actionDelay=<seconds>"/"period=<seconds>" optional params.
export const parseKeyValueParam = (param: string): { key: string; value: string } | null => {
    const eqIndex = param.indexOf('=')
    if (eqIndex <= 0) {
        return null
    }

    return { key: param.substring(0, eqIndex), value: param.substring(eqIndex + 1) }
}
