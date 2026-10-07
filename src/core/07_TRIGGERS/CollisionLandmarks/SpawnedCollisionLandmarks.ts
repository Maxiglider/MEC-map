import { udg_spawned_monster_units, udg_spawned_monsters } from '../../../../globals'
import { GetLocZ } from '../../../Utils/LocationUtils'
import { DrawLine, setLineAlpha } from '../../01_libraries/Draw_lines'
import { hitboxCenter } from '../../04_STRUCTURES/Monster/HitboxOffset'
import { computeKillRectCorners } from '../../04_STRUCTURES/Monster/KillRectGeometry'
import {
    collisionLandmarkZOffset,
    createCollisionLandmark,
    destroyCollisionLandmark,
    isAnyoneDisplayingCollisionLandmarks,
    isLocallyDisplayingCollisionLandmarks,
} from './CollisionLandmarkEffect'

/**
 * The collision landmarks of the units that have no Monster of their own: what a monster spawn puts on the map and
 * what a caster shoots.
 *
 * A level's monsters each carry their landmark (Monster.refreshCollisionLandmark), but a spawned unit is only a
 * unit and its monster type, registered side by side in udg_spawned_monsters - so nothing held a landmark for it,
 * and -debugCollisions showed nothing around a caster's projectile or a spawn's monsters, the very ones whose
 * reach is hardest to judge by eye.
 *
 * They are built and dropped here, from the same walk that moves the others, since a spawned unit appears and goes
 * without telling anyone. As for a monster, the effect is created on every machine and only its model is local:
 * a handle made on one machine and not on another is what desyncs a game.
 *
 * Keyed by the registration number of the unit (udg_spawned_monster_units), never by its handle id. Lua recycles
 * handle ids at the pace of each machine's garbage collector: a caster shot removed and a new one fired in the
 * same tick could take the old one's id on one machine only, which then kept the old landmark while the others
 * destroyed it and made a new one - an effect made on some machines only, and the game desynced a few seconds
 * after -debc 1 (Slide Is Magic, 2026-09-22). A registration number is given on every machine alike, and a
 * recycled unit gets a new one.
 */
const landmarks: { [spawnedMonsterId: number]: effect } = {}

/** How far below its unit each landmark stands, so that its circle lies at the unit's feet */
const zOffsets: { [spawnedMonsterId: number]: number } = {}

/** The kill rect each one carries, for a type that has one: four lines turned with its facing */
const killRectLines: { [spawnedMonsterId: number]: lightning[] } = {}

const KILL_RECT_LINE_COLOR = 'green'
const KILL_RECT_LINE_WIDTH = 1

const drop = (spawnedMonsterId: number) => {
    const landmark = landmarks[spawnedMonsterId]
    if (landmark !== undefined) {
        destroyCollisionLandmark(landmark)
        delete landmarks[spawnedMonsterId]
        delete zOffsets[spawnedMonsterId]
    }

    const lines = killRectLines[spawnedMonsterId]
    if (lines !== undefined) {
        for (const line of lines) {
            DestroyLightning(line)
        }
        delete killRectLines[spawnedMonsterId]
    }
}

export const destroySpawnedCollisionLandmarks = () => {
    for (const [spawnedMonsterId, _] of pairs(landmarks)) {
        drop(spawnedMonsterId)
    }
    for (const [spawnedMonsterId, _] of pairs(killRectLines)) {
        drop(spawnedMonsterId)
    }
}

