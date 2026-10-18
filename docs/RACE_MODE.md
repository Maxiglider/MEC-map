# Race mode

The race mode makes every hero set off at once: at each level start and each team revival, the slide leaving the start is death for 5 seconds, counted down at the start. Off by default, saved by `-smic`.

## Settings

`raceMode` (`src/core/04_STRUCTURES/RaceMode/RaceMode.ts`) is `{ enabled, deathTerrain, startSound, autoreviveDelay }` and the `skill...` settings (see Skills). `deathTerrain` is a `TerrainTypeDeath` or `undefined`, meaning the first death or burn terrain registered (the lowest id in the terrain type array, the same on every machine). A burn terrain is accepted: it does not spread from the race tiles (see below). A terrain that was set and then removed falls back to the default.

`-smic` saves it as `gameData.raceMode = { enabled, deathTerrain?: <label>, startSound?, autoreviveDelay?, skill...? }`, the monsters by label. It is loaded after the terrain types and the monster types, so the labels are found among them. Every setting but `enabled` is saved only when set: unset, a map follows the engine's default. An older save without `raceMode` keeps the current setting.

## Which tiles

`LevelRaceStart` (one per `Level`, `level.raceStart`) uses the level tiles of [TERRAIN_BURN.md](./TERRAIN_BURN.md#which-level-a-tile-belongs-to) (`computeBurnZone`):

1. Ring 0: the slide tiles of the level that touch its start zone (the start rect and the walk ground linked to it) by a side. The previous level's ground is not the level's, so the slide that arrives at the start is left alone.
2. Rings 1 to 4: the slide tiles of the level that touch the previous ring by a side.

Every tile of the 5 rings takes the death terrain. Then, once a second, the farthest ring gets its slide back. The text tag at the top middle of the start rect shows `5`, `4` … `1` in red, each with `BattleNetTick.wav`, then `Go!` in green with the start sound (`-setRaceMode startSound`, `GameFound.wav` by default) when the last ring is slide again. `Go!` stays for 2 s. The sounds are not spatial: every player hears them.

## When

| Moment                                       | What happens                                                                                       |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `goToLevel` / `goToNextLevel`                | `begin()`: tiles and countdown at once                                                             |
| team revival (`loseALifeAndRes`)             | `begin()`, once per level, after the fires are reset. Never in coop, where no team revival happens |
| game start                                   | `prepare()` with level 0's activation, `startCountdown()` once the last hero has appeared          |
| level ended or destroyed, `-setRaceMode off` | `stop()`: every tile still held gets its slide back, the text tag goes                             |

The race mode starts in the `all` level progression only, never in `allied` nor `solo`. A single hero's revival (`-revive`, autorevive) does not start it. A maker refreshing levels (`reloadAllLevels`, a `-smic` reload) does not start it either.

## Revival in coop

In coop (`globals.coopModeActive`), while the race mode is played, no hero revives another: no power circle, no revive by standing where a hero died. A dead hero revives by itself `autoreviveDelay` seconds after its death (1 s by default), as if another hero had saved it (`coopReviveHero`): at the last place it was seen alive on the ground of a slide or walk terrain (`Escaper.getLastSafeGround`, forgotten as it is taken elsewhere than by its own move, but for the cheat teleport `-t`; for a hero sliding async, read by its own machine and carried in its packets, so every machine has the same one once its death is applied; a hero that died in a static slide is first taken out of it, without the speed the lane gives back, so that the entry of the lane takes it again) - for want of one, where it died, moved out of the death terrain it died on - with the coop freeze, sound and invulnerability. It never counts among the dead heroes, so no life is lost and the team is never revived at the start: the countdown only comes back at a level start. The race mode turned off before the delay ends, the hero gets the usual power circle instead.

When the freeze ends and its slide is given back, the hero sets off again at the speed it died at, limited to 100% of the normal speed of the slide it is on (`Escaper.keepSpeedAfterRaceRevive`): a boost is lost, a slow speed kept, to win back with the slide speed control. The speed is the one it had when the revival began, which neither its death nor its revive changes. There is no setting for it any more: the former `speedAtRevive` of a save is ignored. Only when its speed answers that control (`isSlideSpeedControlled`: the control on, the hero sliding async, no static slide): otherwise nothing would bring it back up before the next slide terrain, so it keeps the normal speed.

The revival runs on a timer started by the death event, the same on every machine (`raceAutorevive` in `A_hero_dies_check_if_all_dead_and_sounds.ts`).

## Skills

Mario Kart style, in `RaceSkills.ts`: a hero sliding, alive, throws a **banana** and a **shell** by casting an ability of the map, `Aban` for the banana and `Ashe` for the shell, which MEC does not define: the map gives them their button, hotkey and tooltip. Base them on an instant ability without target that does not interrupt the order of the unit (Berserk, `Absk`), with no mana cost and no cooldown of their own, and without any art. Each is given to every hero while the race mode is played and its monster type is set (`skillBananaMonster`, `skillShellMonster`), and taken away otherwise, checked every 0.1 s: a hero made again, or a monster set, gets it within that time. A hero alive, sliding or not, raises a **shield** with a third ability, `Aref`, given to every hero while the race mode is played.

- **One cooldown per skill** (`skillBananaCooldown`, `skillShellCooldown`, `skillDefenseCooldown` for the shield, 20 s by default each). Each starts at the `Go!` of each race start, or at once when there is nothing to count down, and again at each cast of its skill only. They keep running while the hero is dead. A race being prepared (a level start, a team revival) resets them, the abilities then showing a cooldown of an hour until the `Go!`. The cooldowns are counted on timers every machine starts on the same turn, and shown on the abilities: every 0.1 s, a cooldown the engine started or ended by itself (a cast of a skill that cannot be used, a hero revived, an ability given again) is set back to the timer's. The `skillCooldown` of a save made when both skills shared one cooldown is ignored.
- **Ready**: nothing shows nor sounds when a skill gets ready. The `skillReadyAuraModel` and `skillReadySound` of a save made when an aura and a sound told it are ignored.
- **Banana**: an immobile monster laid behind where the hero slides to (behind where it looks, or in front on a mirror slide), just past the reach of the monster and the hero (immolation radius + hero collision + 16). It stays until it kills a hero - it then dies there, and its body goes 2 s later - until `skillBananaLifeTime` seconds have gone by (60 by default), or until the level ends or the team is revived at the start.
- **Shell**: a projectile (a `CasterShot`) thrown where the hero looks, from just past that same reach, at `skillShellSpeed` (at least 1.1, 1.5 by default) times the hero slide speed, never slower than `skillShellMinimumSpeed` (1 by default) times the normal speed of the slide the hero is on. It flies for `skillShellLifeTime` seconds (3 by default), straight, through everything. When it kills a hero it stops and dies there, its body going 2 s later, unless `skillShellCanPierce`.
- **Improved shell**: a shell touching a monster whose type has an improved shell (`-setMonsterImprovedShellTrigger <monsterLabel> true <improvedShellMonsterLabel>`) - the type itself is kept, so a renamed one is still found, saved by its label and forgotten when it is removed - their hitboxes touching, checked at each step of the shell - goes at once. If a hero alive on the thrower's level is ahead of it, a monster of the improved shell type takes its place, going the way it went, and homes in on the hero just ahead: of the heroes whose progression in the level (`PlayerLevelProgression`, the multiboard's) is higher than the thrower's, the one whose progression is the lowest, the lowest escaper id on a tie. It is turned towards that hero at every step (0.01 s), at the speed of the monster type touched (`-setMonsterImprovedShellSpeed`, 800 by default), from the place every machine agrees the hero is, carried ahead by the time the last packet about it took to come back (`getSyncedHeroAheadX`: each movement packet is stamped with the game clock of `Utils/GameClock.ts` as it is sent, and the delay read where it comes back is the same on every machine), for its life time (`-setMonsterImprovedShellLifeTime`, 5 s by default). A target dead or gone to another level, it flies on straight. An effect (`-setMonsterImprovedShellTargetEffect`, none by default) stays over the head of the target while it flies. It kills any hero it touches, its target or not, and dies there, its body going 2 s later, never piercing, and meets the bananas and shells as a shell does. The thrower first, the shell only goes. The monster touched stays. `HomingShot.ts` moves it, telling the chunks the step it just made at each step, its way being unknown in advance.
- **Shield**: for `skillReflectShieldDuration` seconds (3 by default), the `ManaShieldCaster` model of the human Mana Shield follows the hero, raised with its 3D sound. No banana nor shell, improved or not, kills the hero meanwhile, its own included: the contact is told as one that does not kill (`isRaceShielded` in `RaceSkillKills.ts`, set and cleared on every machine on the same turn, by the cast and a timer), so the machine of an async hero does not stop it either. Every 0.01 s, before the meetings, each shield acts on the bananas and shells of its hero's level within 80 of the hero's centre, their reach added: a shell, or an improved shell, going into it bounces off it as off an obstacle, put back on its edge (`reflectOffCircle`), an improved shell then homing in on nobody; a banana in it is pushed out of it straight away from the centre, at 150 a second, its place in the chunks told again. The centre is where every machine agrees the hero is, carried ahead as the improved shells read it (`getSyncedHeroAheadX`), so every machine bounces and pushes alike; the model alone follows the hero where its own machine sees it. A shield cast again replaces the one still up; it goes when its hero dies, a race is prepared, or the race mode is no longer played.
- **Meeting**: a shell and a banana, or two shells, two bananas, of the same level meeting - their hitboxes touching, from their immolation radius (at least 16) around their hitbox centre - both die there, as when they kill a hero, a piercing shell too. Checked every 0.01 s, the step of the shells, on every machine alike, in the order they were thrown.
- **Almost no immunity**: a hero can die of its own banana, and of its own shell 0.5 s after throwing it. The shell of a hero sliding async is placed from a guess of where the hero will be when the packet comes back - in a straight line, at the speed it had - which a hero turning or speeding up meanwhile is not: during those 0.5 s the shell does not touch its thrower, counted on a timer every machine starts on the same turn. It touches everybody else.

