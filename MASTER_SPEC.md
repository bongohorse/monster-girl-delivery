# Monster Girl Delivery — Master Spec

**Document status:** Living product/game specification  
**Project status:** Pre-Production  
**Current phase:** M5 complete; Product Gate A decided; M6 in progress  
**Current version:** `0.5` (`package.json`: `0.5.16`)

**Human role:** Game Director / Product Owner  
**Coding-agent role:** Implementation / Engineering

> [!IMPORTANT]
> This file owns **durable product and game decisions**. It does not own milestone sequencing, technical architecture/tooling, development commands, or AI workflow. See [`docs/README.md`](docs/README.md) for the canonical source-of-truth map.

## 0. Decision states

Use these labels consistently:

- **DECIDED** — approved project decision; do not change without the Game Director.
- **PROTOTYPE** — temporary starting value; subject to playtesting.
- **EXPERIMENT** — intentionally undecided; test before locking.
- **TBD** — not decided yet.
- **FUTURE** — valid direction/possibility outside current scope.
- **OUT OF SCOPE** — explicitly not being built unless the Director reopens it.

Never turn `PROTOTYPE`, `EXPERIMENT`, `TBD`, or `FUTURE` into a permanent rule without an explicit decision.

---

## 1. Project vision

**Working title:** Monster Girl Delivery

**Release core genre — DECIDED:** 2D endless sidescroller / one-button flight arcade game with optional in-run parcel deliveries. Character collection and Gallery remain later systems.

**Release core fantasy — DECIDED:** Control a monster-girl courier through an increasingly dangerous cityscape. Hold to thrust upward, release to fall, dodge hazards, collect coins, and choose optional parcel delivery routes while surviving as long as possible. Graze remains a run-local skill/risk layer; later collection/Gallery systems are separate decisions.

### Design pillars

1. Easy to understand immediately.
2. Responsive, satisfying one-touch movement.
3. Fair but demanding hazards.
4. Short, repeatable runs.
5. Risk/reward through Graze as the current M5 prototype skill layer.
6. Failure presentation should be entertaining/readable and lead quickly into another run rather than feeling like a hard interruption.
7. Collectible placement should help teach/guide movement and communicate optional risk where appropriate, not merely scatter rewards randomly.
8. Preserve the small permanent input vocabulary; future temporary modes may reinterpret the same controls rather than accumulating permanent buttons/mechanics.
9. Strong anime/chibi monster-girl identity.
10. Fast iteration for the Game Director.
11. Maintainable, deterministic implementation where practical.

Optional in-run parcel deliveries are approved release-core direction under Product Gate A below. A separate finishable Delivery Mode, deeper cargo rules, Companions, HQ systems, and other extensions remain deferred until explicitly promoted from [`docs/BACKLOG.md`](docs/BACKLOG.md).

### Release/version model — DECIDED

MGD uses milestone-aligned pre-release versions: M0=`0.0`, M1=`0.1`, continuing in `0.1` steps through M9=`0.9`, with M10=`1.0`. Version `1.0` is the first release milestone.

The visible product version tracks the latest **completed** milestone. Package metadata uses the SemVer-compatible three-component equivalent (`0.4.0`, `0.5.0`, …, `1.0.0`). Work toward a milestone does not claim that milestone's version before its exit gate passes. A patch release such as `0.5.1` delivers an in-progress build for testing and claims no milestone.

By M10 / `1.0`, the core game and core arcade loop must be clean, coherent, stable, and release-ready. M10 is a final release gate, not a new large feature-expansion milestone. Detailed sequencing and milestone scope remain owned by [`docs/ROADMAP_NEU.md`](docs/ROADMAP_NEU.md).

---

## 2. Platform strategy

### DECIDED

MGD is a **mobile game**. Its product audience and release targets are Android and, later, iOS. A browser/desktop version is not an independently supported product target under the current direction.

Priority order:

1. **Android first:** gameplay, touch UI, visual readability, lifecycle behavior and performance acceptance are driven by representative real Android phones/tablets and the packaged app.
2. **Browser for development and preview:** retain fast iteration, debugging, automated browser integration checks and convenient preview/test distribution. Browser success is supporting evidence, not Android device acceptance.
3. **iOS later:** preserve practical shared-code/platform boundaries, but defer dedicated iOS packaging, infrastructure and device acceptance until focused work is assigned. Missing iOS hardware/evidence does not block unrelated Android progress and does not count as iOS validation.
4. **Desktop/Steam and an independent web release are deferred:** add platform-specific UX, browser-support matrices or separate product/distribution requirements only through an explicit Director decision.

One gameplay codebase remains the source for target platforms where practical. This platform priority does not authorize an engine rewrite or speculative iOS abstractions. Technical stack and native boundaries remain owned by `ARCHITECTURE.md`.

### Orientation

- **Landscape — DECIDED** for the current core game.
- Core spatial flow reads **left → right**.
- Landscape was selected after the Director accepted the M1 smartphone/tablet evidence recorded in [`docs/milestones/M1-device-report.md`](docs/milestones/M1-device-report.md).
- **A modern phone in landscape is the reference view.** Portrait play is rejected (Director, 2026-12-24): a portrait screen pauses the run and asks the player to turn the phone.

### FUTURE

- iOS packaging and release, after the Android focus.
- Desktop/Steam packaging or an independently supported browser product, only if explicitly promoted.
- Additional PWA capabilities if they later solve an approved distribution/product need; the existing web preview does not establish a separate product target.

### OUT OF SCOPE for current development

- platform-specific monetization;
- store-specific content variants;
- store compliance implementation before release preparation.

Technical stack and architecture decisions are owned by [`ARCHITECTURE.md`](ARCHITECTURE.md).

---

## 3. Core input and gameplay loop

### DECIDED input

The player uses one core action:

- Hold touch / mouse / Space → thrust upward.
- Release → thrust stops and gravity pulls downward.

