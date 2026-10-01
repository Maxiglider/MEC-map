# Race mode

The race mode makes every hero set off at once: at each level start and each team revival, the slide leaving the start is death for 5 seconds, counted down at the start. Off by default, saved by `-smic`.

## Settings

`raceMode` (`src/core/04_STRUCTURES/RaceMode/RaceMode.ts`) is `{ enabled, deathTerrain, startSound, autoreviveDelay }`. `deathTerrain` is a `TerrainTypeDeath` or `undefined`, meaning the first death or burn terrain registered (the lowest id in the terrain type array, the same on every machine). A burn terrain is accepted: it does not spread from the race tiles (see below). A terrain that was set and then removed falls back to the default.

`-smic` saves it as `gameData.raceMode = { enabled, deathTerrain?: <label>, startSound?, autoreviveDelay? }`. It is loaded right after the terrain types, so the label is found among them. `deathTerrain`, `startSound` and `autoreviveDelay` are saved only when set: unset, a map follows the engine's default. An older save without `raceMode` keeps the current setting.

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

In coop (`globals.coopModeActive`), while the race mode is played, no hero revives another: no power circle, no revive by standing where a hero died. A dead hero revives by itself `autoreviveDelay` seconds after its death (1 s by default), as if another hero had saved it (`coopReviveHero`): where it died, moved out of the death terrain it died on, with the coop freeze, sound and invulnerability. It never counts among the dead heroes, so no life is lost and the team is never revived at the start: the countdown only comes back at a level start. The race mode turned off before the delay ends, the hero gets the usual power circle instead.

The revival runs on a timer started by the death event, the same on every machine (`raceAutorevive` in `A_hero_dies_check_if_all_dead_and_sounds.ts`).

## Tiles shared with the fire

The tiles held are marked in `BurningTiles`, as the fire's are. So a fire does not take them and never reads them as its sources: the fire reads the slide under them, so a burn terrain used by the race mode does not spread, whatever the order the fires and the race start are set in, a terrain save reloading the sources included. The `-smic` export, a terrain save's capture and a level's tile flood all read the slide each tile really is. A tile a fire already holds when the countdown starts is left to the fire, even when its burn terrain is the race's: the race only gives back the tiles it took itself. A tile painted over during the countdown keeps its new terrain.

## Command

`-setRaceMode(setrm) [<boolean> | enabled|deathTerrain|startSound|autoreviveDelay [<value>]]`. Without a param, it tells every setting; with a setting alone, that one. `default` gives a setting back to the engine's own, which `-smic` then saves nothing for.

| Setting                                     | What it does                                                               |
| ------------------------------------------- | -------------------------------------------------------------------------- |
| `enabled <boolean>`, or `<boolean>` alone   | Off by default. Off, the countdowns going on stop at once                  |
| `deathTerrain <deathTerrainLabel>\|default` | A death or burn terrain. Default: the first one registered                 |
| `startSound <soundFile>\|default`           | The sound at `Go!`. Default: `Sound\Interface\GameFound.wav`               |
| `autoreviveDelay <time>\|default`           | In coop, how long after its death a hero revives by itself. Default: `1` s |