A cast reaches every machine on the same turn, and starts the cooldown of its skill at once. A hero every machine sees at the same place throws at once. A hero sliding as an effect is only where its own machine sees it: that machine sends where it is, where it looks, its slide speed and the time of a game clock (`MEC_RSK` packet), and every machine throws when the packet comes back. A shell then starts further by the ground the hero covered meanwhile, read on that game clock, which every machine agrees on. Every condition but readiness (race mode, alive, sliding, monster set) is asked again on receipt: one no longer met, the skill is not thrown, and its cooldown ends at once. A race prepared before the packet comes back forgets the cast.

A unit that killed a hero is told through `RaceSkillKills.ts`, a module importing nothing, called from the death by contact (`InvisUnit_is_getting_damage.ts`). It dies at once, so that it kills nobody else - a dead monster touches nobody, a contact told late by an async hero included - and is removed 2 s later.

## Tiles shared with the fire

The tiles held are marked in `BurningTiles`, as the fire's are. So a fire does not take them and never reads them as its sources: the fire reads the slide under them, so a burn terrain used by the race mode does not spread, whatever the order the fires and the race start are set in, a terrain save reloading the sources included. The `-smic` export, a terrain save's capture and a level's tile flood all read the slide each tile really is. A tile a fire already holds when the countdown starts is left to the fire, even when its burn terrain is the race's: the race only gives back the tiles it took itself. A tile painted over during the countdown keeps its new terrain.