/** Makes and drops the landmarks as their units come and go: run on every machine alike */
export const refreshSpawnedCollisionLandmarks = () => {
    // the ones whose unit is gone: its number is cleared the moment it is unregistered or recycled
    for (const [spawnedMonsterId, _] of pairs(landmarks)) {
        if (!udg_spawned_monster_units[spawnedMonsterId]) {
            drop(spawnedMonsterId)
        }
    }
    for (const [spawnedMonsterId, _] of pairs(killRectLines)) {
        if (!udg_spawned_monster_units[spawnedMonsterId]) {
            drop(spawnedMonsterId)
        }
    }

    for (const [spawnedMonsterId, spawnedUnit] of pairs(udg_spawned_monster_units)) {
        if (!spawnedUnit) {
            continue
        }

        // a lookup of this unit on this machine, which decides nothing by itself
        const monsterType = udg_spawned_monsters[GetHandleId(spawnedUnit)]
        const radius = monsterType?.getImmolationRadius() ?? 0
        const killRect = monsterType?.getKillRectDimensions()

        // a unit removed or hidden since takes no more contact, and shows no landmark either
        if (GetUnitTypeId(spawnedUnit) === 0 || IsUnitHidden(spawnedUnit) || (radius <= 0 && !killRect)) {
            drop(spawnedMonsterId)
            continue
        }

        if (radius > 0 && !landmarks[spawnedMonsterId]) {
            const created = createCollisionLandmark(GetUnitX(spawnedUnit), GetUnitY(spawnedUnit), radius)
            if (created) {
                landmarks[spawnedMonsterId] = created
                zOffsets[spawnedMonsterId] = collisionLandmarkZOffset(radius)
            }
        }

        // made on every machine as soon as one player shows the landmarks, seen only where they are shown
        if (killRect && !killRectLines[spawnedMonsterId] && isAnyoneDisplayingCollisionLandmarks()) {
            const isShownHere = isLocallyDisplayingCollisionLandmarks()
            const lines: lightning[] = []
            for (let i = 0; i < 4; i++) {
                const line = DrawLine(0, 0, 1, 1, KILL_RECT_LINE_COLOR, KILL_RECT_LINE_WIDTH)
                if (line) {
                    !isShownHere && setLineAlpha(line, 0)
                    lines.push(line)
                }
            }
            killRectLines[spawnedMonsterId] = lines
        }
    }
}

/** Moves the landmarks onto their units: a local matter, run only where they are shown */
export const moveSpawnedCollisionLandmarks = () => {
    for (const [spawnedMonsterId, landmark] of pairs(landmarks)) {
        const spawnedUnit = udg_spawned_monster_units[spawnedMonsterId]

        // removed since the last refresh, which drops its landmark soon: it stays where it is until then
        if (!spawnedUnit || GetUnitTypeId(spawnedUnit) === 0) {
            continue
        }

        // where its reach is centred, which a hitbox offset moves off the unit
        const monsterType = udg_spawned_monsters[GetHandleId(spawnedUnit)]
        const center = hitboxCenter(
            spawnedUnit,
            monsterType?.getHitboxOffsetX() ?? 0,
            monsterType?.getHitboxOffsetY() ?? 0
        )
        const x = center.x
        const y = center.y
        BlzSetSpecialEffectPosition(
            landmark,
            x,
            y,
            GetLocZ(x, y) + GetUnitFlyHeight(spawnedUnit) - zOffsets[spawnedMonsterId]
        )
    }

    for (const [spawnedMonsterId, lines] of pairs(killRectLines)) {
        const spawnedUnit = udg_spawned_monster_units[spawnedMonsterId]
        const monsterType = spawnedUnit ? udg_spawned_monsters[GetHandleId(spawnedUnit)] : undefined
        const killRect = monsterType?.getKillRectDimensions()

        if (!spawnedUnit || GetUnitTypeId(spawnedUnit) === 0 || !monsterType || !killRect) {
            continue
        }

        // centred on its hitbox, turned with its facing, as the contact check sees it
        const center = hitboxCenter(spawnedUnit, monsterType.getHitboxOffsetX(), monsterType.getHitboxOffsetY())
        const corners = computeKillRectCorners(
            center.x,
            center.y,
            GetUnitFacing(spawnedUnit),
            killRect.width,
            killRect.height
        )
        for (let i = 0; i < lines.length; i++) {
            const next = (i + 1) % 4
            MoveLightning(lines[i], false, corners.x[i], corners.y[i], corners.x[next], corners.y[next])
        }
    }
}
