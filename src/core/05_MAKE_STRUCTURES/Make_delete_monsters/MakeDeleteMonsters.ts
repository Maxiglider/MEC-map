import { Text } from '../../01_libraries/Text'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { MakeSelectMonsters } from '../Make/MakeSelectMonsters'
import { MakeDeleteMonstersAction } from '../MakeLastActions/MakeDeleteMonstersAction'

/** What -deleteMonster deletes: the classes of monster each mode picks, any monster for "all" */
export const DELETE_MODES: { [mode: string]: string[] | undefined } = {
    all: undefined,
    noMove: ['MonsterNoMove'],
    move: ['MonsterSimplePatrol', 'MonsterMultiplePatrols'],
    simplePatrol: ['MonsterSimplePatrol'],
    multiplePatrols: ['MonsterMultiplePatrols'],
}

/**
 * -deleteMonster: the monsters picked as MakeSelectMonsters does are deleted, until -stop; with a mode other than
 * "all", only the ones of the classes it names are picked
 */
export class MakeDeleteMonsters extends MakeSelectMonsters {
    constructor(maker: unit, mode = 'all') {
        super(maker, 'deleteMonsters', DELETE_MODES[mode])
    }

    protected onMonstersSelected(monsters: Monster[]) {
        for (const monster of monsters) {
            monster.delete()
        }

        Text.mkP(
            this.makerOwner,
            I2S(monsters.length) + (monsters.length > 1 ? ' monsters removed.' : ' monster removed.')
        )
        this.escaper.newAction(new MakeDeleteMonstersAction(this.escaper.getMakingLevel(), monsters))
    }
}