The same action must flow through the platform-independent input abstraction.

### Current implemented M5 arcade loop

```text
Start Run
  ↓
Fly / Dodge / Collect / Graze
  ↓
Survive
  ↓
Crash / Authoritative Run End
  ↓
Short readable/entertaining fail-state presentation
  ↓
Results / Basic Run Rewards / Records
  ↓
One-action Restart
```

M5 parent Issue #197 records the completed arcade-loop implementation and acceptance trail. Foundational focused work is tracked by #198 (score/result snapshot/basic rewards), #90 (Graze), #84/#227 (collectible paths and visible pickups), #85 (fail-state/retry), and #223 (integrated deterministic lifecycle evidence).

### DECIDED release core — Product Gate A (#486, 2026-09-27)

- **Endless-first for 1.0:** the M5 one-button Endless arcade loop is the primary release game. Surviving, distance in meters, collecting coins, and avoiding hazards remain meaningful without a delivery.
- **Delivery within Endless:** optional parcels appear as touch pickups along the run. The courier carries at most one active parcel. After a tunable distance, a recipient appears; a clear advance arrow shows their height. Flying through a generous marked region delivers the parcel automatically without extra input.
- **Fair approach:** accepted delivery placements guarantee a hazard-free approach to the handoff with enough notice to reach its height. They preserve the existing fairness and one-button input contract.
- **Miss and death:** missing a handoff briefly throws the parcel behind the courier and ends only that attempt. The run continues without a coin penalty. Death ends the run as before; an unfinished parcel earns no bonus. Another parcel may appear after a tunable interval, not immediately.
- **Rewards and results:** count completed deliveries regardless of missed attempts. At run end, each completed delivery grants bonus coins, even when the run ended in death. Bonuses rise with completed-delivery count up to a cap; 100 → 150 → 225 coins are illustrative **PROTOTYPE** values. A brief, accelerating result sequence shows deliveries one by one; one tap may reveal the full result instantly without changing the authoritative total. Distance remains distance in meters, not delivery "points".
- **M6 slice boundary:** demonstrate one optional pickup → advance cue → safe handoff or miss → run end → bonus-results path in a representative Endless run. Final economy balance and a large delivery-content catalog are not required.
- **Deferred:** a separate finishable Delivery/Story Mode with a world map and authored levels is outside the current 1.0 release-core plan and remains a later product decision. Parcel stacks, variable types/weight or carrying physics, extra milestones at three or ten deliveries, deep economy/meta, Gallery mechanics, and a production-scale delivery system are outside this decision.

These are approved product rules and slice boundaries, not claims that the M5 build already implements parcels. Focused M6 Issues must own implementation and evidence.

### DECIDED M5 replay principles

- **Death is entertainment:** failure is part of the arcade experience, not an abrupt static stop.
- **One-action retry:** ordinary death must not require a main-menu round trip before the next run.
- **Failure still feels productive:** the results flow should expose meaningful authoritative run feedback even before the later meta economy exists.
- Presentation-only post-death motion must not silently extend authoritative distance, score, rewards, RNG state, or other gameplay state.

### Run length

**TBD.** Short repeatable runs are the intent. Do not hardcode a final target duration yet.

---

## 4. Player physics

### PROTOTYPE tuning

```text
gravity          = 780 px/s²
thrust           = 1850 px/s² upward
maxFallVelocity  = 580 px/s
maxRiseVelocity  = 600 px/s upward
baseScrollSpeed  = 300 px/s, rising to 2x by 4.7 km and on to 3x by 15.5 km
```

These values are prototype tuning and must remain configurable where the current Director tooling supports them. They are measured from the Director's reference recording (2026-12-24): from street to ceiling in about 0.85 seconds and down again in about 0.95, so every tap is a small, readable arc. The run starts calm and becomes clearly fast within the first two minutes. The courier is about 68 px tall and stands at three tenths of the screen width, so the hazards ahead and what she leaves behind both have room.

### PROTOTYPE — M5 speed-coupled flight authority

The M5 gameplay-feel pass keeps the existing one-button analytical flight model, but live effective
flight authority follows the same capped difficulty-speed progression as world movement only
partially. Director playtesting showed that full linear velocity scaling plus squared acceleration
made late-run flight too twitchy. The current prototype therefore applies 20% of the world-speed
increase to rise/fall velocity caps and 45% to gravity/thrust acceleration, after the Director found
that the controls could not keep up at high speed (2026-12-24). Speed and derived
flight-authority changes still use the existing deterministic safe transition boundary, and
reachability/transition validation consumes the same active tuning as gameplay. Exact response gains
remain **PROTOTYPE** and require real-device playtesting.

### DECIDED principles

- Physics is frame-rate independent.
- Time-based movement uses elapsed simulation time.
- `TimeService` supplies the authoritative simulation delta.
- Inactive/background time must not produce physics teleportation.
- Floor and ceiling are currently safe boundaries.
- Hazard collision is the initial lethal condition.

---

## 5. Viewport, scaling, and devices

### DECIDED

The current product must adapt to representative Android phone/tablet viewports, safe areas and supported window changes. Foldable/windowed layouts matter where included in the agreed target-device envelope; exact minimum devices remain TBD under §19.

