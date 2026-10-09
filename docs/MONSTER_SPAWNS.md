# Monster Spawns

A **Monster Spawn** is a zone-based, recurring monster generator — distinct from a hand-placed "Make" monster (`-createMonster`, `-createMonsterMultiPatrols`, `-createMonsterTeleport`, …, in `src/core/05_MAKE_STRUCTURES/Make_create_monsters/`). Where hand-placed monsters use one of the movement-strategy classes in `src/core/04_STRUCTURES/Monster/` (`MonsterSimplePatrol`, `MonsterMultiplePatrols`, `MonsterTeleport`, `MonsterNoMove`), **a Monster Spawn does not use any of those classes**. It periodically creates plain "immobile" monster units (`NewImmobileMonster`, `src/core/04_STRUCTURES/Monster/Monster_functions.ts`) and manually issues a single move order across its zone via `IssueMoveOrderForLongDistance`. This is a common point of confusion when reading the `Monster/` directory — spawn movement logic actually lives under `MonsterSpawn/` and `Region/`, not `Monster/`.

Core files:

- `src/core/04_STRUCTURES/MonsterSpawn/MonsterSpawn.ts` — the class itself.
- `src/core/04_STRUCTURES/MonsterSpawn/MonsterSpawnArray.ts` — per-`Level` collection, JSON (de)serialization.
- `src/core/04_STRUCTURES/MonsterSpawn/SimpleUnitRecycler.ts` — per-spawn unit-handle pool.
- `src/core/04_STRUCTURES/Monster/LongDistanceMoveOrder.ts` — waypoint-splitting movement, shared with other long-distance moves.
- `src/core/06_COMMANDS/Commands/4_make_spawns.ts` — the full `-...MonsterSpawn...` chat-command surface.
- `src/core/05_MAKE_STRUCTURES/Make_monster_spawn/` — the click-driven in-game creation/editing tools.

## Lifecycle

