import { MemoryHandler } from 'Utils/MemoryHandler'
import { IsUnitBetweenLocs, arrayPush } from '../../01_libraries/Basic_functions'
import { MecHookArray } from '../../API/MecHookArray'
import { BaseArray } from '../BaseArray'
import { Caster } from '../Caster/Caster'
import type { CasterType } from '../Caster/CasterType'
import type { Level } from '../Level/Level'
import type { Monster } from './Monster'
import { playMonsterTypeAnimation } from './Monster_animation'
import { countMonstersAccordingToMode } from './Monster_count'
import { MonsterNoMove } from './MonsterNoMove'
import type { MonsterType } from './MonsterType'

export const MONSTER_NEAR_DIFF_MAX = 64

//represents the monsters in a level
export class MonsterArray extends BaseArray<Monster> {
    private level?: Level

    //hooks
    public hooks_onBeforeCreateMonsterUnit = new MecHookArray<(monster: Partial<Monster>) => boolean>()
    public hooks_onAfterCreateMonsterUnit = new MecHookArray<(monster: Partial<Monster>) => void>()

    constructor(level?: Level) {
        super(false)
        this.level = level
    }

    getLevel = () => {
        return this.level
    }

    new = (monster: Monster, createUnit: boolean) => {
        this._new(monster)

        // the level first: making the unit reads it, for its wander region, its kill rect drawn by -debugRegions and
        // the contact chunks it joins
        if (this.level) {
            monster.level = this.level
        }

        if (createUnit) {
            monster.createUnit()
        }
    }

    count = (mode?: string) => countMonstersAccordingToMode(this.data, mode)

    //Juste remove the monster from this level
    removeMonster = (monsterId: number) => {
        delete this.data[monsterId]
    }

    getMonsterNear = (x: number, y: number, filterMonsterClassName?: string): Monster | null => {
        for (const [_, monster] of pairs(this.data)) {
            // where its model is seen, so that clicking it picks it: a hitbox offset moves it off its unit
            const center = monster?.getHitboxCenter()
            if (center) {
                const xMob = center.x
                const yMob = center.y

                if (!filterMonsterClassName || monster.constructor.name === filterMonsterClassName) {
                    if (RAbsBJ(x - xMob) < MONSTER_NEAR_DIFF_MAX && RAbsBJ(y - yMob) < MONSTER_NEAR_DIFF_MAX) {
                        return monster
                    }
                }
            }
        }

        return null
    }

    getMonstersBetweenLocs(x1: number, y1: number, x2: number, y2: number, filterMonsterClassName?: string | string[]) {
        let filterMonsterClassNameArr: string[] | null = null
        let clearArrayAtEnd = false

        if (filterMonsterClassName) {
            if (typeof filterMonsterClassName == 'string') {
                filterMonsterClassNameArr = MemoryHandler.getEmptyArray()
                clearArrayAtEnd = true
                filterMonsterClassNameArr[0] = filterMonsterClassName
            } else {
                filterMonsterClassNameArr = filterMonsterClassName
            }
        }

        const filteredMonsters = MemoryHandler.getEmptyArray<Monster>()

        for (const [_, monster] of pairs(this.data)) {
            const widget = monster.getWidget()
            if (widget) {
                if (!filterMonsterClassNameArr || filterMonsterClassNameArr.includes(monster.constructor.name)) {
                    if (IsUnitBetweenLocs(widget, x1, y1, x2, y2)) {
                        arrayPush(filteredMonsters, monster)
                    }
                }
            }
        }

        if (clearArrayAtEnd) {
            filterMonsterClassNameArr && MemoryHandler.destroyArray(filterMonsterClassNameArr)
        }

        return filteredMonsters
    }

    /**
     * The monsters seen inside the rectangle of corners x1, y1 and x2, y2: where their model stands, a hitbox offset
     * putting it off its unit, as getMonsterNear reads it. Sorted by id, so that every machine walks them alike.
     */
    getMonstersInRect = (x1: number, y1: number, x2: number, y2: number): Monster[] => {
        const minX = Math.min(x1, x2)
        const maxX = Math.max(x1, x2)
        const minY = Math.min(y1, y2)
        const maxY = Math.max(y1, y2)
        const monsters: Monster[] = []

        for (const [_, monster] of pairs(this.data)) {
            const center = monster.isDeleted() ? undefined : monster.getHitboxCenter()
            if (center && center.x >= minX && center.x <= maxX && center.y >= minY && center.y <= maxY) {
                monsters.push(monster)
            }
        }

        monsters.sort((a, b) => a.getId() - b.getId())
        return monsters
    }