Browser development/preview must retain working resize and integration behavior, but desktop-browser layouts do not establish a separate product-support matrix. Apply iOS device/layout acceptance when that later target enters focused scope, according to [the platform strategy](#2-platform-strategy).

Physical screen size must not directly determine gameplay fairness.

Landscape is the core target orientation, but viewport systems must still handle resize and different Landscape aspect ratios.

### PROTOTYPE — one landscape stage

Every device shows the same flight corridor at the same relative size, composed for a modern phone in landscape: the stage is 480 logical units high and at least 1,000 wide. Wider phones see more road ahead. Narrower windows, such as 16:9 desktop windows and tablets, keep the full width and gain scenery above and below the corridor instead of flight room.

This replaces the earlier dynamic vertical flight room, in which taller windows raised the ceiling. That version made tablets and desktop windows a different and weaker game.

### Fairness principle

Additional visible area must not accidentally grant a large reaction-time advantage.

Generated hazard approach scheduling uses a typed **PROTOTYPE** reaction-time constraint converted to logical distance from authoritative scroll speed. It does not use physical viewport width as its fairness authority. Individual-pattern and consecutive-transition reachability are pure logical M4 validation layers and likewise do not use physical viewport dimensions.

### Safe-area principle

UI must account for cutouts, notches, rounded corners, and home indicators. Gameplay world geometry and UI safe area are separate concerns.

---

## 6. Input behavior

### DECIDED

All gameplay input goes through `InputService`.

Supported sources:

- touch/pointer;
- mouse;
- keyboard Space.

Requirements:

- touch/pointer handling tracks active pointer identity where needed;
- thrust lasts as long as any finger is down that began on the game, so a player can change thumbs;
- cancellation/lifecycle interruption releases held input safely, and neither starts nor repeats a run;
- UI/debug interaction can block gameplay input explicitly;
- gameplay entities do not create parallel raw device-input paths.

---

## 7. Mobile/browser lifecycle

### DECIDED

The game must safely handle:

- visibility changes;
- focus loss;
- app/browser backgrounding;
- resume;
- resize/orientation changes.

A paused/inactive application must not accumulate a giant simulation delta.

**PROTOTYPE:** losing the app during a run turns into an ordinary pause. Continuing counts 3, 2, 1 over the visible, frozen run, about 1.4 s in total. A finger that is already down gives thrust from the first frame, and any further interruption returns to the pause.

---

## 8. Hazards and fairness

### Implemented M2 foundation

M2 delivered:

- one deterministic placeholder hazard type;
- explicit player/hazard collision;
- prototype run-death state;
- restart path;
- Landscape validation.

M3 extended this foundation with deterministic seeded pattern generation, explicit prototype fairness validation, bounded logical spawn scheduling, and a live generated hazard stream. The catalog, geometry, fairness constraints, retry bounds, and stream distances remain **PROTOTYPE**.

M4 adds a reusable logical lifecycle for telegraphed hazards: Warning → Lock → Active → Expired. Warning and Lock are safe, Active is the only lethal phase, and targets sampled during warning freeze at the Lock boundary. Phase timing consumes simulation delta already normalized by `TimeService`; wall-clock timers and presentation callbacks do not own gameplay state. Each update crosses at most one boundary so an unexpectedly large delta cannot skip required safe phases, while unused boundary time carries forward for normal frame-rate independence. Collision is evaluated continuously over the Active portion of each simulation step under the [technical collision policy](ARCHITECTURE.md#5-time-authority-and-simulation-step-policy), and Phaser graphics only reflect logical state. The first concrete **PROTOTYPE** use, a non-reactive one-shot timed pulse, is retired; the screen Laser with phases of its own took its place in M5. Phase durations, warning geometry, and placeholder presentation remain configurable prototype values rather than final content or art.

The second concrete **PROTOTYPE** use is a reactive target-lock strike, the Missile. During Warning it samples the player's logical vertical position, constrained to an authored target band. At Lock the effective target freezes; later player movement cannot change it. Active sends the Missile from the right edge of the screen to the left at the locked height, then Expired becomes safe. It does not home in after Lock.

M4 also adds a typed geometric hazard behavior boundary and one **PROTOTYPE** persistent moving example. Pattern entries and spawned hazards carry a serializable geometric behavior identity. The vertical-patrol example follows a deterministic triangle wave derived from authoritative logical run distance and its immutable spawn anchor, so pause and same-seed replay remain coherent without a second timer or random source. Its full swept extent must pass the existing pattern-fairness validator, and its resolved position uses the shared logical collision rule. Movement values and placeholder graphics remain **PROTOTYPE** rather than final hazard tuning or art.

### FUTURE

Potential hazard families may later include:

- static obstacles;
- dynamic obstacles;
- projectiles/interceptors;
- warning indicators;
- barriers/lanes;
- moving hazards.

### DECIDED fairness principles

Generated hazard content must eventually respect explicit constraints such as:

- minimum reaction time;
- reachable player movement;
- safe corridor dimensions;
- unsafe overlapping combinations;
- warning/lock/impact timing where relevant.

The game must not rely on unconstrained random placement.

MGD does not deliberately weaken these guarantees to create a feeling of manufactured unfairness. Procedural play may be unpredictable, demanding, and occasionally brutal, but accepted content must remain consistent with the approved logical fairness/reachability/readability model.

---

## 9. Graze

### DECIDED M5 direction — implemented prototype

Graze is the active M5 risk/reward near-miss mechanic implemented under Issue #90 and the authoritative run-event/consequence boundaries established before M5.

Concept:

```text
Core hitbox       → collision / death
Outer Graze zone  → near miss / reward
```

A hazard/projectile should normally reward a Graze only once per approved logical pass/contact contract. Exact event semantics consume the authoritative M5 run-event decision rather than being reconstructed from presentation.

Graze is optional skill/risk. A pattern must not require Graze merely to satisfy survival fairness.

Exact hitbox dimensions, score/reward values, and presentation remain **PROTOTYPE / non-final** and may still be tuned through M5 acceptance.

Scheduling belongs in [`docs/ROADMAP_NEU.md`](docs/ROADMAP_NEU.md) and parent Issue #197.

---

## 10. Procedural generation, seeds, difficulty, and pacing

### Implemented M3 foundation

Gameplay runs are reproducible through an explicit seed/state model:

```text
seed
run distance/state
pattern index
PRNG state
```

Implemented generation flow:

```text
Seed / Run State
      ↓
Pattern Generator
      ↓
Pattern Validator
      ↓
Spawner
```

Gameplay generation uses the dedicated seeded gameplay PRNG rather than `Math.random()`. Pattern selection, fairness validation, and spawn scheduling remain separate responsibilities, and only accepted patterns enter the live logical spawn stream.

Large randomized test samples are useful evidence but do not mathematically prove every future seed safe.

The current pattern catalog, fairness constraint values, retry limits and stream-window values are **PROTOTYPE**. Every run gets a random seed, the first one after opening the game included. M3 validation evidence is recorded in [`docs/milestones/M3-seeded-run-validation.md`](docs/milestones/M3-seeded-run-validation.md).

M4 hazard approach scheduling derives its logical look-ahead distance from minimum reaction seconds × authoritative scroll speed. Existing scheduled hazards remain at immutable logical positions when speed changes. A requested change waits until accepted content has cleared, leaving the current applied speed authoritative, and then moves only the unscheduled cursor far enough to preserve the new minimum. Viewport width is not a gameplay input. The reaction-time value remains **PROTOTYPE**.

The integrated M4 live policy defers speed changes in either direction and flight-tuning changes until accepted content has cleared, leaving recovery space so pending changes can apply. Deferred encounters must preserve the current reaction horizon, and recoverable fairness rejection must not permanently end generation. Live transition checks retain representative trajectories that survive the accepted hazard geometry; the bounded sampling remains **PROTOTYPE** and may conservatively reject playable content. See `ARCHITECTURE.md` for state and timing ownership.

M4 pattern validation also checks whether a geometrically open corridor intersects a conservative vertical-flight envelope within the available reaction time. The envelope uses the existing flight equations, explicit flight tuning and current/representative vertical state, plus the logical player collision extents. Edge contact is safe under the existing positive-area collision rule. Reachability contexts and failure reasons are structured and deterministic; their current values remain **PROTOTYPE**.

Consecutive-encounter validation adds a pure layer above isolated pattern fairness. It carries a bounded set of correlated representative position/velocity states at the previous encounter exit, derives the next encounter's first eligible safe-corridor requirement from conservative swept geometry, and converts logical distance to available transition time with explicit authoritative scroll speed. A candidate transition passes when at least one represented exit state can reach that entry; impossible chains are rejected with evidence distinct from isolated-pattern issues while consuming exactly one seeded generator step and producing no spawns. This is deliberately conservative **PROTOTYPE** sampling rather than exhaustive pathfinding or player-skill prediction. Live ownership of exit envelopes and combined encounter-policy activation landed in #120.

M4 difficulty is derived deterministically from logical run distance and one explicit, capped **PROTOTYPE** tier configuration. Its immutable snapshot centralizes scroll-speed scaling, reaction-time and safe-corridor targets, reaction spacing, and pattern entry/density eligibility limits. Progression increases challenge across multiple parameters rather than only making the world faster. Difficulty has no viewport, FPS, wall-clock, failure-history, or pacing/intensity input. Typed adapters expose the snapshot to run motion, timing, validation, pattern selection, and Director diagnostics; full live encounter-policy integration landed in #120.

M4 pacing now has a separate deterministic logical-distance authority. Its **PROTOTYPE** policy repeats Low → Medium → Breather → Medium → High → Breather, with explicit recovery windows and entry/density ceilings that request sparse content even after difficulty caps. Snapshots expose phase boundaries and intensity for encounter selection and Director diagnostics. Pacing does not consume random draws, depend on physical viewport size, or alter one-button input. Selection adapters narrow eligible patterns and prevent their authored spans from crossing phase boundaries; fairness validation remains mandatory. Live encounter-policy integration landed in #120, applying these pressure and recovery requests to the live stream.

M4 pattern data now includes an immutable typed encounter profile for policy integration. Each profile explicitly declares the first difficulty tier that may use it, supported pacing intensities, a stable variety-family identity, and bounded **PROTOTYPE** pressure/readability costs. These fields are deterministic, serializable, and independent of Phaser and physical viewport dimensions. Every authored encounter is explicitly profiled; combined live selection landed in #120.

The recent-history variety policy retains the last twelve accepted variety-family identities. Director playtesting found the earlier windows of two (M5) and four (0.5.10) families too repetitive. It consumes no random values, never records rejected candidates, and suppresses recent family repetition while fresh alternatives remain in the already-eligible catalog. Recent candidates stay available as an authored-order deterministic fallback when content is scarce or fresh candidates fail hard fairness, without restoring anything excluded by pacing or difficulty. History is immutable, serializable, bounded independently of run length, and unaffected by viewport dimensions; live orchestration with the other encounter policies landed in #120.

M4 active readability policy reserves each pending/active encounter's profile pressure and readability costs across explicit relative simulation-time windows, with separate warning-channel and lethal-window concurrency. The default **PROTOTYPE** hard budget allows six combined pressure units, six combined readability units, two simultaneous warnings, two simultaneous lethal windows, and at most 32 tracked encounters. Higher requested pressure cannot raise those caps; a breather may request zero. Over-budget candidates are deferred with structured metric/time evidence and do not change occupancy. Half-open windows permit exact handoffs, expiry releases budget only through TimeService-normalized delta, and zero delta leaves state unchanged. The bounded serializable state has no Phaser, physical viewport, wall-clock, GPU, or audio-mixing input; live interval construction and combined encounter scheduling landed in #120.

### PROTOTYPE — Endless waves and live AUTO vocabulary

The live run repeats one **wave** of 5,400 logical units: pressure builds up and ends in a hazard-free calm stretch. The pacing cycle spans two waves (10,800 units); the second one climbs higher. Every encounter is followed by 0.35 s of free flight, measured in time, on top of the free stretch it already ends with, so a faster run keeps its air. Beyond double speed that rest shrinks and encounters stop growing wider, so a long run becomes denser as well as faster and never settles at one speed (Director, 2026-12-24). Each difficulty tier starts shortly before a calm stretch, so the run gets faster while the screen is calm. Encounters are admitted at least 900 units ahead, beyond the right edge of the widest stage, so nothing appears in view. `PROTOTYPE_WAVE_TUNING`, the default pacing phases and the default difficulty tiers are tuned as one set.

A **delivery** is a rare event inside these waves. The first parcel waits in the second wave, about 20 seconds into a run, and three waves without any parcel follow each handoff. Handoffs always fall into a calm stretch. The courier carries the parcel in front of her with both hands.

The live AUTO catalog in `EndlessEncounterCatalog` replaces the M5 single-decision segments. It holds segments with Zappers, spikes, drifting mines, screen lasers and Missiles, plus coin shapes with a single hazard: about 160 variants in more than 60 families. Many encounters also appear upside down, and woven encounters are built around a fixed, reviewable way through. Three authoring rules hold: the floor and ceiling lanes are attacked like every other lane, so resting there is never safe; every segment asks for a movement decision; coins trace the intended arc. All segments remain subject to the existing fairness, difficulty, pacing, readability, transition, reachability and seeded scheduling authorities. A screen laser counts where its beam fires: late in a run that is inside one of the next encounters, so an encounter is admitted only if everything the courier passes while a beam is on still leaves the free corridor of that difficulty tier and a way to reach it. An encounter whose coins would lead her through a beam waits while another one fits. A live Missile uses a shorter lifecycle than the Director baseline, 1.5 s scan, 0.6 s lock and 1.4 s flight: it aims long and then comes fast. It commits to one height, so route checks skip its target range and rely on warning and lock instead.

Each wave is built around two **ingredients**, two kinds of danger such as mines and lasers. All ten pairs appear before one returns, and the seed decides their order. When the pressure peaks, encounters that combine both ingredients come first. Every encounter is flown 1.2 times as wide as it was authored (`PROTOTYPE_ENCOUNTER_BASE_STRETCH`), and at higher speed its hazards move further apart (`PROTOTYPE_ENCOUNTER_STRETCH_EXPONENT`), so a fast run stays the harder one without asking for impossible reactions.

Five M5 pressure patterns and the M6 spike trial stay live beside it. `tests/generation/LiveRunRhythm.test.ts` protects the rhythm with simulated play styles: never touching, always holding and hovering must fail, while attentive play on a phone and on a tablet must survive, deliver and keep meeting encounters. It also requires that every segment can be passed at every speed at which it may appear, that nearly all families show up across seeds, and that encounters rarely return soon.

### PROTOTYPE — gems, piggy bank and the lantern dragon

- **Gems** sit in the middle of the optional risky coin lines and count as ten coins. They reward leaving the safe line and are never required.
- **The coin magnet** (#279) works for every courier: coins within 32 logical units of her body count as collected and fly into her bag. The dragon reaches 76. The magnet never moves the courier and needs no upgrade.
- **The lantern dragon** answers the backlog experiments "Monster mounts" and "extra hit". A dragon lantern hangs in the calm stretch of the fourth wave and then of every eighth, about once every four kilometres, because the Director found it far too common; flying through it calls the dragon. Riding keeps the one button but turns it around: the dragon climbs on its own, holding dives, and a press breathes fire for up to 0.7 s. After that the dragon needs 1.1 s to draw breath, so the fire opens a gap instead of clearing the whole ride; its throat glows once it is ready. The fire burns Zappers, mines and Missiles ahead of its mouth; only laser beams do not burn. The long body follows the path that was flown and has no collision of its own. The dragon draws in nearby coins, takes along a parcel it only brushes and absorbs one lethal hit. It arrives with a blast that destroys every hazard on the screen, and leaves with another one; the coins stay, and the run continues right behind the blast. Losing the dragon grants 1.6 s of protection to find a safe line again. The lantern is optional, and fairness checks assume a courier without a dragon.
- **The piggy bank** (#280) is a rare guest at the end of the third wave, about 45 seconds into a run, and of every sixth wave after it. It never shares a stretch with a lantern, a parcel or a customer. It is golden, comes in from the right edge and draws a long thread of coins through the air for about three seconds. Then it stays where it is until she touches it: it bursts with a flash, and 169 coins and a gem fly ahead and hop along the street, every coin in its own rhythm, so she sweeps up as many as she can. A few larger coins shoot out towards the viewer; they are decoration. Coins never lie flat: at rest they stand upright and show their face. Missing it costs nothing, and no hazard reaches the thread or the coins on the street.
- **The super piggy bank** is every fifth piggy bank; the seed of the run decides which one, so it can already be the first of a run. It is twice as large and a real 3D body that rolls and turns in the air. It bursts like any other and also throws 14 giant painted coins worth 25 coins each. They hop, rest upright on the street and are caught from further away, because they are larger. It needs no more room in the run than any other piggy bank.
- **The personal best** stands in the street as a trophy in a beam of light. Flying past it celebrates the record at once instead of only on the result screen.
- **A crash uses up her speed**: she is thrown up, turns over, bounces, rolls and slides on her back, the further the faster she was. The run is over at the hit; the result waits until the slide is seen, and a new tap from 0.6 s on skips it.
- **Residents react** (#466): they leap over a running courier, duck below a low one, cheer when she passes higher, and hurry over after a crash. None of this touches the run.

Values live in `PROTOTYPE_DRAGON_MOUNT_TUNING`, `PROTOTYPE_PIGGY_BANK_TUNING` and `PROTOTYPE_GEM_VALUE`. Neither the mount roster nor permanent upgrades are decided.

### FUTURE

Difficulty and pacing values must be tuned through playtesting. Live encounter integration should realize readable pressure/recovery rather than permanent maximum intensity, keeping pacing separate from the difficulty tier.

Scheduling belongs in [`docs/ROADMAP_NEU.md`](docs/ROADMAP_NEU.md).

---

## 11. Score, results, and run rewards

### DECIDED M5 direction — implemented prototype foundation

M5 provides the current minimal result/basic-reward model needed for the arcade loop; the game neither calculates nor shows a separate score at present. Issue #198 owns the authoritative score/result snapshot and basic reward foundation; #85 consumes that immutable result data for fail/results/retry presentation.

Score may reflect approved authoritative skill signals such as:

- distance;
- Graze;
- collectibles;
- other explicitly approved run-local skill signals.

Exact formulas and reward values remain **TBD / PROTOTYPE** and are still subject to playtesting.

M5 requirements:

- create one immutable authoritative final result snapshot at run end;
- post-death presentation cannot change final distance, score, collected totals, Graze totals, rewards, or RNG state;
- results should make a failed run visibly consequential using available authoritative feedback such as distance, score, PB/record deltas, collections, and skill totals;
- ordinary retry remains one clear action with no required main-menu round trip;
- a small local-first best-distance/best-score record is allowed if justified for replay feedback, but M5 must not prebuild the M7 persistence/meta architecture;
- presentation is never the authority for gameplay counting.

Final economy, progression, shop, gacha, battle-pass, daily-mission, cloud-profile, and monetization behavior are outside M5.

Scheduling belongs in [`docs/ROADMAP_NEU.md`](docs/ROADMAP_NEU.md) and parent Issue #197.

---

## 12. Economy, collection, Gallery, and character ownership

### DECIDED principles

For the initial development/release direction:

- local-first;
- offline-first;
- no real-money mechanics in the approved roadmap;
- economy/content data should be data-driven where practical;
- completed in-run deliveries are intended to grant coins; final amounts, economy costs/rates, and gacha rules are not locked.

### FUTURE

Possible meta concepts include:

- run rewards;
- collection;
- characters/skins;
- Gallery;
- economy framework;
- other explicitly promoted backlog systems.

Whether playable characters have gameplay-affecting abilities or remain cosmetic/sidegrade-based is **TBD**. Architecture must not assume character power systems before that decision exists.

Random paid rewards/gacha are not approved current roadmap requirements.

---

## 13. Persistence

### PROTOTYPE — local record

`SaveManager` stores the best run distance, the mute and the chosen sounds and song in local storage with a schema version. This is the small local-first record permitted in section 11, not the M7 meta architecture. The record is saved when a run ends or is interrupted by a pause. A run that used god mode, skipped ahead, cleared its hazards or switched AUTO hazards off at any point never counts.

### FUTURE

Everything beyond that record extends the same `SaveManager` boundary.

Requirements when implemented:

- versioned schema;
- migration paths;
- development export/import/reset support;
- gameplay systems do not access browser/platform storage directly.

Exact schema remains **TBD**. Scheduling belongs in [`docs/ROADMAP_NEU.md`](docs/ROADMAP_NEU.md).

---

## 14. Director / developer tooling

### DECIDED development principle

The Game Director should be able to tune and diagnose prototype systems without editing source for every small adjustment.

Director tooling may support, as relevant to implemented systems:

- live prototype tuning;
- FPS/viewport/orientation diagnostics;
- input/lifecycle state;
- hitbox/debug visualization;
- seed/pattern visibility;
- same-seed restart;
- test-state navigation;
- runtime configuration export/import.

Director tooling must remain isolated from production gameplay and use the same authoritative runtime state/configuration rather than maintaining a parallel version.

Director Mode includes a compact, safe-area-aware performance HUD as development-only instrumentation. Its FPS headline and bounded rolling average/P95/P99/current/worst/slow-frame metrics come from wall-clock intervals between actual game-step callbacks, not Phaser RAF-level `actualFps` / `rawDelta`. Sampling continues at game-step cadence with fixed storage, while percentile calculation and DOM updates are capped to a low refresh rate. Standard NP/ZP evidence runs use a one-click 60 FPS benchmark path that automatically exports the first complete bounded sample window and marks the capture trigger in structured evidence. Hidden/background/resume/setup intervals are excluded, and profiler values never affect simulation or content decisions.

---

## 15. Asset-production principles

### DECIDED

Originals live in `assets/source`. Scripts turn them into the files the game loads from `public/assets`, and both are committed. The Director had the separate image pipeline with its processing stages removed on 2026-12-25; new pictures do not need one.

Principles:

- runtime assets are optimized for target devices;
- use atlases where they provide a real runtime/production benefit;
- choose image formats by transparency, quality, size, and platform/browser support;
- do not lock arbitrary asset dimensions before camera/device-scale testing.

Visual references, scoped acceptance and working profiles live in [`docs/ART_DIRECTION.md`](docs/ART_DIRECTION.md); this does not complete the Art Gate. Detailed future art exploration belongs in [`docs/BACKLOG.md`](docs/BACKLOG.md). How art and sound are built belongs in [`ARCHITECTURE.md`](ARCHITECTURE.md#13-assets).

---

## 16. Audio

### PROTOTYPE — two sound sets and a choice of songs

`AudioService` is the application-level audio boundary. It plays looping music, a jetpack loop, warnings for lasers and Missiles, the hum of nearby Zappers and one effect per game event. The music speeds up slightly with every difficulty tier. Sound starts after the first user gesture, pauses with the application and has a saved mute.

The pause panel lets the player compare. `Sounds` switches all effects between `New`, recordings made with OpenAI's sound generation, and `Old`, the effects composed in code up to 0.5.16. `Music` offers `Swing`, `Folk`, `Pop` and `Funk`, each a generated song for the run that shares one calm menu song, and `Old`, the composed theme with its calm and driving layers. A choice is heard at once and saved; if it cannot be loaded, the picker goes back to what is still playing. New players start with `New` and `Swing`; which sounds and songs stay is **TBD** until the Director has listened in play. [`assets/source/audio/README.md`](assets/source/audio/README.md) records where the recordings come from.

### FUTURE

- separate volume settings for music and effects;
- one theme per district.

Exact codecs, mastering, and production workflow remain **TBD**.

---

## 17. UI and accessibility

### DECIDED principles

UI should be:

- responsive;
- safe-area aware;
- touch-friendly;
- readable at mobile sizes;
- independent of authoritative gameplay simulation.

Accessibility is a quality requirement, not permission to introduce a large framework prematurely.

Future considerations may include:

- adequate touch-target sizes;
- readable contrast;
- non-color-only feedback;
- reduced-motion support where useful;
- volume controls.

---

## 18. Localization

### DECIDED

- The game speaks English by default (Director, 2026-12-24).
- It uses as little text as possible: pictures, numbers and animation come first, a word only where they do not suffice.

### FUTURE / TBD

Do not introduce a full localization framework before text/content needs justify it.

Avoid scattering user-facing strings throughout gameplay-rule code. When text-heavy UI begins, introduce a simple centralized content/text structure first.

---

## 19. Performance

### DECIDED

Mobile performance is first-class.

Targets/principles:

- smooth 60 FPS where target hardware permits;
- frame-rate-independent gameplay;
- controlled particle/object counts;
- avoid unnecessary per-frame allocations;
- use pooling where repeated temporary objects justify it.

Exact minimum supported devices remain **TBD** and should be set from real-device evidence rather than guesses.

---

## 20. Release and online-service boundaries

### DECIDED current direction

- GitHub Pages remains the web development/preview deployment target, not an independently supported browser product release.
- The project does not currently require Cloudflare or a backend.
- Android is the initial product platform; release-channel/store preparation follows the assigned roadmap gate and focused work. iOS remains a later target under [§2](#2-platform-strategy).
- Desktop/Steam should not block the initial mobile-first release unless explicitly promoted.

### Explicitly not building yet

Unless reopened by the Director:

- online backend;
- accounts/login;
- multiplayer/PvP;
- cloud save;
- real-money purchases;
- advertisements;
- live-service infrastructure;
- telemetry/analytics SDK;
- replay/recording system;
- 3D;
- runtime procedural art generation;
- complex ECS/framework layers;
- unnecessary state-management frameworks.

---

## 21. Roadmap ownership and current scope

[`docs/ROADMAP_NEU.md`](docs/ROADMAP_NEU.md) is the **single source of truth for milestone sequencing and milestone-level future scope** from 0.6 on. The earlier [`docs/ROADMAP.md`](docs/ROADMAP.md) keeps the history, the version mapping and the gates that the new one does not replace.

This specification intentionally does not duplicate the complete M0–M10 roadmap.

Current phase:

- **M5 — Complete Arcade Loop & Skill Layer: complete; parent #197 closed**
- **Product Gate A: release-core decision recorded above; Issue #486**
- **Art Gate: look chosen by the Director (painted anime style, see §23); phone evidence pending; Issue #487**
- **Current version: `0.5` (`package.json`: `0.5.16`); M6 / `0.6` in progress**
- Latest completed milestone report: [`docs/milestones/M5-complete-arcade-loop-skill-layer.md`](docs/milestones/M5-complete-arcade-loop-skill-layer.md)

Completed milestone history and evidence live under [`docs/milestones/`](docs/milestones/).

---

## 22. Future ideas and open design questions

[`docs/BACKLOG.md`](docs/BACKLOG.md) is the single preserved store for future gameplay, art, progression, economy, tooling, mode, and content ideas.

An item in the backlog is **not** a product decision or implementation requirement.

The dedicated [`docs/ENDLESS_RUNNER_BLUEPRINT.md`](docs/ENDLESS_RUNNER_BLUEPRINT.md) is reference material, not scope.

Promotion path:

```text
Backlog / reference idea
→ discussion / research / prototype
→ Game Director decision
→ MASTER_SPEC and/or ROADMAP when appropriate
→ focused GitHub Issue
→ implementation
```

---

## 23. Product decision log

### 2026-09-03

- Mobile-first direction established; browser remains the primary development/test distribution.
- Local/offline-first established.
- No real-money mechanics in the initial approved direction.
- M1 smartphone/tablet evidence in [`docs/milestones/M1-device-report.md`](docs/milestones/M1-device-report.md) accepted as sufficient to continue the mobile-first project.
- Landscape selected as **DECIDED** for the current core game; Portrait retained only as a **FUTURE** separate mode/variant possibility.

### 2026-09-10

- M5 focused parent plan approved as Issue #197, while implementation remains blocked until the Pre-M5 exit gate is sufficiently resolved.
- M5 adopts five design rules: death is entertainment; one-action retry; collectible paths teach/guide movement; failure still provides meaningful run feedback; permanent controls remain simple while future temporary modes may reinterpret them.
- M5 focused work promotes #198 (score/result snapshot/basic rewards), #90 (Graze), #84 (collectible paths), and #85 (fail-state/retry) subject to dependency ordering.
- Deliberately manufactured procedural unfairness is rejected as a retention strategy; MGD's logical fairness/reachability/readability authorities remain binding.
- Vehicles, mounts, transformations, Delivery Contracts/missions, prestige, and deep meta systems remain outside M5 implementation scope unless separately promoted later.

### 2026-09-13

- Milestone-aligned versioning approved: M1=`0.1`, each numbered milestone advances by `0.1`, M9=`0.9`, and M10=`1.0`.
- Version `1.0` is the first release milestone; M9 is the release candidate.
- The current version tracks the latest completed milestone, so M4 completion means `0.4` while Pre-M5 work targets `0.5`.
- By M10 / `1.0`, the core game and core loop must be clean, coherent, stable, and release-ready; M10 is a final release gate rather than a new large feature milestone.

### 2026-09-27

- Product Gate A (#486) approved Endless-first as the 1.0 release core with optional in-run parcel handoffs and bounded M6 delivery evidence. A separate finishable Delivery/Story Mode is deferred; bonus rates, deeper economy, and Gallery mechanics remain undecided.

### 2026-09-30

- Director clarified the product audience: MGD targets mobile devices, with Android first and iOS later. The browser remains a development/debug/preview and supporting test path, not a separate product target.
- Android hardware/app evidence drives current mobile acceptance. Missing iOS hardware does not block Android development; iOS validation remains pending until its own focused work and evidence.
- Keep the shared gameplay codebase and existing stack; this decision does not authorize a rewrite, new iOS infrastructure, or additional desktop/web product scope. Distribution-channel and minimum-device decisions remain separately scoped.

### 2026-12-24

- Director set the quality bar: Jetpack Joyride is the reference for flight feel, speed, readability and sound, and MGD should surpass it. MGD takes over what those qualities achieve, never that game's art, names, layouts or music.
- Director confirmed a modern phone in landscape as the view MGD is made for. Portrait play is rejected, and 16:9 desktop windows follow the phone composition.
- Director opened every visual element for replacement except the Missile, whose artwork was considered finished.
- The lantern dragon and gems entered the game as **PROTOTYPE** under this mandate. They await the Director's playtest.
- Director found 0.5.1 better in feel, sound, pacing and fun, but still too generic to look at, and chose image AI for the figures. Selected from the first rounds: courier D, slime E, gorgon D, mines A and B, with coin, gem, parcels, zapper head and house style. [`docs/ART_DIRECTION.md`](docs/ART_DIRECTION.md) records the scope.
- Director set English as the default language and asked for as little text as possible.
- Director approved the painted old town for release (0.5.2). Street, sky, dragon, laser and warning sign follow in the same style.
- Director approved the roadmap [`docs/ROADMAP_NEU.md`](docs/ROADMAP_NEU.md) and with it the painted anime style around courier D as the look of the game. It replaces the pixel-art trial of #487. 0.6 adds a coin magnet and a piggy bank; parcels stay as a rare optional extra.
- Director played 0.5.2, called the gameplay already quite good and asked for more air between the sections, far fewer parcels and passers-by, a parcel carried in front of the courier, a coin that turns all the way round and a coin sound that never sticks to its highest note. They asked whether parcels should stay at all; the roadmap entry above settles it.
- Director played 0.5.10 and asked for a slower, somewhat smaller, golden piggy bank, for a dragon that first destroys every hazard on the screen, for far more variety between encounters, and for controls that keep up at high speed. They find the residents hard to recognize and lean towards more chibi proportions, but left them as they are for now.
- Director supplied a recording of Jetpack Joyride as the reference for pacing, sizes, distances and flight. From it they asked for a dragon that climbs on its own, dives and breathes fire while the screen is held, and for a piggy bank that draws a long thread of coins, waits in its place and bursts into coins that bounce along the street. They also asked for a clearly longer dragon.
- Director played 0.5.12 up to 25 km and asked for a run that keeps getting faster and harder, a much rarer dragon with less generous fire that climbs faster and moves in stronger waves, piggy bank coins that fly well ahead, a crash that rolls and slides on with her speed, a smoke trail behind the Missiles, lit lanterns, and coins that turn once and then rest, each a little later than its neighbour. For the next release they want far more visual variety: open stretches without houses, a bridge between mountains, a castle, a forest, a lake that mirrors the world and the moon, and a wider street with a 3D look. All six residents enter the game in a chibi version.
- Director saw the 3D street and the first shots of 0.5.14 and asked for things that stand in front of the houses: lanterns, trees, crates and barrels have their own place on the pavement and pass faster than the houses behind them. They consider targeted effects with Phaser's real 3D and light on painted figures worth trying; figures, houses and the dragon stay painted. The mix of technical and fantasy motifs is to be sorted out later.
- Director asked for a choice of places at the start and for shaders to be prepared behind the loading screen. The title and the result show one small picture per place; a tapped place keeps every run of the session starting there until it is tapped again. Places are scenery only, so the choice changes neither hazards nor records.
- Director approved a real 3D gate at the border of two places. She flies between its pillars; it is scenery without collision, built from the painted stone of the place she enters, and it never covers a danger that is still ahead of her.
- Director saw that hazards and coins were drawn over the front pillar of that gate, which broke its depth, and that a hazard hidden behind it would be unfair. The pillar now stands in front of everything and dissolves into a coarse pixel grid, like walls in old games such as Diablo 2, wherever a hazard or the courier passes behind it. The background shows through the same opening, so what is behind also looks behind. How it feels in play is still to be confirmed.
- Director compared the piggy bank's coins in 2D and in real 3D and dropped the 3D version, because it does not fit the painted world. Instead the 2D explosion became larger and wilder, with more coins that hop more often and never lie flat. Their idea for later: a rare piggy bank in real 3D, twice as large, with giant coins.
- Director saw that super piggy bank as a moving preview and approved it as shown: every fifth piggy bank, 14 giant coins on top of the usual ones, worth 25 coins each. The coins stay painted.
- Director had the browser Workshop removed: its hand-kept catalogue was outdated and of no use to them. A new, simple one may be discussed later.
- Director asked for all sounds to be made anew with OpenAI's sound generation, with several songs for the run, and for a switch between new and old in the pause menu so they can compare in play. Nothing is dropped until they have chosen.
- Director wants the first run after opening the game to be a new course as well. Until 0.5.20 it was always the same one, and only later runs were random.
- Director had the separate image pipeline removed: 3,400 lines prepared a single picture. The Missile is an ordinary art file now.
- Director decided that nobody may copy the game: all rights reserved instead of the MIT license that came with the project template. Notices for parts made by others stay and ship with the game.