## Command

`-setRaceMode(setrm) [<boolean> | <setting> [<value>] | <page>]`. Without a param, it tells every setting, cut into pages (a page number from 2 shows that page); with a setting alone, that one. `default` gives a setting back to the engine's own, which `-smic` then saves nothing for.

| Setting                                      | What it does                                                               |
| -------------------------------------------- | -------------------------------------------------------------------------- |
| `enabled <boolean>`, or `<boolean>` alone    | Off by default. Off, the countdowns going on stop at once                  |
| `deathTerrain <deathTerrainLabel>\|default`  | A death or burn terrain. Default: the first one registered                 |
| `startSound <soundFile>\|default`            | The sound at `Go!`. Default: `Sound\Interface\GameFound.wav`               |
| `autoreviveDelay <time>\|default`            | In coop, how long after its death a hero revives by itself. Default: `1` s |
| `skillBananaMonster <monsterLabel>\|default` | The banana. Default: none, no banana                                       |
| `skillBananaLifeTime <time>\|default`        | In seconds, for a banana that kills nobody. Default: 60                    |
| `skillShellMonster <monsterLabel>\|default`  | The shell. Default: none, no shell                                         |
| `skillShellSpeed <ratio>\|default`           | At least 1.1. Default: 1.5                                                 |
| `skillShellMinimumSpeed <ratio>\|default`    | Above 0, of the normal slide speed. Default: 1                             |
| `skillShellLifeTime <time>\|default`         | In seconds. Default: 3                                                     |
| `skillShellCanPierce <boolean>\|default`     | Default: off                                                               |
| `skillReflectShieldDuration <time>\|default` | In seconds, how long the shield lasts. Default: 3                          |
| `skillBananaCooldown <time>\|default`        | In seconds. Default: 20                                                    |
| `skillShellCooldown <time>\|default`         | In seconds. Default: 20                                                    |
| `skillDefenseCooldown <time>\|default`       | In seconds, the shield's. Default: 20                                      |
