import { Text } from 'core/01_libraries/Text'
import { CircleMob } from 'core/04_STRUCTURES/Monster_properties/CircleMob'
import { Monster } from '../../04_STRUCTURES/Monster/Monster'
import { MakeSelectMonsters } from '../Make/MakeSelectMonsters'
import { MakeCircleMobAction } from '../MakeLastActions/MakeCircleMobAction'

/**
 * -createCircleMob: a click on a monster, right or left, makes it the centre of a new circle mob; without a radius
 * given, a right click on the ground then sets it as its distance from the centre. Then the monsters of the circle are
 * picked as MakeSelectMonsters does - a left click for one, a left drag or two right clicks for a rectangle - until
 * -stop. -cancel takes back the last pick, then the circle mob; -redo puts them back. Once the making is over, the
 * whole circle is one action of the maker, cancelled and redone at once.
 */
export class MakeCircleMob extends MakeSelectMonsters {
    private circleMob?: CircleMob
    private triggerMob: Monster | null = null
    /** The monsters of the circle added, pick by pick: the first nbPicksMade are on it, the next ones cancelled */
    private picks: Monster[][] = []
    private nbPicksMade = 0

    private speed: number | null
    private direction: 'cw' | 'ccw' | null
    private facing: 'cw' | 'ccw' | 'in' | 'out' | null
    private radius: number | null

    private firstClickRadius = false

    constructor(
        maker: unit,
        speed: number | null,
        direction: 'cw' | 'ccw' | null,
        facing: 'cw' | 'ccw' | 'in' | 'out' | null,
        radius: number | null
    ) {
        super(maker, 'createCircleMob')

        this.speed = speed
        this.direction = direction
        this.facing = facing
        this.radius = radius

        this.firstClickRadius = !radius
    }

    private createCircleMob = () => {
        if (!this.radius) {
            this.radius = 400
        }

        if (this.triggerMob) {
            this.circleMob = this.escaper
                .getMakingLevel()
                .circleMobs.new(this.triggerMob, this.speed, this.direction, this.facing, this.radius)

            this.circleMob.activate(true)
        }
    }

    private isWaitingForRadius = () => this.firstClickRadius && !!this.circleMob

    /** The clicks pick no monster while the radius is awaited */
    protected isSelecting() {
        return !this.isWaitingForRadius()
    }

    private setTriggerMob = (monster: Monster) => {
        this.triggerMob = monster
        this.picks = []
        this.nbPicksMade = 0
        this.createCircleMob()

        Text.mkP(
            this.makerOwner,
            'Center mob selected. ' +
                (this.firstClickRadius
                    ? 'Now right click at a chosen distance from the center mob to define the radius'
                    : 'Now pick the monsters forming the circle (left click, left drag or two right clicks)')
        )
    }

    /** A right click: on the centre first, then where the radius ends if awaited, then a corner of a rectangle */
    doActions = () => {
        if (!this.doBaseActions()) {
            return
        }

        if (this.isWaitingForRadius()) {
            const u = this.triggerMob?.u
            if (!u) {
                return
            }
            this.firstClickRadius = false
            this.radius = Math.sqrt(Math.pow(GetUnitX(u) - this.orderX, 2) + Math.pow(GetUnitY(u) - this.orderY, 2))
            this.circleMob?.setRadius(this.radius)
            Text.mkP(
                this.makerOwner,
                `Set radius to: '${this.radius}'. Now pick the monsters forming the circle (left click, left drag or two right clicks)`
            )
            return
        }

        if (this.circleMob) {
            this.selectionRightClick()
            return
        }

        const monster = this.escaper.getMakingLevel().monsters.getMonsterNear(this.orderX, this.orderY)
        monster ? this.setTriggerMob(monster) : Text.erP(this.makerOwner, 'no monster clicked for your making level')
    }

    protected onMonstersSelected(monsters: Monster[]) {
        const circleMob = this.circleMob
        if (!circleMob) {
            monsters.length === 1
                ? this.setTriggerMob(monsters[0])
                : Text.erP(this.makerOwner, 'click a single monster for the center mob')
            return
        }

        //vérification que le circle mob existe toujours
        if (!circleMob.getTriggerMob()) {
            Text.erP(this.makerOwner, 'the circle mob you are working on has been removed')
            this.escaper.destroyMake()
            return
        }

        // the centre and the monsters already on it are left out by addBlockMob
        const added = monsters.filter(monster => circleMob.addBlockMob(monster))
        if (added.length === 0) {
            Text.erP(
                this.makerOwner,
                monsters.length === 1
                    ? 'this monster is already a block mob of this circle mob'
                    : 'these monsters are already on this circle mob'
            )
            return
        }

        // a new pick drops the cancelled ones
        this.picks.splice(this.nbPicksMade)
        this.picks.push(added)
        this.nbPicksMade++
        Text.mkP(this.makerOwner, added.length === 1 ? 'circle mob added' : I2S(added.length) + ' circle mobs added')
    }

    cancelLastAction = () => {
        if (this.cancelCorner()) {
            return true
        }

        if (!this.circleMob) {
            return false
        }

        if (this.nbPicksMade > 0) {
            this.nbPicksMade--
            const pick = this.picks[this.nbPicksMade]
            for (const _ of pick) {
                this.circleMob.removeLastBlockMob()
            }
            Text.mkP(
                this.makerOwner,
                pick.length === 1 ? 'last block mob removed' : I2S(pick.length) + ' last block mobs removed'
            )
        } else {
            this.circleMob.destroy()
            delete this.circleMob
            Text.mkP(this.makerOwner, 'circle mob removed')
        }

        return true
    }

    redoLastAction = () => {
        if (!this.circleMob) {
            if (!this.triggerMob) {
                return false
            }
            this.createCircleMob()
            Text.mkP(this.makerOwner, 'trigger mob added for a new circle mob')
            return true
        }

        if (this.nbPicksMade >= this.picks.length) {
            return false
        }

        const pick = this.picks[this.nbPicksMade]
        this.nbPicksMade++
        for (const monster of pick) {
            this.circleMob.addBlockMob(monster)
        }
        Text.mkP(this.makerOwner, pick.length === 1 ? 'block mob added' : I2S(pick.length) + ' block mobs added')
        return true
    }

    /**
     * The making over (-stop, another making, another making level): the circle made, if any is left, becomes one
     * action, of its own level
     */
    destroy() {
        super.destroy()

        const circleMob = this.circleMob
        const level = circleMob?.level
        if (circleMob && level?.circleMobs.isRegistered(circleMob)) {
            this.escaper.newAction(new MakeCircleMobAction(level, circleMob))
        }
    }
}
