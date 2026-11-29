# Illustrated art pipeline

Illustrations around the gameplay (title, campaign maps, portraits, cutscenes, battle backdrops, boss emblem),
generated with OpenAI's image API (`gpt-image-2.5-sunburst`) and optimised with Pillow.

| Path | Content | In git |
| --- | --- | --- |
| `tools/art/assets.json` | style bible, one entry per asset with its **final prompt**, size, quality, reference images | yes |
| `tools/art/gen.py` | generator (resumable, budget-capped, logs every call) | yes |
| `tools/art/post.py` | raw PNG → final WebP + `manifest.json` + review contact sheets | yes |
| `tools/art/log.jsonl` | one line per API call (time, asset, model, size, quality, usage, cost) | yes |
| `art-src/<name>.png` | raw originals (`art-src/_old/` keeps replaced versions, `_sheet-*.jpg` are contact sheets) | no (ignored) |
| `public/assets/art/<name>.webp`, `manifest.json` | what the game loads | yes |

No dependency beyond Python 3 + Pillow. The API key is read at run time from `~/.config/mimamo/openai_api_key`
and is never printed or written.

## Regenerate one asset

```bash
python3 -I tools/art/gen.py --list              # status of every asset and money spent so far
# edit the asset's prompt in tools/art/assets.json, then:
python3 -I tools/art/gen.py --force act2-map    # the previous raw goes to art-src/_old/
python3 -I tools/art/post.py                    # rebuild all finals, manifest.json and contact sheets
```

`python3 -I tools/art/gen.py --all` generates only what is missing (an asset whose `art-src/<name>.png` exists is
skipped), 4 calls at a time. The generator refuses to start a call once the logged total would pass the budget
(`BUDGET` in `gen.py`, 22 USD). Cost comes from the `usage` object of each response (5 $/M text input tokens,
8 $/M image input tokens, 30 $/M image output tokens).

An asset with `"refs": [...]` goes through `/v1/images/edits` with those raw images as references (character
expressions from the base portrait, cutscenes showing a character or the city). Regenerating a base portrait
means regenerating its expressions afterwards (`--force` each). Transparent assets use `background: "transparent"`
(`"transparent": true`); `post.py` fails if the alpha channel is not real. `input_fidelity` is not supported by
this model.

## Style bible

Every prompt ends with one of the style blocks of `assets.json` (`style.default`, `portrait`, `battle`, `boss`).
The core one:

> cinematic neon-noir digital painting, high-end sci-fi concept art, stylised and elegant (not cartoon, not anime,
> not photoreal stock). Deep black and midnight-blue shadows, luminous thin neon line-work and glowing geometric
> motifs (circles, squares, triangles), strong bloom and volumetric light, restrained palette of cyan,
> magenta-violet and warm yellow, with red reserved strictly for the enemy. Clean shapes, subtle film grain, high
> detail. No text, no letters, no watermark, no UI, no border.

Rules that keep the set coherent:

- **The Prime** is always an upright, perfectly circular thin white ring facing the viewer (a portal, never a
  horizontal halo). City views use `title` as a reference image.
- **The Red Shift** is hollow wireframe shapes with glowing red outlines; red appears nowhere else.
- **Characters**: Vega = cyan faceted hologram, triangle on the forehead, high collar, shoulders dissolving into
  square particles; Orin = grey cropped hair and beard, scar on the brow, dark coat with amber piping and a square
  insignia; Kite = goggles, yellow streak, grease smudge, tool behind the ear, yellow circuit lines; Meridian = red
  and magenta glass shards, hollow glowing eyes, crown of shards.
- **Portraits**: bust, head in roughly the top 55 %, transparent background, rim light in the character's colour.
  `post.py` fades the alpha on the left and right 7 % so shoulders cut by the frame do not end in a hard line.
- **Battle backdrops**: strictly top-down, mean luminance around 15/255, no focal point.

## Finals

Portraits 768x1152 and boss 512x512 (WebP with alpha), everything else 1920x1280. WebP quality 82, method 6,
lowered step by step only when a file passes its size limit (250 KB portraits, 450 KB landscapes).