A `MonsterSpawn` is constructed with a label, a `MonsterType`, a `MECRegion` (the spawn zone — see [ARCHITECTURE.md](../ARCHITECTURE.md#mec-regions)), a spawn frequency, and a `MonsterDirectionMode` (`'straight' | 'random'`, see below).

- **`activate()`** — starts an `initialDelayTimer` (if `initialDelay` is set); once it fires, creates a WC3 `trigger` on a periodic timer event (`1 / frequency` seconds) whose action is the shared `MonsterSpawn_Actions` callback.
- **`deactivate()`** — destroys the spawn trigger, removes every currently-spawned unit (via `removeMonsterUnit`, not `destroy`ing them — see [Unit recycling](#unit-recycling)).
- **`pause(removeMonsters)` / `resume()`** — a paused spawn makes no monster: its spawn trigger and initial-delay timer are destroyed, and the monsters already walking go on to the end of their walk, unless `removeMonsters` removes them at once. `resume()` starts it again as `activate()` does, after its `initialDelay`. Called from map triggers on the spawn itself: `MEC_core.getLevels():get(level).monsterSpawns:getByLabel(label):pause(removeMonsters)`, then `:resume()`, `:isPaused()`. The pause outlives `refresh()`, and is set again at each start of the spawn's level from its saved `pausedByDefault` setting (`-setMonsterSpawnPausedByDefault`): paused if set, running otherwise. The spawns are activated before the level's `onStart` hooks run, so a trigger on the level start can resume a spawn paused by default.
- **`refresh()`** — `deactivate()` + `simpleUnitRecycler.reinit()` (hard-destroys pooled units) + `activate()`. Called automatically whenever the region, monster type, or timed-unspawn setting changes while the spawn is active.
- **`destroy()`** — `deactivate()`, detaches from the level's `MonsterSpawnArray`, destroys the unit recycler and every region (main + dead zones).

## Events (`MonsterSpawnEvent`)

A spawn's events pause or resume it when their condition happens, as terrain save events apply or unapply a terrain save: both extend `ToggleEvent` (`src/core/04_STRUCTURES/Events/ToggleEvent.ts`), which holds the conditions (`levelStart`/`levelEnd` of a level, `monsterTouch`/`monsterDeath` of a hand-placed monster), the `actionDelay` before the action, the `period` toggling the state, the `duration` reverting it once, and the lock of a touched monster, shown transparent while its event runs - kept `resetDelay` seconds more after the duration's revert, which only a `monsterTouch` event with a `duration` takes (`delay` was the name of `actionDelay` before, still read from saved data).

- **Actions** — `resume` or `pause` (`pause()` without removing the monsters walking).
- **No `onLvlEnd`** — a spawn stops when its level ends, and its events' cycles are cancelled with it (`stopEvents()`, from `MonsterSpawnArray.deactivate` and when a carried-over spawn stops). An event only acts while its spawn runs (`canFire`), so a `levelEnd` of its own level does nothing - unless the spawn is kept alive for the next level.
- **Locked once touched** — a `monsterTouch` event with no period nor duration stays locked after firing, its monster transparent, until its spawn stops with its level: pausing or resuming again would do nothing. With a duration, it is released by the revert, `resetDelay` seconds later if set.
- **Loading** — `MonsterSpawnArray.newFromJson` creates them unregistered; `LevelArray.newFromJson` hooks them once every level is loaded (`registerLoadedMonsterSpawnEvents`), a `levelStart` event being possibly of a level loaded after its spawn's.
- **Lookups** — by id and by targeted monster across every level's spawns: `LevelArray.findMonsterSpawnEventById` / `findMonsterSpawnEventsByMonsterId`, the latter fired with the terrain save events by `onEscaperTouchingMonster` and `Terrain_save_monster_death`.

## Spawn tick (`MonsterSpawn_Actions`)

On every tick (module-level function, keyed by trigger handle ID via `MonsterSpawn.anyTrigId2MonsterSpawn`):

1. Aborts if `currentGroupSize + spawnAmount` would exceed the hardcoded cap `MAXIMUM_SPANWED_MONSTERS_SIMULTANEOUSLY = 500`, or if the spawn's `MECRegion` is missing.
2. If `timedUnspawn` is set, computes a `forcedDistance` (`monsterSpeed * (unspawnTime + 2)`) so the unit's movement order stops roughly where it should be despawned — the `+2` seconds is explicit slack "to be sure that the monster will be unspawned before reaching the end of their movement".
3. Loops `spawnAmount` times, each iteration:
    - Sets `spawnIndex` on the spawn (consumed by the offset math below).
    - Asks the `MECRegion` for a `{startX, startY, endX, endY}` pair via `generateStartAndEndPoints(this)` (see [Positioning](#positioning-within-the-zone)).
    - Creates or recycles a unit via `createMob()`.
    - Issues a move order from start to end via `IssueMoveOrderForLongDistance` (see [Movement](#movement-longdistancemoveorder)).
    - If `timedUnspawn` is set, starts a one-shot timer that calls `removeMonsterUnit` when it expires.
    - Starts watching what the unit crosses on its line (`watchWalk`, see [Zone exit and dead zones](#zone-exit-and-dead-zones-spawnwalkwatch)).

## Zone exit and dead zones: `SpawnWalkWatch`

A spawned unit is removed as it leaves its spawn zone (unless `timedUnspawn` removes it), and hidden while inside a dead zone. The zone and the dead zones used to watch every unit of the spawn every 0.05 s, as MEC regions. A spawned unit walks a straight line, though — no pathing, every waypoint of its order on that line — so `SpawnWalkWatch` (`src/core/04_STRUCTURES/MonsterSpawn/SpawnWalkWatch.ts`) works out, when it starts, where that line crosses each of them: every `MECRegion` is convex, and `getSegmentInsideInterval` gives the stretch of a segment inside it (clipping by each side for the `TrapezeRegion` family, the circle equation for `CircleRegion`). The crossings are ordered along the line; the unit's progress is its position projected on it, checked only when it can be reaching the next crossing, on the same planned checks as the waypoints (`PlannedChecks.ts`, see [Movement](#movement-longdistancemoveorder)).

The ends of the parts of a walk cut by `-setMonsterSpawnMoveSpeeds` (each part walked at its own speed) are crossings of the same line, measured from where the unit set off; the spawn used to look at all its monsters every 0.05 s for them.

The dead zones a unit is in are counted rather than tested again at each crossing, so that the shape of a region never leaves a unit hidden: it is hidden as it enters its first one and shown as it leaves its last. Adding or removing a dead zone watches every walking unit again from where it stands. A unit whose corpse is removed counts as leaving its zone, as the region watch saw it.

## Positioning within the zone

`MECRegion.generateStartAndEndPoints(monsterSpawn?)` is the polymorphic entry point; the base `MECRegion` throws "not implemented", `LineRegion` overrides it with a simple case (a line has no width to offset across), and **`TrapezeRegion` provides the real algorithm**, inherited by `ParallelogramRegion` → `RectangleRegion` → `HorizontalRectangleRegion` (the class hierarchy for every "wide" shape). A zone conceptually has a "start line" (one edge) and an "end line" (the opposite edge); a spawned unit walks from a point on the start line to a point on the end line.

Two independent axes control where on those lines a unit spawns/walks to:

- **`monsterDirectionMode` (`'straight' | 'random'`)** — without a `fixedSpawnOffset`, the start-line point is a uniform random offset. In `'straight'` mode the end-line point uses the _same_ relative offset (the unit walks straight across); in `'random'` mode the end-line point gets an independently random offset (the unit can walk diagonally to anywhere on the far side). This is the `-setMonsterSpawnMonsterDirectionMode` command, and is the mechanism behind the changelog entry "spawned monsters can move to a random location on the other side of the spawn".
- **`fixedSpawnOffset` (`number | 'auto' | undefined`)** — when set, positioning becomes deterministic instead of random, via `calcValOffset`/`calculateNextNewSpawnVal`:
    - `'auto'`: with `spawnAmount === 1`, always centered; with more, evenly distributes `spawnAmount` units across the start line.
    - a fixed number: each new spawn (or, if `spawnOffset` is also set, each unit _within_ one spawn cycle) advances along the line by that amount from `lastSpawnVal`.
    - **`fixedSpawnOffsetBounce`**: when the running offset would go out of the line's bounds, it reflects back (ping-pong) instead of wrapping, flipping an internal `bouncing` flag.
    - **`fixedSpawnOffsetMirrored`**: alternates spawns between the offset position and its mirror image on the opposite side of the line.
- **`spawnOffset`** — separately, the distance _between_ individual units when `spawnAmount > 1` (multiple units created in the same tick).

`forcedDistance` (set internally when `timedUnspawn` is active, see above) overrides the computed end point after the fact: it recomputes the end point along the same direction angle but at a fixed distance from the start point, on **both** the random and fixed-offset code paths.

Points returned with `ephemeral: true` are pooled `MemoryHandler` objects the caller must `destroyObject()` after use (see `MonsterSpawn_Actions`'s `MemoryHandler.destroyObject(startAndEndPoints)` call) — the persistent zero-offset case (`LineRegion` with no `forcedDistance`) instead returns a long-lived, non-ephemeral object owned by the region.

## Movement: `LongDistanceMoveOrder`

`IssueMoveOrderForLongDistance(unit, x, y, autoDestroy?)` (`src/core/04_STRUCTURES/Monster/LongDistanceMoveOrder.ts`) is not spawn-specific — it's a general utility, but it's how every spawned monster moves:

- If the destination is within `Constants.MAX_DISTANCE_PER_MOVE_ORDER`, it issues a single WC3 `move` order directly and returns `true`.
- Otherwise it returns a `LongDistanceMoveOrder` instance (pooled via `MemoryHandler.getEmptyClass`), which pre-computes evenly-spaced waypoints between start and destination, and sends the unit to the first one through an `ArrivalWatch` (`src/core/04_STRUCTURES/Monster/ArrivalWatch.ts`). Once the unit is within 32 units of the waypoint, it is sent to the next one — repeating up to the destination, where the order self-destroys (unless `autoDestroy` was `false`).

`ArrivalWatch` is shared with `MonsterMultiplePatrols`. It does not watch its unit continuously: one 0.05 s timer checks each watch when its unit can be about to arrive, worked out from the distance left and its current move speed (90% of that time, at most 1 s), and plans the next check from there if it has not. That is a few checks per leg, where the MEC region that used to follow each unit was tested 20 times a second (some 210 ms of every second for 4000 units, `-debugWaypointWatchBench`). A check also gives the `move` order again to a unit that is neither walking nor there, so a unit whose order was lost does not stay standing at a waypoint; nothing is meant to stop it, so that is told in orange, once a walk, whenever an admin is in the game. A dead unit is no longer watched: a monster killed comes back as a new unit, sent walking again. Checks are kept by tick in arrays walked by index, so every machine goes through them alike.

This is the mechanism behind the "long patrols... automatically split monster movement orders into several little moves" changelog entry — it's what makes very long spawn-zone crossings not silently fail or move only partway (a raw WC3 point-move order given too much distance in this engine doesn't behave as if the whole journey were one order).

A 10-second recurring timer (`init_LongDistanceMoveOrder_garbageCollector`) sweeps the live `LongDistanceMoveOrder`s and destroys those created with `autoDestroy` whose unit has died. It leaves the others to their owner: a spawn destroys its monsters' orders in `removeMonsterUnit`, and an order destroyed behind its back went back to the pool, was handed to another monster, and was then destroyed by the spawn — leaving that other monster standing at a waypoint.

## Unit recycling

`SimpleUnitRecycler` (per-`MonsterSpawn` instance) is a **pool of real WC3 unit handles**, distinct from and complementary to the generic `MemoryHandler` table-pooling system (see [docs/MEMORY_HANDLER.md](./MEMORY_HANDLER.md)) — this one avoids `CreateUnit`/`RemoveUnit` overhead specifically.

- `removeUnit(u)`: hides the unit (`ShowUnit(u, false)`) and marks it **unavailable for `UNIT_UNAVAILABLE_TIME = 10` seconds** before it can be reused — the comment notes this window exists "in case of movement effect following the unit", i.e. to let any lingering visual/death effect finish before the same unit handle silently teleports elsewhere for reuse.
- `getUnit()`: pops an available unit from the pool (if any) and re-shows it; `MonsterSpawn.createMob()` falls back to actually creating a new unit only when the pool is empty.
- `reinit()` (used by `MonsterSpawn.refresh()`): hard-destroys every pooled unit, available or not, and clears timers — used when the spawn's configuration changes enough that recycled units could no longer be valid (region, monster type).

## Dead zones (hide regions)

A spawn can own multiple **hide regions** (`hideRegions: { [regionId]: MECRegion }`, a `MemoryHandler`-pooled object), created in-game via `-createMonsterSpawnDeadZone` / removed via `-deleteMonsterSpawnDeadZones`. While a spawned unit is inside one of its spawn's hide regions (see [`SpawnWalkWatch`](#zone-exit-and-dead-zones-spawnwalkwatch) for how that is known):

- `ShowUnit(monsterUnit, false)` and `UnitRemoveAbility(..., FourCC('Aloc'))` as it enters the first — hidden and no longer able to kill (the `Aloc` ability, re-added on exit, is what makes a monster lethal-on-touch elsewhere in the engine).
- As it leaves the last, visibility/lethality is restored **only if** the unit is still inside the spawn's main region — overlapping dead zones are handled correctly.

`getMostLittleHideRegionAtPosition(x, y)` returns the smallest-area hide region containing a point, used by the "remove one at a time by clicking" flow (`-deleteMonsterSpawnDeadZones ... clicks`) so clicking in an overlap removes the most specific region first.

## Hooks

`createMob()` runs two hook points around unit creation (combining level-scoped and global hooks via `CombineHooks`, see [ARCHITECTURE.md](../ARCHITECTURE.md#hooks)):

- **`onBeforeCreateMonsterUnit`**: each registered hook receives `{mt}` and can return `false` to cancel spawning this unit entirely, or `{unitTypeId}` to override which unit type gets created (via `Monster.forceUnitTypeIdForNextMonster`, consumed once by `NewImmobileMonster`). Only applies to freshly-created units — the code has a `// todo` noting that a _recycled_ unit currently ignores `forceUnitTypeId`.
- **`onAfterCreateMonsterUnit`**: each hook receives `{mt, u}` for post-creation side effects.

## Persistence (JSON)

`MonsterSpawn.toJson()` / `MonsterSpawnArray.newFromJson()` round-trip every configuration field (label, monster type label, `MECRegion`, frequency, spawnAmount, initialDelay, timedUnspawn, direction mode, offsets, bounce/mirror flags, `keepAliveForNextLevel`, `pausedByDefault`, hide regions) — this is what the [smic pipeline](./SMIC_PIPELINE.md) exports and what level-loading reconstructs from.

`newFromJson` also supports an **old JSON format** for backward compatibility with pre-MECRegion-refactor maps (`ms.mecRegion === undefined`): `generateMecRegionFromOldJsonFormat` reconstructs an equivalent `MECRegion` from the old flat fields (`sens` direction string/angle, `spawnShape` of `'line' | 'point' | 'region'`, raw min/max or click coordinates), including a `-0.5` second adjustment to `timedUnspawn` to compensate for an old, now-removed fixed "delay between spawn and movement" behavior.

## In-game creation & editing (the "Make" tools)

`MakeMonsterSpawn` (`src/core/05_MAKE_STRUCTURES/Make_monster_spawn/MakeMonsterSpawn.ts`) extends the generic click-driven `MakeMECRegion` base (shared by every region-drawing tool in the engine, not spawn-specific). `-createMonsterSpawn <label> <monsterLabel> <kind> [frequency] [straight|random]` maps a `kind` (`up|down|left|right|line|rect|parallelogram|trapeze`) to the right `MakeMECRegionMode` and starts the click flow; once enough clicks are made, `onMECRegionCreated` instantiates the real `MonsterSpawn` and activates it. `MakeSetMonsterSpawnZone` (`-setMonsterSpawnZone`) reuses the same click flow to redefine an existing spawn's region in place. `MakeMonsterSpawnHideRegion` / `MakeMonsterSpawnRemoveHideRegion` do the equivalent for dead zones, each pushing an undo entry via `escaper.newAction(...)` (`MakeLastActions/MakeMonsterSpawnHideRegionAction.ts` / `MakeMonsterSpawnRemoveHideRegionAction.ts`).

## Command reference

Don't hand-transcribe the full list — run `yarn generate-help` (see [CLAUDE.md](../CLAUDE.md)). All monster-spawn commands are `'make'`-tier, defined in `src/core/06_COMMANDS/Commands/4_make_spawns.ts`:

| Command                                                                 | Purpose                                                                                                                    |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `createMonsterSpawn` (`crmsp`)                                          | Create a new spawn: label, monster type, zone kind, optional frequency (0.01–30) and direction mode.                       |
| `setMonsterSpawnLabel` (`setmsl`)                                       | Rename.                                                                                                                    |
| `setMonsterSpawnMonster` (`setmsm`)                                     | Change which `MonsterType` it spawns.                                                                                      |
| `setMonsterSpawnZone` (`setmsz`)                                        | Redefine the zone shape/position via clicks.                                                                               |
| `setMonsterSpawnFrequency` (`setmsf`)                                   | Spawn ticks per second (0.01–30).                                                                                          |
| `setMonsterSpawnAmount` (`setmsa`)                                      | Units created per tick (1–500).                                                                                            |
| `setMonsterSpawnOffset` (`setmso`)                                      | Distance between units within one tick (0–16384).                                                                          |
| `setMonsterSpawnFixedSpawnOffset` (`setmsfso`)                          | Deterministic spacing between spawns, a number or `"auto"` (0–16384).                                                      |
| `setMonsterSpawnFixedSpawnOffsetBounce` (`setmsfsob`)                   | Toggle ping-pong at zone bounds (requires fixed offset).                                                                   |
| `setMonsterSpawnFixedSpawnOffsetMirrored` (`setmsfsom`)                 | Toggle mirrored alternation (requires fixed offset).                                                                       |
| `setMonsterSpawnInitialDelay` (`setmsid`)                               | Seconds before the spawn starts ticking (1–10).                                                                            |
| `setMonsterSpawnPausedByDefault` (`setmspbd`)                           | Paused at each start of its level, until a trigger resumes it (`resume()`).                                                |
| `setMonsterSpawnTimedUnspawn` (`setmstu`)                               | Auto-despawn after N seconds instead of on zone-leave (0 disables).                                                        |
| `setMonsterSpawnMonsterDirectionMode` (`setmsmdm`)                      | `straight` or `random` (no effect on `line` zones).                                                                        |
| `createMonsterSpawnEvent` (`crmse`)                                     | Event resuming/pausing the spawn: `lvlStart`\|`lvlEnd`\|`mobTouch`\|`mobDeath`, actionDelay, period, duration, resetDelay. |
| `editMonsterSpawnEvent` (`emse`)                                        | Edit an event's action, timings, level or monster, or enable/disable it.                                                   |
| `removeMonsterSpawnEvent` (`remmse`)                                    | Remove an event.                                                                                                           |
| `changeEventMonsterSpawn` (`chems`)                                     | Move an event to another spawn of the level.                                                                               |
| `displayMonsterSpawnEvent` (`dmse`)                                     | List events (by spawn, level or all), or one in detail.                                                                    |
| `createMonsterSpawnDeadZone` (`crmsdz`)                                 | Add a dead/hide zone (`horizRect`\|`rect`\|`parallelogram`\|`trapeze`\|`circle`\|`line`).                                  |
| `deleteMonsterSpawnDeadZones` (`delmsdz`)                               | Remove dead zones, one-by-one (`clicks`, smallest-area priority) or `all`.                                                 |
| `displayMonsterSpawns` / `displayMonsterSpawnsDetailled` (`dms`/`dmsd`) | Paginated listing for the current level.                                                                                   |
| `deleteMonsterSpawn` (`delms`)                                          | Remove entirely.                                                                                                           |
