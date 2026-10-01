/** By file: a sound can be changed during the game */
const sounds: { [soundFile: string]: sound | undefined } = {}

/**
 * Not spatial: heard wherever the camera is, by every player, or by forPlayer alone. Made once per file and played
 * again, on every machine alike - the handle is game state - and only started where it is to be heard.
 */
export const playRaceSound = (soundFile: string, forPlayer?: player) => {
    let sd = sounds[soundFile]

    if (!sd) {
        sd = CreateSound(soundFile, false, false, false, 10, 10, '')

        if (!sd) {
            return
        }

        SetSoundVolume(sd, 127)
        sounds[soundFile] = sd
    }

    if (forPlayer && GetLocalPlayer() !== forPlayer) {
        return
    }

    StopSound(sd, false, false)
    StartSound(sd)
}
