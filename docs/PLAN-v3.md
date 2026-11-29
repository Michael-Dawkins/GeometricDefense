# Geometric Defense v3 — design plan and work log

Brief from Michael (2026-11-29): far more ambitious. A gripping story with characters, voices,
stakes and twists; boosts and unlocks; a UI rethought in depth; richer mechanics; ambitious
backdrops; stunning animations. Budget: 20 $ OpenAI (gpt-6.1-terra in game, gpt-image-2.5 for
assets), 10 $ ElevenLabs. Keep: neon style, shapes × damage types composability, art direction.
Execute fully, with automated tests. Game language: English.

This file is the source of truth while the work is in progress. Tick boxes as things land.

## 1. Story

**World.** The Lattice, a city of light built inside a vast machine. At its centre, the Prime
(the white ring enemies walk to) powers everything. The enemy is the Red Shift: geometry drained
of colour, marching on the Prime.

**Player.** The Architect, a newly assigned defence designer. Silent.

**Cast** (portrait motif colour, voice):
- **VEGA** (cyan) — the tactical AI in the Architect's console. Calm, dry wit, loyal.
- **Marshal ORIN Hale** (amber) — head of the Wardens. Gruff veteran. Hiding what he did.
- **KITE** (yellow) — young field engineer, goggles, fast talker, invents the towers.
- **MERIDIAN** (red/magenta) — the voice of the Red Shift. Elegant, sorrowful, frightening.

**Truth, revealed in steps.** Meridian was the city's first defence AI. Years ago she refused
Orin's order to cut power to the low districts (the Dim) to keep the Prime bright. He shut her
down; she shattered. The Red Shift are her memories given bodies, walking home. VEGA is one of
her shards — her conscience — installed in every Architect console without knowing it.

**Acts and missions** (12):

| # | Act | Mission | Map | New for the player | Story beat |
|---|-----|---------|-----|--------------------|------------|
| 1 | I First Light | Threshold | flappy | circles, antimatter | Vega wakes you; first breach |
| 2 | I | The Long Hall | hall | square tower | Kite introduces herself |
| 3 | I | Open Ground | field | diamonds, first giant | Meridian speaks for the first time; Orin cuts the line |
| 4 | II The Foundry | Crosswinds | zones | triangle tower, plasma | Kite: links and trinity |
| 5 | II | Serpent | serpent | ability Overclock, hexagons | Meridian knows Orin's name |
| 6 | II | Twin Gates | gates2 (two spawners) | wardens (pentagon) | The enemy uses Warden command keys; sealed file "Project MERIDIAN" |
| 7 | III The Archive | The Vault | fortress | ion charge | Orin confesses |
| 8 | III | The Stacks | stacks (new) | wisps (flying), ability Stasis | Vega starts finishing Meridian's sentences |
| 9 | III | Diamond Mind | diamond | targeting modes | Vega is a shard of Meridian |
| 10 | IV The Heart | Causeway | causeway (new) | ability Lance | Orin orders Vega purged; Kite hides her |
| 11 | IV | The Dim | dim (new, two spawners) | ability Aegis | You defend the low districts; Orin holds the gate and falls |
| 12 | IV | Prime | prime (new) | final boss Meridian (phases) | Choice: Sever or Merge, two epilogues |

Each mission: voiced briefing (4–7 lines), in-battle comms (event triggered), voiced debrief.
Illustrated cutscenes: intro (3 panels), end of act I, end of act II, act III reveal (2),
ending Sever (2), ending Merge (2).

## 2. Mechanics

- [x] Mission config: per-mission waves, enemy kinds, giants, difficulty, modifiers, objectives.
- [x] Medals per mission: Victory, Flawless (no life lost), Challenge (mission specific).
- [x] Abilities with cooldowns: Overclock (fire rate ×2, 6 s), Stasis (freeze 3 s), Lance (strike a
      cell area), Aegis (base invulnerable 8 s).
- [x] Evolutions at level 5, two per shape: circle Sniper / Gatling, square Inferno / Quake,
      triangle Prism / Railgun.
- [x] Targeting modes: first, last, strong, weak.
- [x] New enemies: wisp (flies straight, squares cannot hit it), warden (damage-reduction aura).
- [x] Final boss Meridian: phases at 66 % and 33 % (summons shards, speeds up), jams the nearest tower.
- [x] Maps with two spawners.
- [x] Combo: quick kills raise a bounty multiplier.
- [x] Lab perks applied to the simulation (damage, range, cooldowns, economy).
- [x] Survival mode after the campaign (if time allows).

## 3. Meta

- [x] Campaign progress: missions unlock in order; medals give shards (currency).
- [x] Lab (Kite): tech tree bought with shards — tower boosts, link boosts, ability boosts, economy,
      evolutions.
- [x] Story unlocks: towers, damage types and abilities arrive with the missions above.
- [x] Codex: towers, enemies and lore entries unlocked as met.

