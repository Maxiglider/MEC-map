import { arrayPush } from '../../01_libraries/Basic_functions'
import { Constants } from '../../01_libraries/Constants'
import { MECRegion, segmentInsideInterval } from './MECRegion'

export class CircleRegion extends MECRegion {
    private centerX: number
    private centerY: number
    private radius: number
    private radiusSquare: number

    constructor(centerX: number, centerY: number, radius: number) {
        super()

        this.centerX = centerX
        this.centerY = centerY
        this.radius = radius
        this.radiusSquare = radius * radius
    }

    areCoordsInRegion(x: number, y: number) {
        const dx = x - this.centerX
        const dy = y - this.centerY
        return dx * dx + dy * dy <= this.radiusSquare
    }

    getSegmentInsideInterval(x1: number, y1: number, x2: number, y2: number): boolean {
        const deltaX = x2 - x1
        const deltaY = y2 - y1
        const fromCenterX = x1 - this.centerX
        const fromCenterY = y1 - this.centerY

        // |start + t * delta - center|^2 = radius^2, solved for t
        const a = deltaX * deltaX + deltaY * deltaY
        const b = 2 * (deltaX * fromCenterX + deltaY * fromCenterY)
        const c = fromCenterX * fromCenterX + fromCenterY * fromCenterY - this.radiusSquare

        if (a === 0) {
            if (c > 0) {
                return false
            }
            segmentInsideInterval.tIn = 0
            segmentInsideInterval.tOut = 1
            return true
        }

        const discriminant = b * b - 4 * a * c
        if (discriminant < 0) {
            return false
        }

        const root = SquareRoot(discriminant)
        const tIn = Math.max(0, (-b - root) / (2 * a))
        const tOut = Math.min(1, (-b + root) / (2 * a))
        if (tIn > tOut) {
            return false
        }

        segmentInsideInterval.tIn = tIn
        segmentInsideInterval.tOut = tOut
        return true
    }

    generateDebugEffects(): effect[] {
        const z =
            -(Constants.COLLISION_LANDMARK_MODEL_BASE_HEIGHT * this.radius) /
            Constants.COLLISION_LANDMARK_MODEL_BASE_RADIUS

        const circleEffect = AddSpecialEffect(Constants.COLLISION_LANDMARK_MODEL, this.centerX, this.centerY)
        if (!circleEffect) {
            throw new Error("Couldn't create region circle effect")
        }
        BlzSetSpecialEffectPosition(circleEffect, this.centerX, this.centerY, z)
        const scale = this.radius / Constants.COLLISION_LANDMARK_MODEL_BASE_RADIUS
        BlzSetSpecialEffectScale(circleEffect, scale)

        arrayPush(this.debugEffects, circleEffect)

        return this.debugEffects
    }

    getArea() {
        return Math.PI * this.radiusSquare
    }

    getCenterX(): number {
        return this.centerX
    }

    getCenterY(): number {
        return this.centerY
    }

    toJson(): any {
        const output = super.toJson()

        output.centerX = R2I(this.centerX)
        output.centerY = R2I(this.centerY)
        output.radius = this.radius

        return output
    }

    toText(detailled = false) {
        return super.toText() + (detailled ? ': radius(' + this.radius + ')' : '')
    }
}