    getMonsterNoMoveNearTile = (x: number, y: number): Monster | null => {
        for (const [_, monster] of pairs(this.data)) {
            if (monster instanceof MonsterNoMove && !monster.isDeleted()) {
                if (
                    Math.floor((x - 64) / 128) === Math.floor((monster.x - 64) / 128) &&
                    Math.floor((y - 64) / 128) === Math.floor((monster.y - 64) / 128)
                ) {
                    return monster
                }
            }
        }

        return null
    }

    createMonstersUnits = () => {
        for (const [_, monster] of pairs(this.data)) {
            monster.createUnit()
        }
    }

    removeMonstersUnits = () => {
        for (const [_, monster] of pairs(this.data)) {
            monster.removeUnit()
        }
    }

    recreateMonstersUnitsOfType = (mt: MonsterType) => {
        for (const [_, monster] of pairs(this.data)) {
            if (monster.getMonsterType() === mt) {
                monster.createUnit()
            }
        }
    }

    /** Plays what the monster type does on its own on every unit of it: an animation, an effect over its head, or both */
    playAnimationOfMonsterType = (mt: MonsterType) => {
        for (const [_, monster] of pairs(this.data)) {
            if (monster.getMonsterType() !== mt) {
                continue
            }
            // its unit, or the destructable it stands as
            if (!monster.getWidget() || monster.isDisabled() || !monster.isWidgetAlive()) {
                continue
            }
            playMonsterTypeAnimation(mt, monster.u, monster.d)
        }
    }

    /** The new immolation radius of a type taken in by its monsters, without rebuilding any of them */
    refreshImmolationOfType = (mt: MonsterType, previousSkill: number | null) => {
        for (const [_, monster] of pairs(this.data)) {
            if (monster.getMonsterType() === mt) {
                monster.refreshImmolation(previousSkill)
            }
        }
    }

    //Destroy one monster
    clearMonster = (monsterId: number) => {
        if (this.data[monsterId]) {
            this.data[monsterId].destroy()
            delete this.data[monsterId]
            return true
        } else {
            return false
        }
    }

    /** How many monsters clearMonstersOfType would destroy, for -removeMonster to say what is at stake */
    countMonstersOfType = (mt: MonsterType) => {
        let n = 0
        for (const [_, monster] of pairs(this.data)) {
            if (monster.getMonsterType() === mt) {
                n++
            }
        }
        return n
    }

    //Destroy monsters of one type
    clearMonstersOfType = (mt: MonsterType) => {
        for (const [_, monster] of pairs(this.data)) {
            if (monster.getMonsterType() === mt) {
                delete this.data[monster.getId()]
                monster.destroy()
            }
        }
    }

    //Special casters
    refreshCastersOfType(ct: CasterType) {
        for (const [_, monster] of pairs(this.data)) {
            monster instanceof Caster && monster.getCasterType() === ct && monster.refresh()
        }
    }

    countCastersOfType(ct: CasterType) {
        let n = 0
        for (const [_, monster] of pairs(this.data)) {
            if (monster instanceof Caster && monster.getCasterType() === ct) {
                n++
            }
        }
        return n
    }

    removeCastersOfType(ct: CasterType) {
        for (const [_, monster] of pairs(this.data)) {
            monster instanceof Caster && monster.getCasterType() === ct && monster.destroy()
        }
    }

    containsMonster(monster: Monster) {
        for (const [_, m] of pairs(this.data)) {
            if (m === monster) {
                return true
            }
        }

        return false
    }

    getLast = () => {
        let last = null

        for (const [_, monster] of pairs(this.data)) {
            last = monster
        }

        return last
    }

    removeLast = (destroy = true) => {
        const last = this.getLast()

        if (last) {
            if (destroy) {
                last.destroy()
            } else {
                last.createUnit()
            }
            delete this.data[last.id]
            return true
        }

        return false
    }

    removeAllWithoutDestroy = () => {
        while (this.removeLast(false));
    }

    onBeforeCreateMonsterUnit = (cb: () => boolean) => {
        return this.hooks_onBeforeCreateMonsterUnit.new(cb)
    }

    onAfterCreateMonsterUnit = (cb: () => any) => {
        return this.hooks_onAfterCreateMonsterUnit.new(cb)
    }
}