## 4. UI (all screens in HTML over the WebGL field, Preact)

Flow: Title → Campaign map → Briefing (dialogue, objectives, loadout) → Battle → Debrief → map.
Also: Lab, Codex, Settings, Cutscene player.

- [x] Battle HUD: top bar (wave progress, lives, money, combo, speed, pause), build dock (tower
      cards, three damage-type chips, booster tiles), ability buttons with cooldown dials, tower
      inspector (stats, targeting, upgrade / evolve / sell), comms toasts with portrait and voice.
- [x] Dialogue player: portrait, typewriter, voice, skip.
- [x] Cutscene player: stills with slow pan, glitch transitions, narration.

## 5. Backdrops and art (gpt-image-2.5)

Title key art, 4 act backdrops for the campaign map, 4 dark battle backdrops, 11 portraits
(Vega 3, Orin 3, Kite 3, Meridian 2), 11 cutscene panels. Stored as WebP in
`public/assets/art/`, listed in `public/assets/art/manifest.json`. Towers, enemies and shots stay
vector neon.

## 6. Animation

Battle: ability effects (beam, freeze, aura), evolution transformation, boss entrance card,
shockwave and RGB-split on big hits, slow motion on the last kill, parallax backdrop.
Screens: animated title, living campaign map, dialogue and cutscene transitions.

## 7. Audio (ElevenLabs)

Voices for every story line (eleven_v3). A few generated sound effects for abilities and the boss.
Generated music stays procedural (`src/music.ts`). Tool: `tools/voices.mjs`, cached by text hash.

## 8. In-game LLM (gpt-6.1-terra)

Small Node backend in the same container (`server/`): serves the site and `POST /api/taunt`.
After each mission Meridian comments on how the player actually played. Hard daily budget cap,
cache, canned fallback lines. Key from a k8s Secret, never in git or in the browser.

## 9. Tests

Unit tests for every new rule, campaign logic and the backend (mocked OpenAI). Automatic player
for balance across the 12 missions. Browser end-to-end smoke test (title → mission → win → map).

## Budget log

| Date | What | OpenAI $ | ElevenLabs credits |
|------|------|----------|--------------------|
| 2026-11-29 | key checks | ~0.00 | 7 |
| 2026-11-29 | art wave 1 (33 images, agent) | 1.12 | |
| 2026-11-29 | art wave 2 (36 images) | 2.32 | |
| 2026-11-29 | art wave 3 (12 battle backdrops) | 0.87 | |
| 2026-11-29 | in-game remarks (gpt-6.1-terra, tests) | < 0.01 | |
| 2026-11-29 | 202 voice lines (eleven_v3), 14 effects, 2 music tracks | | ≈ 1.4 $ by the usage API |

| 2026-11-29 | 8 music tracks (act1–4, boss, victory, defeat, ending) | | ≈ 3 700 credits |

**ElevenLabs quota.** The account has a hard monthly credit ceiling shared with Mimamo. The first music run
stopped on `quota_exceeded` (ceiling 51 564). Michael raised the ceiling to 188 926 the same day and the 8
missing tracks were generated. Always read `GET /v1/user/subscription` before a batch.

## Work log

- 2026-11-29: plan written.
- Simulation rewritten (`src/sim/game.ts`, `rules.ts`): mission rules, perks, abilities, evolutions,
  targeting, wisps, wardens, final boss, two spawners, combo, stats. 39 tests.
- Story written (`src/story/`): cast, 12 mission scripts, cutscenes, barks; campaign table; Lab tree.
- Backend done by an agent (`server/`, 86 tests): static files, `/api/taunt`, `/api/save/:id`.
- Art wave 1 delivered (`public/assets/art/`), wave 2 commissioned (logo, 12 locations, codex, icons).
- Voices and effects generated (`public/assets/voice`, `sfx`), music partly.
- DONE since: profile, Preact interface, battle controller, field effects, audio manager, balance per
  mission, Node server image with volume and key secret, server saves with transfer code, e2e test.
- (old next list) `src/meta/profile.ts`, then the Preact UI (title, map, briefing, HUD, inspector, debrief, lab,
  codex, cutscenes), field upgrades (backdrops, ability effects, boss), audio manager, balance bot per
  mission, e2e test, Dockerfile on the Node server, k8s secret + PVC, deploy.

- Delivered: deployed on k3s, 137 unit tests, 16 end-to-end checks. OpenAI total ≈ 4.3 $; ElevenLabs ≈ 1.4 $.
- Open: a human playtest of the balance and of the audio.
- 2026-11-29 (later): Michael raised the ElevenLabs ceiling; the 8 missing tracks were generated and wired
  (battle themes per act, boss, victory and defeat jingles, ending theme).
- 2026-11-29 (evening): the repository became a monorepo of three versions (`original/`, `v2/`,
  `city-of-light/`) behind a version chooser (`launcher/`); paths in this plan are relative to
  `city-of-light/`.
