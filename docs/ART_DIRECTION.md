# MGD Art Direction

This is the canonical register of visual references, scoped acceptance and reusable visual profiles. Product decisions/states remain in [MASTER_SPEC.md](../MASTER_SPEC.md); the production gate is owned by [ROADMAP.md — Art Gate](ROADMAP.md#art-gate--lock-the-minimum-production-visual-direction). The creation/revision procedure lives in [mgd-art](../.agents/skills/mgd-art/SKILL.md).

## Status and decision sources

Status checked on 2026-12-24: [Art Gate #487](https://github.com/bongohorse/monster-girl-delivery/issues/487) remains open. Its working update and Director handoff support a limited gameplay trial, not a final production style. No globally accepted production reference set is recorded here. Since 2026-12-24 the game moves from code-drawn figures to paintings in the style of the Missile: the Director judged the drawn 0.5.1 look as generic and selected the paintings listed as P1 to P3. Historical prototype pixel art and the cartoon/HD candidates in [BACKLOG.md §16](BACKLOG.md#16-art-direction-and-visual-language) are not final requirements.

For each reference, distinguish **accepted** (explicit Director decision, only within its scope), **trial selected** (authorized comparison), **draft** (unaccepted candidate), and **rejected/superseded**. Agent-inspected is evidence, not an acceptance status. Record the decision/evidence link, stable source location or immutable revision, relevant profile and permitted reuse. A new variant gets its own identity; retain the prior reference and history when the Director supersedes it.

## Reference register

| ID / profile | Reference and retrievable source | Status and permitted use |
|---|---|---|
| C1 / courier | [Pose A concept in PR #489](https://github.com/bongohorse/monster-girl-delivery/blob/036dd8d977b3cc7c28669bc1725158380902aed2/public/assets/art-gate/pose-a-concept-preview.png); [Director native-sprite handoff](https://github.com/bongohorse/monster-girl-delivery/issues/487#issuecomment-5859037826) | **Accepted concept identity within the trial brief**, broadly acceptable phone preview; final scale and production sprite unaccepted. Cap, horns, dark/red hair, small open mouth, red tail and square parcel jetpack are identity references. Not a native pixel source to resize/trace automatically. The concept poses are now on main via merged PR #489. [PR #520](https://github.com/bongohorse/monster-girl-delivery/pull/520) fixes their world-relative sizing/anchors and browser resize clipping; phone acceptance and a native production sprite remain open. |
| H1 / hazard | [Molten spike source](../assets/source/district-01/hazards/molten-spike-A-gpt-image.png), [source/export notes](../assets/source/district-01/hazards/README.md); [Director brief](https://github.com/bongohorse/monster-girl-delivery/issues/487#issuecomment-5856109390) | **Trial selected: variant A**, integrated by [PR #492](https://github.com/bongohorse/monster-girl-delivery/pull/492); replaced in the game by the drawn mine of D2. Dark molten sphere, bright fiery eyes and orange spikes are a promising design reference. Final sprite, size, palette and full M6 art style remain unaccepted. |
| C2 / flight variants | [PR #489](https://github.com/bongohorse/monster-girl-delivery/pull/489), immutable revision `036dd8d977b3cc7c28669bc1725158380902aed2`, `public/assets/art-gate/pose-{b,c}-concept-preview.png` | **Experimental** alternate poses. #487's newer working update supersedes the earlier three-pose starting requirement: steady A is the baseline; frequent pose swaps were distracting. |
| C3 / rejected sprite | [Director handoff](https://github.com/bongohorse/monster-girl-delivery/issues/487#issuecomment-5859037826) records rejection of the procedural 96 × 96 placeholder | **Rejected**; do not revive it as the native pixel source. |
| E2 / night city districts | [Last revision](https://github.com/bongohorse/monster-girl-delivery/blob/d6c9172/scripts/art/districts.ts) of the vector drawings: metro, depot, rooftops | **Superseded** by P3 and P5. |
| D2 / delivery set | Vector drawings in [`props.ts`](../scripts/art/props.ts) and [`ui.ts`](../scripts/art/ui.ts): beams, effects, small signs and buttons | **Draft** under the same mandate. Dark outline, flat color with one shadow step, warm rim light. Its figures, pickups, hazards, dragon and doorstep are **superseded** by P2, P3 and P4 and deleted. |
| C4 / jointed courier | [Last revision](https://github.com/bongohorse/monster-girl-delivery/blob/1534d72/scripts/art/courier.ts) that cut the C1 concept poses | **Superseded** by P1, which keeps its continuous motion. |
| P1 / painted courier | [`assets/source/painted/courier`](../assets/source/painted/courier/), cut into parts by [`scripts/art/courier.ts`](../scripts/art/courier.ts) and posed by [`CourierRig.ts`](../src/entities/CourierRig.ts) | **Selected** by the Director on 2026-12-24 (candidate D; the wink comes from candidate F). Keeps the C1 identity: horns, cap, dark and red hair, crop top, shorts, parcel jetpack. Motion and size in the game await the playtest. |
| P2 / painted residents | Slime, gorgon, harpy, cat, mushroom and ghost in [`residents`](../assets/source/painted/residents/), four poses each: waves, happy with her parcel, sad, strolls | Chibi versions of all six **ordered** by the Director on 2026-12-24; the drawings are **drafts** until the playtest. Slime and gorgon keep the identity of the selected candidates E and D. Everyone is painted looking left, towards the arriving courier; the game mirrors the sad pose. |
| P3 / painted world | [`assets/source/painted`](../assets/source/painted/): two mines, zapper head, coin, gem, two parcels; old town with four houses, street, sky, moon, skyline, furniture and garland | Mines A and B by name, coin, gem, parcels, zapper head and the house style ("die anderen Sachen passen") **selected** by the Director on 2026-12-24. The revised houses B and C, house D, street, sky, moon, skyline, furniture and garland are **drafts** in that style. |
| P5 / painted places | Forest, lake, bridge, castle, rooftops, winter and cave in [`assets/source/painted`](../assets/source/painted/), each with sky, distance, pavement, buildings and objects | Bridge, castle, forest and lake **ordered** by the Director on 2026-12-24; all seven are **drafts** in the style of P3 until the playtest. |
| P4 / painted actors | [`hazards`](../assets/source/painted/hazards/), [`dragon`](../assets/source/painted/dragon/) and [`pickups`](../assets/source/painted/pickups/): lantern dragon, laser head, warning sign, floating doorstep, winged piggy bank (painted pink, turned to gold by `scripts/art/painted.ts`) | **Draft** in the style of the Missile (M1), painted on 2026-12-24 under the approved roadmap. |
| M1 / Missile | [`assets/source/district-01/hazards`](../assets/source/district-01/hazards/README.md) | **Accepted** by the Director on 2026-12-24 as the one finished element. |
| U2 / game UI | [`src/ui/`](../src/ui/) with the bundled [Lilita One](../public/assets/fonts/lilita-one-OFL.txt) typeface (OFL) | **Draft** under the same mandate. Title, HUD, result and pause. Replaces U1. |
| E1, D1, U1 / pixel-art stand-ins | [Last revision](https://github.com/bongohorse/monster-girl-delivery/tree/8adbfef/src/entities) | **Superseded** by E2, D2 and U2. |
| Environment, UI, gallery | #487 working brief; no accepted image set recorded | **Unresolved**. Wide scene studies were composition references only; no retrievable source is recorded here. Use actual images when a request depends on matching them; an authorized new draft can proceed from the brief without claiming an approved palette/building set. |

## Shared gameplay trial profile

These are scoped working constraints from #487, not a completed Art Gate. Use a current explicit Director decision if it supersedes this register and update the appropriate owner.

| Dimension | Current trial constraint / unresolved choice |
|---|---|
| Shape language | HD cartoon with a dark outline (draft, replaces the coarse pixel art of the trial); compact/chibi, unmistakably adult demon courier with recognizable delivery equipment. Final proportions require phone evidence. |
| Palette | Hazard uses the H1 dark/fiery contrast; city avoids sandy/historic dominance and neon cyberpunk. Exact shared colors, material proportions and biome palette are unresolved. |
| Contours | Clear silhouette at gameplay scale; native courier trial must avoid blur, soft halo and baked background. No project-wide outline thickness/color is approved. |
| Shading | Hazard must read as lethal without glow. Exact light direction, shadow steps and material treatment remain unresolved; do not promote backlog examples to rules. |
| Perspective/composition | Stable left-side courier, forward look-ahead; modern-fantasy city with restrained near-future accents. Exact environment projection is unresolved; facade fragments must not obscure the flight corridor or danger cues. |
| Detail/readability | Courier and lethal hazards/warnings first, coins/delivery cues next, scenery last. Moderate near-facade detail, slow distant parallax. Confirm detail at actual display size, not only in a large source image. |

## Asset-type profiles

Profiles specialize the shared trial constraints without restating them or approving new features.

| Type | Reference / comparison focus | Still open |
|---|---|---|
| Gameplay character and animation | C1 identity, steady Pose A baseline; inspect face, horns, parcel and silhouette at native pixels and two adjacent mobile display sizes. Compare anchor/apparent size across authorized variants. | Native editable pixel source, scale, minimum hit/death treatment and secondary motion; rising/falling poses remain optional experiments. |
| Hazard | H1 for the molten-spike trial; compare danger silhouette with courier, coins and relevant warning presentation, independently of glow. Use the relevant brief/reference for other hazards; an authorized new draft can proceed without a previously accepted image. | Final sprite/size/palette; artwork does not determine collision geometry or warning timing. |
| Parcel / delivery cue | Preserve visibly square courier parcel identity when applicable; compare cue with coins and dangers using the shared hierarchy. | No accepted standalone parcel artwork or universal icon treatment. |
| Background / environment | Modern-fantasy facades and skyline; compare behind the same gameplay elements and, when available, restrained parallax. | Exact palette, materials, projection and modular assets need the representative environment trial. |
| UI graphics | Compare silhouette/contrast at actual HUD/control size alongside gameplay references; reuse an existing vector/icon system for artwork already native to it. | No accepted global UI visual profile; do not invent outline/palette standards from C1 alone. |
| Gallery / larger character variants | Treat gameplay identity as a scoped identity reference only; use the specific Director brief for composition and medium. | Later high-quality non-pixel gallery/tilt art is a separate decision, not current production scope or a reason to replace the gameplay trial. |

## What the player sees first

Order of attention, strongest first: courier, dangers, warnings, coins and gems, optional guests (lantern, piggy bank, customer), residents, scenery ([#465](https://github.com/bongohorse/monster-girl-delivery/issues/465)).

- **Dangers glow hot orange or red**, and nothing else in the world does. Windows and lanterns are pale yellow and never pulse.
- **Coins are the only gold**, gems the only pink jewel. Optional guests carry a soft golden glow.
- **Scenery stays quieter than the play plane**, without black outlines. Night places are dark and cool; the rooftops at dusk and the winter day are bright and pale instead. Residents are dimmed and never glow.

New scenery is measured in the running game before it ships, as the median color distance (Lab) between each object and what lies directly behind it. With the painted old town: coin 103, courier 56, laser 48, mine 34, zapper 32. The scenery itself averages lightness 24 and chroma 28; both may only rise if the distances hold. The seven places of 0.5.14 were measured with the same run and stay close to the old town: coin 85 to 121 (old town 105), courier 46 to 67 (49), zapper 27 to 37 (32), mine 24 to 35 (28). The rooftops are the brightest place and have the lowest values.

## Technical and acceptance boundary

Assets created or supplied as bitmaps remain raster graphics. Do not automatically vectorize, convert to SVG or recreate them as vector artwork; a change of medium requires an explicit user request. Technical cropping, scaling, padding, optimization and export to suitable raster formats remain allowed. Edit existing SVG/vector assets in their native medium. Phaser integration does not require SVG conversion.

[MASTER_SPEC.md §15](../MASTER_SPEC.md#15-asset-production-principles) owns format/device constraints and avoids premature global dimensions. [ARCHITECTURE.md §13](../ARCHITECTURE.md#13-assets) owns source/runtime stages. [DEVELOPMENT.md §11](../DEVELOPMENT.md#11-asset-commands) lists current tooling; [ASSET_WORKFLOW.md](ASSET_WORKFLOW.md) owns the implemented candidate/managed-runtime workflow, while [#494](https://github.com/bongohorse/monster-girl-delivery/issues/494) tracks remaining acceptance. The spike's recipe and dimensions in its source notes are asset-specific trial choices, not universal export rules.

A reusable accepted reference needs a durable image/source link and a Director decision with scope and evidence. Record agent comparisons separately, including variant identity, target size/context, native-pixel/alpha findings and any pending live/device checks. Do not mark a final art direction or Art Gate approved from a prompt match, desktop mockup, passing code tests or an authorized in-run trial.
