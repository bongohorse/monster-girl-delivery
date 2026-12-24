# Generated recordings

Source of the `New` sound set and of the songs `Swing`, `Folk`, `Pop` and `Funk`. All of them were made for this game on 2026-12-24 with OpenAI's sound generation in Codex, from the captions below. No recording, song or artist was named as a model. `bun run audio:build generated` cuts, loops and levels them for the game; see [DEVELOPMENT §11](../../../DEVELOPMENT.md).

The files are the uncut takes. `effects` are lossless FLAC, `songs` are re-encoded to Opus at 192 kbit/s.

Every caption stood under the same description: a polished modern cartoon arcade game, punchy, warm, playful and clean, never harsh or chiptune; tonal sounds in D major pentatonic. Effects were asked for as single, dry and close sounds without music, voices or ambience.

## Songs

| File | Caption |
|---|---|
| `swing` | Electro swing, 128 BPM, D minor. Cheeky, sly and bouncy, like a mischievous chase over the rooftops at night: muted trumpet and clarinet trade the hook, plucked upright bass, swinging hi-hats over a modern four-on-the-floor kick, gypsy-jazz rhythm guitar, stride piano fills. Middle part: clarinet solo with stop-time brass hits. |
| `folk` | Fantasy folk rock adventure, 150 BPM, D dorian. Bold, warm, windswept, sense of travel: lively fiddle and tin whistle play the hook together, driving acoustic guitar and bouzouki strumming, hurdy-gurdy drone, big frame drums and a tight rock drum kit, electric bass. Middle part: half-time feel with the whistle alone over drums, then back to full speed. |
| `pop` | Bright cute anime-style pop rock, 160 BPM, D major. Happy, sparkling, optimistic, racing forward: sparkly synth lead and piano play the hook, fast energetic drums, melodic bass guitar, crunchy but light electric guitars, glockenspiel accents, short string runs. Middle part: breakdown with piano and claps that builds up again. |
| `funk` | Original instrumental game theme, 136 BPM, D minor, no vocals. Energetic playful funk for flying at night over a fantasy old town: tight drums, slapping bass, clavinet, short brass hits and a catchy whistled or synth lead hook you remember after one listen. Full energy from the first beat, constant level, no intro, no ending, so that it can loop. |
| `menu` | Original instrumental, the calm sister of the game theme: 102 BPM, D minor, no vocals. Cozy lantern-lit old town at night: soft electric piano, upright bass, brushed drums, light celesta, playing a catchy, relaxed hook. Constant level, no intro, no ending, so that it can loop. |

The folk song came out at 120 instead of 150 beats per minute; `scripts/audio/generated.ts` holds the real tempo of every song.

## Effects

| File | Caption |
|---|---|
| `jet` | LOOP. Small cartoon jetpack at constant full thrust: soft warm airy roar with a quick friendly flutter, light hiss on top. Pleasant to hear for minutes, not a jet airliner. |
| `hum` | LOOP. Electric barrier between two poles: steady low buzz with small irregular crackles and sparks. Threatening but not loud. |
| `beam` | LOOP. Big magical laser beam firing constantly: thick, humming, searing energy, stable pitch around A2. |
| `ignite` | Jetpack ignites: short soft low "fwoomp" with a puff of air. Heard at every tap, so it must be gentle. About 0.35 s long. |
| `step` | One single light quick footstep of a small boot on cobblestone. Very short, about 0.1 s, soft. Exactly one step. |
| `land` | Girl lands on cobblestone from a small height: soft round thud with a bit of dust and cloth. About 0.3 s. |
| `graze` | Near miss: something dangerous whips past very close, quick airy whoosh with one tiny bright chime at the end. About 0.45 s. |
| `warning` | Incoming rocket warning: two short urgent clear alert tones, "bip-bip". Cuts through music but is not shrill. About 0.45 s. |
| `lock` | Rocket has locked on: four very fast short high ticks, more urgent than the warning. About 0.4 s. |
| `launch` | Cartoon rocket screams past from right to left: fast swell, whoosh, falling pitch. About 1.1 s. |
| `charge` | Laser charges up: rising electric whine with crackles, tension grows until the end, then stops abruptly. About 0.9 s. |
| `discharge` | Laser fires: hard punchy energy blast with a bright zap and a short low hit. About 0.45 s. |
| `coin` | One single small gold coin collected: bright, light, sweet metallic "ding". Heard hundreds of times in a row and pitched up by the game, so it must be soft, short and never piercing. About 0.35 s. Exactly one ding. |
| `gem` | Precious gem collected: quick rising sparkle of five glassy crystal notes. About 0.7 s. |
| `super-coin` | One giant heavy gold coin collected: deep rich bell-like ring with golden shimmer above. About 1.1 s. |
| `count` | One tiny crisp counter tick, like a small wooden bead with a hint of bell. About 0.1 s. Exactly one tick. |
| `tap` | One friendly user interface button tap: soft wooden pop. About 0.12 s. Exactly one tap. |
| `pickup` | Courier grabs a cardboard parcel: quick paper and cardboard grab, then a short cheerful rising chime of four notes. About 0.65 s. |
| `delivered` | Parcel delivered, big happy reward: short joyful brass and glockenspiel fanfare in D major, ends with a cash register "cha-ching". About 1.5 s. |
| `missed` | Delivery missed: short funny sad trombone, four falling notes. Gentle and light, not mean. About 0.8 s. |
| `oink` | Cute small cartoon pig says two quick happy oinks. About 0.45 s. |
| `super-oink` | Huge magical golden pig: two deep, big, funny oinks, then a rising golden sparkle. About 1.1 s. |
| `jackpot` | Porcelain piggy bank smashes, then a rich shower of gold coins pours out and jingles. Very satisfying. About 1.8 s. |
| `speed-up` | The game gets faster: rising wind rush with a short energetic three-note brass call. About 0.9 s. |
| `bonk` | A cardboard parcel bonks a girl on the head: hollow funny wooden "bonk" with a tiny wobble after it. About 0.5 s. |
| `death` | Courier crashes: punchy cartoon explosion with electric crackle, falling slide whistle, then a thud on the street. Funny, not brutal. About 1.5 s. |
| `shield` | Dragon friend takes the hit and vanishes: magic shield bursts, soft low boom and a falling glassy shatter. About 0.9 s. |
| `mount` | Courier jumps on a small friendly dragon: short cute dragon growl, then a heroic rising brass fanfare. About 1.4 s. |
| `blast` | Dragon roar clears the whole screen: mighty roar with a wave of several fast explosions, strong low end. About 1.3 s. |
| `fire` | Small dragon breathes one burst of fire: throaty flame rush that swells and runs out. About 0.75 s. |
| `burn` | An obstacle goes up in flames: short fiery burst with crackling sparks. About 0.6 s. |
| `gate` | Flying fast through a big stone gate into a new place: deep airy whoosh with a short stone echo and a hint of magic. About 0.8 s. |
| `start` | The run starts: quick upward whoosh with an energetic three-hit brass and drum "let's go" sting. About 1.1 s. |
| `record` | New record: triumphant short brass fanfare with bells and sparkle in D major. About 1.9 s. |
