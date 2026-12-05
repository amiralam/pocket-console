# Pocket Console style guide

How the images and sounds in Pocket Console were made, so new ones match what shipped. The look is called **Sketchbook** and was chosen on 2026-11-27. Every asset in `public/` follows it.

This guide covers generating media files. For how to use them in code, see [PROTOCOL.md](PROTOCOL.md). The source of truth for interface colours and fonts is `public/console/ui.js`. The tools are in `tools/art/` and `tools/audio/`. Agents follow the step-by-step procedure in `.claude/skills/pocket-console-assets/`.

Contents:
1. The look
2. Rules
3. What it is not
4. Colour
5. Type
6. The cast
7. Asset types and specs
8. Writing an image prompt
9. Generating with Codex
10. Post-processing
11. Icons
12. Sound
13. Review checklist
- Appendix: the image prompts that shipped

---

## 1. The look

Every picture should look like a page from a character designer's sketchbook:
- Loose, confident graphite and brown-black ink lines, with a few construction lines left in.
- Flat gouache colour with dry-brush texture, on warm cream paper.
- A limited mid-century palette.
- Humorous caricature people: big noses, long lanky limbs, mustaches, glasses, hats, expressive poses.
- Charming, witty and grown-up, like a vintage magazine cover or a picture book for adults.

The sound matches it. The music is played by small acoustic mid-century bands, like the score of a 1950s or 60s cartoon. The effects are real objects (paper, pencil, wood, glass, brass) plus a few classic cartoon noises.

Why this look: it follows reference boards of hand-drawn character design sketches and editorial, mid-century illustration. Characters are central. A recurring cast appears as the player avatars, on the title screen and in the game covers.

![The title screen art: the cast on a sofa playing with their phones](public/console/brand.webp)

## 2. Rules

1. **No text in any image.** No letters, numbers, signatures, logos, interface elements or watermarks. Titles and labels are set in code with the fonts in [section 5](#5-type).
2. **Never name an artist, studio, film, game or brand in a prompt.** Describe the style in words; the style block in [section 8](#8-writing-an-image-prompt) already does this.
3. **Original characters and designs only.** Nothing may resemble an existing character, celebrity, artist's signature work, game or brand.
4. **Not 3D and not glossy.** No neon, bloom, airbrushed gradients or photorealism.
5. **Player colours only ever mean "this player".** A seat colour belongs to its player and that player's cast character. It is never decoration and never carries meaning such as yes, no or danger (PROTOCOL.md).
6. **Gold means a reward, and gold art always has its own shape** (a star, the crown, the trophy). That way it never reads as the mustard player.
7. **Leave room for the interface.**
   - Backgrounds keep a calm, plain middle.
   - Covers keep the action in a horizontal band through the middle.
   - The title art keeps its upper half empty for the title.
8. **People come from the cast.** Pass the cast reference sheet with every prompt that draws a person, so faces, glasses and clothes stay the same.
9. **Sound is instrumental and acoustic:**
   - no vocals and no synths;
   - real objects or classic cartoon effects;
   - every sound has a synth fallback in code, because a missing file must never leave a game silent (PROTOCOL.md).

## 3. What it is not

- **Midnight Glass:** the first art pass used glossy neon 3D renders on dark glass. It was rejected because it didn't match the intended feel. It is kept for reference in `~/Development/projects/wii-snapshots/2026-11-27-midnight-glass/`.
- **Pencil only, never chosen:** raw graphite with a single terracotta spot colour. It was offered as an alternative title screen (`alternative-pencil-style.jpg` and the `brand-raw` prompt in the archive) and not chosen. Don't use it unless that decision changes.

## 4. Colour

There are two palettes, and they are not the same thing:
- **The illustration palette** goes into image prompts. Paint drifts, so generated art lands near these colours, not on them.
- **The interface palette** is what the code draws with. It lives in `public/console/ui.js`; import it from there and don't copy the values into new places.

### Illustration palette

These eight colours are written into every image prompt through the style block.

| Colour | Hex | Where it appears in the shipped art |
|---|---|---|
| Warm cream paper | `#efe6d3` | The page under everything; empty areas |
| Ink | `#2a2420` | All linework (brown-black, never pure black) |
| Terracotta red | `#d9573f` | Cap's scarf, house fronts, roof tiles |
| Mustard ochre | `#e2a63b` | Gold rewards, Bun's turtleneck, house fronts |
| Sage green | `#8fa77f` | The lineup wall, Walrus's jacket |
| Dusty teal | `#3f7f7c` | Beanie's coat, Walrus's bow tie, shutters |
| Slate blue-grey | `#7d93ab` | The dusk sky, Beanie's hat |
| Soft coral | `#e9876b` | The ball on the Orb Smash cover and icon, lanterns, rosy cheeks and noses |

### Seat colours and the cast

Each player seat has a colour, given out by the server in seat order (8 phone seats). Seats 1-4 and the Keyboard have a cast character wearing that colour; seats 5-8 don't yet. When their characters are drawn, they become cast numbers 6-9 (`av6`-`av9`, `p6`-`p9`, because the Keyboard keeps 5), and `DRAWN` in `ui.js` goes up to match. The hex values come from `PLAYER_COLORS` and `KEYBOARD_COLOR` in `ui.js`, and from `COLORS` in `server.js`.

| Seat | Colour | Character | What they wear in that colour | Files |
|---|---|---|---|---|
| 1 | `#d2453c` red | Cap | terracotta scarf | `cast/av1.webp`, `p1.webp` |
| 2 | `#4e79a7` blue | Beanie | slate-blue knit beanie | `cast/av2.webp`, `p2.webp` |
| 3 | `#e0a532` mustard | Bun | mustard turtleneck | `cast/av3.webp`, `p3.webp` |
| 4 | `#4e9a6a` green | Walrus | sage-green tweed jacket | `cast/av4.webp`, `p4.webp` |
| 5 | `#d46f97` rose | not drawn yet | | the initial on a rose disc |
| 6 | `#2b8ec7` cerulean | not drawn yet | | the initial on a cerulean disc |
| 7 | `#a0673f` cinnamon | not drawn yet | | the initial on a cinnamon disc |
| 8 | `#5c5f6e` charcoal | not drawn yet | | the initial on a charcoal disc |
| Keyboard | `#8e5a8c` plum | Quiff | plum jacket | `cast/av5.webp`, `p5.webp` |

If a seat colour ever changes, repaint that character's garment to match.

### Colours that carry meaning

These are in `ui.js` → `COLORS`:
- `gold` `#e2a63b` means a reward.
- `warn` `#e0662a` means urgency or danger.
- `ok` `#3e8e5e` means yes or done.
- `paper`, `bg` and `ink` are the card, page and text colours.

For meaning, use shapes, the game's accent colour (`api.accent`) or `COLORS.warn`, never a seat colour. For text in a player's colour on paper, use `ui.deep(color)`, because the plain seat colours are too light to read as text.

## 5. Type

| Role | Font | Used for |
|---|---|---|
| Display | **Fraunces**, a soft editorial serif (`public/fonts/fraunces.woff2`, OFL licence) | titles, big numbers, headings |
| Interface | the system sans | labels, buttons, body text |
| Hand | **Caveat** (`public/fonts/caveat.woff2`, OFL licence) | small handwritten asides |

Text is always set in code and never painted into an image.

## 6. The cast

There are five original characters, one per seat colour, drawn as head-and-shoulders busts. They are:
- the player avatars (`ui.avatar` draws them on a disc of the seat colour);
- the people on the title screen;
- the people in the game covers.

Blend In adds a sixth, the Faker.

The handles below are only for talking about them. They have no official names. In prompts, describe them by how they look, because that is what kept them consistent. For example: "the lanky man with the flat cap and red scarf".

| Handle | Seat | Look (keep all of these) | Personality |
|---|---|---|---|
| **Cap** | 1, red | Tall and lanky, long pointed nose, thin curled mustache, grey-brown tweed flat cap, fringed terracotta scarf, tan coat | Sly, theatrical; swings his phone like a bat |
| **Beanie** | 2, blue | Round and jolly, huge curly brown beard, tiny round glasses, slate-blue knit beanie with a pompom, teal coat over a cream cable-knit sweater | Big laugher, arms in the air |
| **Bun** | 3, mustard | Woman with a tall curly brown bun, big cat-eye glasses, small gold earrings, red lips, mustard ribbed turtleneck | Knowing sideways glance, cool and competitive |
| **Walrus** | 4, green | Old and bald, enormous white walrus mustache, bushy white eyebrows, big ears, sage-green tweed jacket, teal bow tie | Grumpy, suspicious squint |
| **Quiff** | keyboard, plum | Gangly young man, tall brown quiff, big ears, freckles, plum jacket over a white shirt | Eager, leaps off the sofa cheering |
| **The Faker** | Blend In only | Beige trench coat with the collar up, brown fedora, an obvious novelty disguise of big plastic glasses with a giant fake nose and bushy fake mustache | Shifty, trying very hard to look innocent |

All of them share:
- rosy cheeks and soft pink-orange noses;
- brown ink outlines with a little cross-hatching;
- visible paper grain and dry-brush gouache texture.

**Reference images** (pass these when drawing any of them):
- `art/reference/cast-sheet.png`: the original lineup all five busts were cut from.
- `art/reference/faker-sheet.png`: the Faker and the detective's magnifier.

The cut-outs that shipped (`public/console/cast/p*.webp`, `public/games/blend-in/faker.webp`) also work as references.

## 7. Asset types and specs

"What came back" is what the image tool returned on 2026-11-27. It is an observation, not a promise.

| Asset | Shipped examples | What came back | Ship as | Composition |
|---|---|---|---|---|
| **Background** | `games/*/bg.webp` | 1672×941 PNG | WebP, resized to 1920 px wide (1920×1081), quality 84, no alpha; 144–256 KB | Landscape 16:9. A calm, plain middle where the game draws; detail at the edges. No people. |
| **Title art** | `console/brand.webp` | 1672×941 PNG | Same as a background; 372 KB | 16:9. The cast in the lower third, the upper 55% empty paper for the title. |
| **Menu cover** | `games/*/cover.webp` | 1672×941 PNG | WebP 960×540, quality 82; 88–152 KB | 16:9, but the menu card shows a short, wide strip of it (fixed height, centred crop). Keep faces and action in the middle band, with generous margins above and below. Usually starring the cast. |
| **Object sprite** | `orb`, `gold`, `bomb`, `trophy` (512); `star`, `marble` (384); `crown` (320); `sparkle` (256) | A sheet of 2–3 objects, 2172×724 or 1774×887 RGBA | Square WebP with alpha, 256–512 px; 16–80 KB | One object per slot, centred, seen straight on, a clean closed ink outline, solid fill inside, no ground shadow. |
| **Recolourable sprite** | `orb`, `marble` | Same as an object sprite | Same | Light neutral warm grey with no pattern. The game multiplies it by a player's colour with `ui.tint`, so the ink stays dark and the body takes the colour. |
| **Character bust** | `cast/p1–p5`, `faker`, `magnifier` | A 1536×1024 or 2172×724 RGBA sheet | WebP with alpha, 384 px tall, natural width (159–399 px) | Head and shoulders, the same size and eye level as the cast. |
| **Avatar** | `cast/av1–av5` | Cut from the busts | WebP with alpha, 256×256 | A square crop around the head. `ui.avatar` puts it on a seat-colour disc. |
| **Icon** | `games/*/icon.svg` | Written by hand | SVG, 96×96 viewBox | See [section 11](#11-icons). Only used when a game has no cover. |

In code, load images with `api.image()`. Draw them with:
- `ui.cover()` for backgrounds;
- `ui.sprite()` for objects;
- `ui.tint()` to recolour a sprite.

Always keep a drawn fallback (PROTOCOL.md). The menu finds `cover.webp` and `icon.svg` in the game's folder by file name; nothing in `meta.json` points at them.

## 8. Writing an image prompt

### The parts, in order

1. **Reference preamble**, only when passing reference images.
2. `Use $imagegen to generate this image.`
3. **Use case:** what the image is for, its format, and how the game will use it. For example: "full-screen background", "it will be cropped to a wide strip", "meant to be recolored". The model composes better when it knows the job.
4. **Subject:** what is in it, described plainly. Name cast members by their look.
5. **Composition:** where the empty space goes, as a percentage when it matters. Also the separation and transparency, and what must *not* be in the image ("No people, no cars").
6. **The style block**, word for word.
7. `Save the result to <absolute path> (copy the generated PNG there).`

Steps 2–7 run together as one paragraph, each separated by a single space.

### The style block (word for word)

```text
Art direction for the whole set: hand-drawn editorial illustration from a character designer's sketchbook. Loose, confident graphite pencil and brown-black ink linework with a few visible construction lines, flat gouache color fills with dry-brush texture and slightly imperfect edges. Limited mid-century palette: warm cream paper (#efe6d3), ink (#2a2420), terracotta red (#d9573f), mustard ochre (#e2a63b), sage green (#8fa77f), dusty teal (#3f7f7c), slate blue-grey (#7d93ab), soft coral (#e9876b). Humorous caricature proportions where characters appear: big noses, long lanky limbs, mustaches, glasses, hats, expressive poses. Charming, witty, sophisticated, like a vintage magazine cover or a children's picture book for adults. NOT 3D, NOT glossy, NO neon, NO bloom, NO airbrushed gradients, NO photorealism. Original characters and designs only: must not resemble any existing character, celebrity, artist's signature work, game or brand. Absolutely no text, letters, numbers, signatures, logos, UI elements or watermark.
```

### The reference preamble (word for word)

Put it before everything else, and use absolute paths separated by spaces:

```text
Reference images: first open each of these local files with the view_image tool so they are visible in context: /abs/path/one.png /abs/path/two.png. Use them ONLY as the style and character reference (same characters, same line quality, same palette and paper feel); do not copy their composition.
```

What to pass:
- **Anything with people:** the cast sheet.
- **A cover:** the cast sheet plus that game's background, so the scene matches the play screen.
- **A new character:** the cast sheet, and ask for "the same drawing style and scale as the reference busts".

The references that shipped were PNGs. If a tool refuses WebP, convert it first: `sips -s format png in.webp --out ref.png`.

### Brief patterns

Fill in the angle brackets. The appendix has the exact brief for every asset that shipped.

**Background**
```text
Use case: full-screen background for <what the game is>, landscape 16:9. <The setting> painted in gouache: <what fills the edges>. The large middle area stays calm and plain for <interface panels | the objects that fly from there>. No people, <no clutter> in the middle.
```
If the game needs a particular spot, such as a vanishing point, ask for it, but expect to miss. The street was asked to vanish 42% down from the top, and it came out at 49%. Measure where it actually landed and pin it in code; Orb Smash does this with `BG_VP` and `ui.cover`.

**Menu cover**
```text
Use case: key art for a game card in a menu, landscape 16:9; it will be cropped to a wide strip, so keep <all heads and faces | the whole action> inside the middle horizontal band with generous margins at top and bottom. <A scene from the game, with cast members named by their look>. <Funny, theatrical | dynamic, full of motion>.
```

**Sprite sheet** (two or three objects)
```text
Use case: game sprite sheet. Wide landscape image. Exactly <N> separate objects in one horizontal row, same size, each fully separated by wide gaps of empty transparent background, transparent background (real alpha), no shadows on the ground, no paper. Clean closed silhouettes with solid fill inside a confident ink outline. (1) <object>; (2) <object>; (3) <object>. Each object viewed straight on, centered.
```
To make a sprite the game can recolour, describe it as "in light neutral warm grey gouache ... no pattern, meant to be recolored".

**Character or prop bust** (with the cast sheet as reference)
```text
Use case: game character sprite sheet. Wide landscape image. Exactly two separate objects in one row, separated by a wide gap of empty transparent background, transparent background (real alpha), no ground shadow, no paper. Clean closed silhouettes with solid gouache fill inside the ink outline, same drawing style and scale as the reference busts. (1) <a head-and-shoulders bust of ...>; (2) <a prop>.
```

### What we learned

- **Separation isn't guaranteed.** Asking for objects "fully separated by a wide strip" still produced five busts that touched; they had to be cut apart along seams ([section 10](#10-post-processing)). Keep sheets to two or three objects, and ask for wide gaps anyway.
- **"Transparent background (real alpha)" works**, but the edges come back with faint coloured halos. Remove them in post-processing.
- **Exact geometry is approximate.** Vanishing points, percentages and "same size" all land near the request, so measure the result.
- **Covers can come back with a painted paper border.** Check whether it shows on the menu card.
- **Generate in dependency order:** the cast first, then backgrounds, then covers and new characters that reference them.
- **Describe, don't cite.** Words like "vintage magazine cover" and "picture book for adults" set the tone without naming anyone.

## 9. Generating with Codex

The images were made with OpenAI's image model through the Codex CLI's `$imagegen` skill:

```sh
codex exec --skip-git-repo-check -s workspace-write -C <work dir> "<prompt>"
```

`tools/art/gen.py` wraps that command:

```sh
python3 tools/art/gen.py <scratch>/<name>.png <name>.brief.txt [--cast] [--ref file ...] [--dry-run]
```

- It builds the full prompt from a brief: the preamble and the style block come from this guide, so the guide stays the only copy.
- It copies the references into Codex's work folder.
- It saves the exact prompt next to the image.
- It handles the fallback below.

Given the briefs in the appendix, it rebuilds all 12 shipped prompts.

- `-C` sets the folder Codex may write in, and `-s workspace-write` lets it save the file there. Generate into a scratch folder, never straight into `public/`.
- If the PNG isn't at the path you asked for, Codex still saved it under `~/.codex/generated_images/<session id>/`. The session ID is on the `session id:` line of its output; take the newest PNG there.
- Keep every raw image and its exact prompt. The 2026-11-27 sources are in `~/Development/projects/wii-snapshots/2026-11-27-sketchbook-art-sources/`:
  - `raw/`: the untouched PNGs;
  - `prompts/`: the full prompts;
  - `gen2.sh` and the processing scripts, the one-off originals of `tools/art/`.

  That folder exists only on the machine the art was made on. You don't need it: this guide's prompts, numbers and the references in `art/reference/` are enough to redo every step.

## 10. Post-processing

These are the steps and numbers the shipped assets went through. `tools/art/process.py` does each of them; run it with `-h` for usage. It needs Pillow, and its `seams` command also needs numpy. Run on the archived raw images, it rebuilds all 27 shipped images byte for byte.

1. **Clean the alpha:** any alpha below 16 becomes 0, which removes the halo.
2. **Find the objects:** a column counts as occupied if any pixel in it has alpha above 40. Each run of occupied columns wider than 40 px is one object, and there must be exactly as many as you asked for.
3. **Crop** each object to its bounding box (alpha above 40).
4. **Objects:** pad to a square with the object centred, then resize with Lanczos to the final size (512, 384, 320 or 256).
5. **Busts:** keep the aspect ratio and resize to 384 px tall.
6. **Busts that touch:** cut along the vertical seam that crosses the least alpha, searched within ±110 px of each gap (`process.py seams`). Then crop and resize as in step 5. The cast sheet was cut with gaps at 305, 646, 925 and 1260.
7. **Avatars:** take a square crop around each head, then resize it to 256×256 (`process.py avatar`).
   - The crop centre and size were picked by hand for each character; the shipped values are listed in `process.py -h`.
   - Check each one the way `ui.avatar` shows it: clipped to a circle on a seat-colour disc, inside an ink ring about 7% of the radius wide.
8. **Sprites and busts** are saved as WebP with alpha, method 6:
   - quality 86 for pieces cut from a sheet (steps 4–5);
   - quality 84 for the cast busts and avatars (steps 6–7).
9. **Backgrounds and covers:** convert to RGB, resize with Lanczos to 1920 or 960 px wide, and save as WebP at quality 84 or 82 (method 6).
   - The Orb Smash street is busier and came out at 411 KB.
   - It ships re-exported with `cwebp -q 76 -m 6 -sharp_yuv`, at 252 KB (`process.py bg --cwebp 76`).
10. **Re-measure anything the code depends on.** Orb Smash stores where each sprite's body sits and how big it is (`BODY`), the bomb's fuse tip (`FUSE`), and the street's vanishing point (`BG_VP`). If you replace one of those images, measure again and update the numbers.

## 11. Icons

Icons are the menu card's fallback when a game has no cover. They are written by hand as SVG:
- **Canvas:** a 96×96 viewBox with `fill="none"`.
- **Lines:** ink strokes (`#2a2420`), `stroke-linecap="round"` and `stroke-linejoin="round"`, stroke width 2–4.
- **Fills:** one or two flat colours from the illustration family. The shipped icons use coral `#e9876b`, ochre `#e2a63b`, teal `#3f8f8c`, berry `#9a3550` and sage `#8fa77f`, plus paper `#f7f1e3` for highlights.
- **Secondary lines** (motion swooshes, shading) at opacity 0.3–0.7.
- No text.

## 12. Sound

### What it sounds like

- **Music:** small acoustic mid-century bands. The instruments used so far:
  - vibraphone, felt piano, muted trumpet, clarinet, accordion, tuba;
  - marimba, xylophone, glockenspiel, pizzicato strings;
  - upright bass (walking or slapped), brushed snare;
  - woodblock, shaker, finger snaps, claps.
- **Era cues** that worked: "a 1950s picture-book cartoon", "a vintage 1960s cartoon", "a 1960s animated educational film", "a 1950s detective cartoon".
- **Effects:** real objects (paper, pencil, wood, glass, a brass bell, a rubber stamp, playing cards, a clock, a flash bulb) plus classic cartoon effects (slide whistle, cork pop, cartoon bomb, cartoon punch). Nothing electronic.
- **Each game gets** one looping soundtrack, an effect for each of its main events, and a short end sting. The console has its own menu loop and interface sounds.

### Music: ElevenLabs `compose_music`

Settings: `force_instrumental: true`, and `music_length_ms` 90000–120000. The longer track gives the loop finder more to choose from.

Pattern:
```text
Instrumental <mood and genre> for <the game and its setting>. <Tempo feel> around <N> BPM. <Lead instruments> carry a <adjectives> melody; <rhythm section>. <Mood words>, like <an era cartoon reference>. [Sparse and quiet enough for people to talk over.] <Even energy throughout | Full energy from the first second>, no long intro, no fade-out and no final ending, so it can loop. No vocals.
```

Every music file is cut into a seamless loop with `tools/audio/loop.py`. These are the prompts that shipped:

| Track | Loop length (`loop.py` arguments) | Prompt |
|---|---|---|
| Menu (`console/sound/menu.mp3`) | 80.0 s (defaults) | Instrumental mid-century lounge jazz for a cozy living-room game console menu. Relaxed medium swing around 96 BPM. Vibraphone carries a gentle, whimsical, hummable melody; soft walking upright bass; brushed snare and light ride cymbal; warm felt piano comping; occasional muted trumpet answering phrases. Warm, slightly vintage tape sound, like the score of a 1950s picture-book cartoon. Even energy throughout, no long intro, no fade-out and no final ending, so it can loop. No vocals. |
| Orb Smash | 83.2 s (defaults) | Instrumental upbeat street-festival caper music for a fast arcade party game set on an old European town street at dusk under paper lanterns. Lively two-step swing around 150 BPM. Accordion and clarinet trade a bouncy, catchy melody; slapped upright bass; snappy snare shuffle with rim clicks; hand claps; tuba on the off-beats; playful pizzicato flourishes. Fun, energetic, comedic and a little mischievous, with a vintage 1960s cartoon feel. Full energy from the first second, no slow intro, no fade-out and no final ending, so it can loop. No vocals. |
| Star Roll | 74.0 s (`4 14 0.5 0.8`) | Instrumental playful, bouncy music for a marble-rolling party game played on a sheet of graph paper taped to an artist's desk. Around 120 BPM. Marimba and xylophone play a curious, cheerful melody with glockenspiel sparkles; pizzicato strings; woodblock and soft shaker; light upright bass. Feels like a whimsical 1960s animated educational film: clever, light and tidy. Even energy throughout, no long intro, no fade-out and no final ending, so it can loop. No vocals. |
| Blend In | 87.3 s (`6 18 6`) | Instrumental sneaky comedic noir jazz for a party game about spotting an impostor in a police lineup. Slow tiptoeing tempo around 88 BPM. Walking upright bass, brushed snare, finger snaps, a muted trumpet with a sly, suspicious melody, vibraphone and a low clarinet answering, occasional soft piano stabs. Mysterious, playful and a little tense but never scary, like a 1950s detective cartoon. Sparse and quiet enough for people to talk over. Even energy throughout, no long intro, no fade-out and no final ending, so it can loop. No vocals. |
| Tall Tales | 80.0 s (`4 14 4 0.75`) | Instrumental whimsical, mischievous storytelling music for a bluffing trivia party game where friends swap outrageous tall tales in a cozy fireside den. Easy medium bounce around 108 BPM. Clarinet and muted trumpet trade a sly, winking, hummable melody, as if each phrase is a story that grows a little taller; plucky banjo and pizzicato strings; walking tuba and upright bass; brushed snare and woodblock; occasional slide trombone wink. Playful, cheeky and warm, like a 1950s picture-book cartoon about a fisherman's exaggerated story. Sparse and quiet enough for people to talk over. Even energy throughout, no long intro, no fade-out and no final ending, so it can loop. No vocals. |
| Wisecracks | 62.1 s (defaults) | Instrumental cheeky, bouncy vaudeville comedy-club music for a party game where friends write funny answers that go head to head on a little cabaret stage. Jaunty medium bounce around 116 BPM. Muted trumpet and clarinet trade a cheeky, witty, hummable melody with playful little pauses, like a comedian timing a joke; honky-tonk upright piano comping; walking upright bass; brushed snare with the odd rimshot accent; occasional slide trombone and woodblock winks. Playful, witty and warm, like a 1950s cartoon about a nightclub comic. Sparse and quiet enough for people to talk over. Even energy throughout, no long intro, no fade-out and no final ending, so it can loop. No vocals. |
| Crossed Wires | 81.6 s (defaults) | Instrumental quizzical, comedic puzzle music for a party game where friends answer questions down the line in a vintage telephone exchange, and one of them has a crossed wire. Easy tiptoeing bounce around 100 BPM. Bassoon and oboe trade a curious, slightly lopsided, hummable melody, as if each phrase answers a question nobody quite asked; celesta twinkles; plucked harp; light upright bass; temple blocks and soft brushes. Puzzled, playful and warm, like a 1960s cartoon about a mixed-up switchboard operator. Sparse and quiet enough for people to talk over. Even energy throughout, no long intro, no fade-out and no final ending, so it can loop. No vocals. |

### Stings: `compose_music`, 4000–5000 ms

Pattern:
```text
Very short instrumental <ending fanfare | reveal sting | getaway sting>: <instruments> play <a musical gesture>, ending on <a final chord> with <a cymbal or other hit> that rings out. <Mood>. Starts immediately. No vocals.
```

| Sting | Length | Prompt |
|---|---|---|
| Orb Smash `end` | 5 s | Very short instrumental ending fanfare for a street-band arcade game: accordion, clarinet, tuba and snare play a quick, triumphant, comedic "ta-da!" flourish ending on a big final chord with a cymbal crash that rings out. Starts immediately. No vocals. |
| Star Roll `end` | 4 s | Very short instrumental ending flourish: marimba and xylophone run quickly upward into a bright glockenspiel "ta-da!" final chord with a woodblock hit, then ring out. Cheerful and tidy, 1960s cartoon feel. Starts immediately. No vocals. |
| Blend In `caught` | 4 s | Very short instrumental comedic detective reveal sting: three dramatic muted-brass hits "dun, dun, DUNNN!" with a timpani roll and a final cymbal, like a 1950s detective cartoon unmasking the culprit, then ring out. Starts immediately. No vocals. |
| Blend In `escaped` | 4 s | Very short instrumental sneaky getaway sting: a sly clarinet tiptoes up and down over pizzicato strings and ends with a cheeky trombone slide, like a cartoon thief slipping away unnoticed. Comedic. Starts immediately. No vocals. |
| Blend In `final` | 5 s | Very short instrumental jazzy finale: muted trumpet and vibraphone play a triumphant "case closed" flourish over walking bass and brushes, ending on a warm final chord with a brushed cymbal swell that rings out. Starts immediately. No vocals. |
| Tall Tales `final` | 5 s | Very short instrumental ending fanfare for a fireside storytelling party game: clarinet, muted trumpet, banjo and tuba play a quick, cheeky "and that's the truth!" flourish ending on a warm final chord with a cymbal crash that rings out. Playful, 1950s cartoon feel. Starts immediately. No vocals. |
| Wisecracks `final` | 5 s | Very short instrumental ending fanfare for a comedy-club party game: muted trumpet, clarinet, upright piano and drums play a quick, cheeky punchline flourish ending on a big warm final chord with a cymbal crash that rings out. Playful, 1950s cartoon feel. Starts immediately. No vocals. |
| Crossed Wires `final` | 5 s | Very short instrumental ending fanfare for a telephone-exchange party game: bassoon, oboe, celesta and harp play a quick, cheeky "line cleared!" flourish ending on a warm final chord with a cymbal crash that rings out. Playful, 1960s cartoon feel. Starts immediately. No vocals. |

### Effects: ElevenLabs `text_to_sound_effects`, 0.5–1.5 s

Pattern:
```text
[loud close-up] <object> <action> <on what>, <single | one> <character of the sound>, [short], [starts instantly]
```

**The main lesson:** short prompts (0.6 s or less) for soft sounds often came back nearly silent. That happened with the bat hit, the marble knock and the clock tick. The desk bell, rubber stamp and woodblock came back faint. Asking again with **"loud close-up"** and **1 s** fixed all of them except the bat hit. For that one, "loud close-up cartoon bonk" still failed; "wooden baseball bat cracks a ball" and "big punchy cartoon punch impact" worked.

These are the prompts that shipped:

| File | Length | Prompt |
|---|---|---|
| `console/tick` | 0.5 s | a single soft pencil tap on a wooden desk, short dry click, close-mic, no reverb |
| `console/join` | 0.6 s | cheerful cartoon pop, a cork popping out of a bottle with a tiny bright bubble, short |
| `console/leave` | 0.8 s | short comedic descending slide whistle, playful goodbye |
| `console/open` | 0.8 s | a large sheet of paper flipped over and slid quickly across a table, quick papery whoosh |
| `console/power` | 1.5 s | warm gentle two-note vibraphone chime rising, like a soft vintage doorbell, welcoming |
| `console/count` | 1 s | loud close-up woodblock percussion hit, single bright hollow knock |
| `console/go` | 0.7 s | one short sharp referee whistle blast to start a game |
| `orb-smash/hit` | 0.8 s | wooden baseball bat cracks a ball, loud sharp wooden crack, outdoors |
| `orb-smash/perfect` | 0.8 s | big punchy cartoon punch impact, comic smack, very loud and snappy |
| `orb-smash/gold` | 1 s | bright magical glockenspiel sparkle arpeggio rising quickly, coin collect reward chime, short |
| `orb-smash/bomb` | 1.5 s | comedic cartoon bomb explosion, punchy boom with a puff of smoke and a few bits of debris falling, starts instantly |
| `orb-smash/whiff` | 0.5 s | fast swoosh of a wooden stick swung through empty air, single short whoosh |
| `star-roll/star` | 0.6 s | single bright twinkle ping, like a small glass bell struck once, a star sparkle, short and clean |
| `star-roll/dash` | 0.5 s | quick burst of a glass marble rolling fast across a sheet of paper, short whoosh |
| `star-roll/bump` | 1 s | loud close-up clack of a heavy glass marble striking a wooden ruler, sharp bright knock |
| `console/deal` | 1 s | a few playing cards dealt quickly onto a wooden table, crisp paper flicks |
| `blend-in/answer` | 1.5 s | loud brass hotel reception desk bell struck once, bright clear ding ringing out |
| `blend-in/discuss` | 0.7 s | a detective's paper notepad flipped open, single page flip |
| `console/check` | 0.5 s | pencil quickly ticking a checkbox on paper, short scratchy check mark |
| `console/clock` | 1 s | loud close-up single tick of a big mechanical clock, crisp metallic tock |
| `console/stamp` | 1 s | loud close-up heavy rubber stamp slammed hard onto a paper document on a wooden desk, deep solid thunk |
| `blend-in/flash` | 0.8 s | vintage camera flash bulb pop with a mechanical shutter click, police mugshot photo |
| `tall-tales/truth` | 1.2 s | loud close-up bright glockenspiel struck twice rising, a cheerful two-note correct-answer ding-ding, ringing out clean, starts instantly |
| `tall-tales/fooled` | 1.5 s | comedic sad trombone wah-wah, a short descending slide trombone fail, one playful phrase, starts instantly |
| `wisecracks/win` | 1.2 s | loud close-up drum rimshot punchline, two quick snare hits and a cymbal splash, one comedy ba-dum-tss, short, starts instantly |
| `wisecracks/sweep` | 1.5 s | a small club audience bursting into enthusiastic applause and cheering, one short lively burst, starts instantly |
| `crossed-wires/unmask` | 1.2 s | loud close-up old telephone bell ringing once, a single bright metallic brrring, short, starts instantly |
| `crossed-wires/caught` | 1 s | loud close-up heavy telephone receiver slammed down onto its cradle, single solid clunk with a tiny bell ding, short, starts instantly |
| `crossed-wires/escaped` | 1 s | comedic cartoon boing of a stretched curly telephone cord springing back, one wobbly twang, short, starts instantly |

### Processing and file specs

Both tools need ffmpeg and numpy.

- **Music:** run `python3 tools/audio/loop.py raw.mp3 public/games/<id>/sound/music.mp3 [start_min start_max end_margin end_min_fraction]`.
  - It finds a loop point on the beat and bakes in a 250 ms crossfade, so the file loops end to start with no seam.
  - Defaults: `4 14 0.5 0.55`.
  - Raise `end_margin` when the track fades out, and `start_min` when it fades in.
  - Output: stereo MP3, 44.1 kHz, 128 kbps; loops of 62–87 s, about 1.0–1.4 MB each.
- **Effects:** run `python3 tools/audio/sfx.py raw.mp3 public/games/<id>/sound/<event>.mp3 [max_seconds]`.
  - It cuts the silence before the attack, trims the dead tail and fades the end.
  - It levels the sound to a -1 dBFS peak, but no louder than -12 dBFS RMS over its loud part.
  - Output: mono MP3, 44.1 kHz, 96 kbps.
  - Only three shipped effects were capped: `go` at 0.55 s, `perfect` at 0.5 s and `bump` at 0.35 s. Every other effect and every sting was left uncapped.
  - Run on the archived raw files, these settings rebuild every shipped effect and sting byte for byte.
- **Stings:** `python3 tools/audio/sfx.py raw.mp3 out.mp3 <max_seconds> stereo`. The length cap comes before `stereo`; `0` means no cap. Output is stereo, 128 kbps.
- **File names and places:**
  - each game: `public/games/<id>/sound/music.mp3` plus one file per event, named after it (`hit.mp3`, `stamp.mp3`). The end sting is `end.mp3` in Orb Smash and Star Roll; Blend In has `caught`, `escaped` and `final`;
  - shared console sounds: `public/console/sound/` (`go.mp3` is the start whistle, `count.mp3` the countdown knock; `deal`, `check`, `clock` and `stamp` are the paper-and-pencil foley Blend In and Tall Tales share). Made for one game, a sound moves here once a second game uses it.
- **Mixing** (set in `public/console/audio.js` and each game):
  - master 0.5, effects 0.8, music 0.34;
  - each call sets its own `vol` (0.4–0.9 in the shipped games);
  - music ducks with `api.musicLevel()`: 0.3 under an end fanfare, and in Blend In 0.4 while people talk or vote and 0.3 at the verdict.
- **Fallback:** every `snd.play()` in code is paired with a synth fallback (`snd.play() || api.audio.tone(...)`).

## 13. Review checklist

**Images**
- [ ] No letters, numbers, signatures or fake lettering anywhere. Zoom in: generators slip these into signs, books and corners.
- [ ] Cream paper, ink lines and flat gouache; no glow, gloss, airbrushed gradients or 3D shading.
- [ ] People match the cast sheet: face, glasses, hair, and the garment in their seat colour.
- [ ] Seat colours appear only on their own character; gold appears only on rewards, and in a reward shape.
- [ ] Viewed in the running app at real size:
  - backgrounds have a calm middle;
  - covers keep the action inside the visible strip;
  - nothing important sits under the interface.
- [ ] Sprites: no halo on light or dark backgrounds, a closed outline, centred, the right size.
- [ ] Format, size and file weight match [section 7](#7-asset-types-and-specs).
- [ ] Any measurements the code uses have been redone (`BODY`, `FUSE`, `BG_VP`).
- [ ] The raw image and its exact prompt are archived.

**Sound**
- [ ] Instrumental, acoustic, and the era fits the game.
- [ ] Music: listen across the loop point for two or three cycles.
- [ ] Effects start the instant they are triggered, aren't nearly silent, and sit at a similar level to their neighbours.
- [ ] A synth fallback exists in code.
- [ ] Heard in the actual game, with the music on.

---

## Appendix: the image prompts that shipped

Each block is the *brief*: parts 3–5 of [section 8](#8-writing-an-image-prompt), word for word. To rebuild a full prompt, add, in this order:
- the reference preamble, if references are listed;
- `Use $imagegen to generate this image. `;
- the brief;
- a space and the style block;
- ` Save the result to <path> (copy the generated PNG there).`

The reference paths below point at the files that now hold those references.

<details>
<summary><b>Cast lineup sheet</b> → <code>public/console/cast/p1–p5.webp</code>, <code>av1–av5.webp</code></summary>

References: none

```text
Use case: character lineup sheet for game player avatars. Wide landscape image, 3:2. Five original caricature characters shown as head-and-shoulders busts in a single horizontal row, all the same size and at the same eye level, each one fully separated from its neighbors by a wide strip of empty transparent background (no overlaps, no shared shadows). Transparent background (real alpha), no paper, no ground, no frame. Each bust has a clean closed silhouette with solid gouache fill inside the ink outline. Left to right: (1) a tall lanky man with a long pointed nose, thin curled mustache and a flat cap, wearing a terracotta red scarf; (2) a round jolly bearded man with tiny round glasses and a slate blue knit beanie; (3) a woman with a tall curly bun of hair, big cat-eye glasses and a mustard ochre turtleneck; (4) an old bald man with an enormous white walrus mustache, bushy eyebrows and a sage-teal green bow tie; (5) a gangly young man with a tall quiff, big ears and a plum purple jacket collar. Friendly, expressive, each with a distinct silhouette that reads at small size.
```
</details>

<details>
<summary><b>The Faker and the magnifier</b> → <code>public/games/blend-in/faker.webp</code>, <code>magnifier.webp</code></summary>

References: `art/reference/cast-sheet.png`

```text
Use case: game character sprite sheet. Wide landscape image. Exactly two separate objects in one row, separated by a wide gap of empty transparent background, transparent background (real alpha), no ground shadow, no paper. Clean closed silhouettes with solid gouache fill inside the ink outline, same drawing style and scale as the reference busts. (1) The Faker: a head-and-shoulders bust of a shifty new character wearing a beige trench coat with the collar turned up, a dark brown fedora, and an obviously fake novelty disguise of big plastic glasses with a giant fake nose and bushy fake mustache, eyes glancing sideways, smug little grin; (2) a vintage detective magnifying glass with a brass rim and a wooden handle, tilted 30 degrees.
```
</details>

<details>
<summary><b>Orb Smash sprites</b> → <code>public/games/orb-smash/orb.webp</code>, <code>gold.webp</code>, <code>bomb.webp</code></summary>

References: none

```text
Use case: game sprite sheet. Wide landscape image. Exactly three separate objects in one horizontal row, same size, each fully separated by wide gaps of empty transparent background, transparent background (real alpha), no shadows on the ground, no paper. Each object is a perfect circle with a clean closed ink outline. (1) a plain hand-painted ball in light warm grey gouache with soft hand-drawn hatching on its shadow side and a small cream highlight, no pattern, meant to be recolored; (2) a golden ochre ball with a five-pointed star painted on it and a few ink sparkle marks around its edge, it is the bonus; (3) a classic round black cartoon bomb with a short fuse on top and a lit spark at the fuse tip, a small rectangular cap where the fuse enters. Each object viewed straight on, centered.
```
</details>

<details>
<summary><b>Star Roll sprites</b> → <code>public/games/star-roll/star.webp</code>, <code>marble.webp</code>, <code>public/console/sparkle.webp</code></summary>

References: none

```text
Use case: game sprite sheet. Wide landscape image. Exactly three separate objects in one horizontal row, each fully separated by wide gaps of empty transparent background, transparent background (real alpha), no ground shadows, no paper. Clean closed silhouettes with solid fill inside a confident ink outline. (1) a chunky plump five-pointed star in golden ochre gouache, darker ochre on its shaded side, small cream highlight, slightly wobbly hand-drawn shape; (2) a round glass marble in light neutral warm grey with a curling ribbon swirl inside, ink outline, small cream highlight, no other color, meant to be recolored; (3) a sparkle: a four-pointed twinkle star in golden ochre with an ink outline and a few short ink dash lines radiating around it.
```
</details>

<details>
<summary><b>Reward kit</b> → <code>public/console/trophy.webp</code>, <code>crown.webp</code></summary>

References: none

```text
Use case: game reward sprite sheet. Wide landscape image. Exactly two separate objects in one row, separated by a wide gap of empty transparent background, transparent background (real alpha), no ground shadow, no paper. Clean closed silhouettes, solid gouache fill inside a confident ink outline. (1) a two-handled trophy cup in golden ochre gouache with cream highlights and darker ochre shading, on a short dark walnut base, slightly whimsical hand-drawn proportions; (2) a small king's crown in golden ochre with three points each topped by a round ball, a band of small terracotta dots, ink outline.
```
</details>

<details>
<summary><b>Orb Smash background</b> → <code>public/games/orb-smash/bg.webp</code></summary>

References: none

```text
Use case: full-screen background for a motion game where painted balls fly toward the player out of the distance. Landscape 16:9. A gouache illustration of a long narrow old-town street at dusk seen from the middle of the road, strict one-point perspective with the single vanishing point exactly at the horizontal center and 42 percent down from the top. Leaning terracotta, cream and mustard houses with shutters and balconies on both sides recede to the vanishing point, a few warm lit windows, strings of small paper lanterns crossing the street, slate blue-grey evening sky. The middle of the picture around the vanishing point stays calm, open and mid-toned so objects flying from there stay readable. No people, no cars.
```
</details>

<details>
<summary><b>Star Roll background</b> → <code>public/games/star-roll/bg.webp</code></summary>

References: none

```text
Use case: full-screen game background seen strictly from directly above (flat top-down), landscape 16:9. A warm honey-colored wooden illustrator's desk. A large blank sheet of cream paper covers the middle 70 percent of the frame and is completely empty. Around the edges only: pencils, a pink eraser, a cup of coffee, gouache paint pans, two brushes, a roll of washi tape, a small potted succulent, pencil shavings. Soft natural daylight shadows. No people, no hands.
```
</details>

<details>
<summary><b>Blend In background</b> → <code>public/games/blend-in/bg.webp</code></summary>

References: none

```text
Use case: full-screen background for a detective-themed social deduction party game, landscape 16:9. A noir interrogation room painted in gouache: a plain muted sage-green wall with faint evenly spaced horizontal height-chart lines (lines only, no numbers or marks), a single enamel lamp hanging at the top center casting a warm cone of light down the middle of the wall, soft venetian-blind shadow stripes across the upper right, darker ink-wash corners. The large middle area stays calm and plain for interface panels. No people, no furniture in the middle.
```
</details>

<details>
<summary><b>Tall Tales background</b> → <code>public/games/tall-tales/bg.webp</code></summary>

References: none. Shipped with `process.py bg --cwebp 76`.

```text
Use case: full-screen background for a bluffing trivia party game about telling tall tales, landscape 16:9. A cozy old storyteller's den in the evening painted in gouache: a plain warm cream-and-mustard striped wallpaper wall, a stone fireplace with a low crackling fire at the lower left edge, tall crooked bookshelves stuffed with plain books at the far left (book spines plain, no lettering), a worn terracotta wingback armchair and a side table with a teacup at the far right, and above it a comically enormous mounted fish on a wooden plaque, the kind of trophy from a fisherman's exaggerated story. A warm standing lamp glow, a few framed pictures with simple painted landscapes. The large middle area stays calm and plain for interface panels. No people, no clutter in the middle, no lettering on any plaque, frame or book.
```
</details>

<details>
<summary><b>Wisecracks background</b> → <code>public/games/wisecracks/bg.webp</code></summary>

References: none

```text
Use case: full-screen background for a comedy writing party game where two funny answers go head to head, landscape 16:9. A small vintage cabaret comedy club stage in the evening painted in gouache: heavy terracotta red velvet curtains gathered at the far left and right edges, a plain dusty teal back wall with one soft warm round spotlight glow in the middle, a row of small round warm footlights along the bottom edge of the honey wooden stage floor, an old-fashioned standing microphone on a stand near the far left edge and another near the far right edge, facing each other, and a little wooden stool beside one of them. The large middle area stays calm and plain for interface panels. No people, no clutter in the middle, no posters or signs, no lettering anywhere.
```
</details>

<details>
<summary><b>Crossed Wires background</b> → <code>public/games/crossed-wires/bg.webp</code></summary>

References: none

```text
Use case: full-screen background for a social deduction party game where one player secretly got a slightly different question, landscape 16:9. A vintage telephone exchange painted in gouache: a plain warm cream wall above low honey wooden panelling along the bottom edge, tall walnut switchboard cabinets at the far left and right edges with rows of plain round brass jack sockets and looping patch cords, two of the cords crossed and tangled near the right edge, a small teal-shaded desk lamp on the switchboard shelf at the lower right, two old candlestick telephones without dials on the shelf at the lower left, a few loose curly phone cords looping in from the top corners. The large middle area stays calm and plain for interface panels. No people, no clutter in the middle, no clocks, dials, signs or labels on the jacks, no lettering or numerals anywhere.
```
</details>

<details>
<summary><b>Orb Smash cover</b> → <code>public/games/orb-smash/cover.webp</code></summary>

References: `art/reference/cast-sheet.png`, `public/games/orb-smash/bg.webp`

```text
Use case: key art for a game card in a menu, landscape 16:9; it will be cropped to a wide strip, so keep the whole action inside the middle horizontal band with generous empty margins at top and bottom. On the evening old-town street with paper lanterns from the second reference image, the lanky man with the flat cap, long nose and terracotta red scarf from the first reference lunges and swings his phone like a bat at a painted coral ball flying toward him, the ball bursting into gouache splashes and ink motion lines; a black cartoon bomb with a lit fuse and a golden ball with a painted star fly in from the far end of the street behind him. Dynamic, funny, full of motion.
```
</details>

<details>
<summary><b>Star Roll cover</b> → <code>public/games/star-roll/cover.webp</code></summary>

References: `art/reference/cast-sheet.png`, `public/games/star-roll/bg.webp`

```text
Use case: key art for a game card in a menu, landscape 16:9; it will be cropped to a wide strip, so keep the whole action inside the middle horizontal band with generous margins at top and bottom. Seen from above: a big sheet of cream paper on a honey wooden desk like the second reference. Four glass marbles (terracotta red, slate blue, mustard ochre, sage teal) race across the paper leaving looping pencil trails, chasing chunky golden hand-drawn stars. At the bottom edge the woman with the curly bun and cat-eye glasses and the bearded man in the blue beanie from the first reference peek over the desk edge, tilting their phones, delighted and competitive.
```
</details>

<details>
<summary><b>Blend In cover</b> → <code>public/games/blend-in/cover.webp</code></summary>

References: `art/reference/cast-sheet.png`, `art/reference/faker-sheet.png`

```text
Use case: key art for a game card in a menu, landscape 16:9; it will be cropped to a wide strip, so keep all heads and faces inside the middle horizontal band with generous margins at top and bottom. A police lineup against a muted sage-green wall with plain horizontal height lines (no numbers, no signs): four characters from the first reference (the lanky man with the cap and red scarf, the bearded man in the blue beanie, the woman with the curly bun and mustard turtleneck, the old man with the white walrus mustache) stand shoulder to shoulder, and squeezed in the middle of them stands the Faker from the second reference in his trench coat, fedora and fake nose-glasses-mustache disguise, trying very hard to look innocent while all the others side-eye him suspiciously. A warm hanging lamp lights the scene. Funny, theatrical, waist-up framing.
```
</details>

<details>
<summary><b>Tall Tales cover</b> → <code>public/games/tall-tales/cover.webp</code></summary>

References: `art/reference/cast-sheet.png`, `public/games/tall-tales/bg.webp`. The first try drew a clock with fake numerals and put three of the cast in the wrong clothes and hair; spelling out each garment and banning clocks, dials, books and signs fixed both.

```text
Use case: key art for a game card in a menu, landscape 16:9; it will be cropped to a wide strip, so keep all heads and faces inside the middle horizontal band with generous margins at top and bottom. In the cozy den with the mustard-striped wallpaper, fireplace and enormous mounted fish from the second reference image, the lanky man with the grey-brown flat cap, long nose, curled mustache, terracotta red scarf and tan coat from the first reference stands in front of the armchair telling an outrageous story, arms stretched impossibly wide to show the size of a fish, sly theatrical grin; the woman with the tall curly brown bun, cat-eye glasses and mustard turtleneck gives him a knowing sideways glance, the round bearded man with tiny round glasses and the slate blue beanie roars with laughter, and the bald old man with the white walrus mustache, sage green tweed jacket and teal bow tie squints at him with deep suspicion. Keep every character exactly as in the first reference. Each listener holds a phone. Funny, theatrical, waist-up framing. No clocks, dials, books or signs, no lettering or numerals anywhere.
```
</details>

<details>
<summary><b>Wisecracks cover</b> → <code>public/games/wisecracks/cover.webp</code></summary>

References: `art/reference/cast-sheet.png`, `public/games/wisecracks/bg.webp`

```text
Use case: key art for a game card in a menu, landscape 16:9; it will be cropped to a wide strip, so keep all heads and faces inside the middle horizontal band with generous margins at top and bottom. On the little cabaret stage with the red velvet curtains, teal wall and old-fashioned standing microphones from the second reference image, two characters from the first reference face off at the two microphones like rival comedians in a joke duel: on the left the woman with the tall curly brown bun, big cat-eye glasses, red lips and mustard ribbed turtleneck delivers a punchline with a cool, smug sideways grin; on the right the gangly young man with the tall brown quiff, big ears, freckles and plum jacket over a white shirt fires back, eager and wide-eyed, one finger raised. In the front row at the lower edge, seen waist-up from the side, the round bearded man with tiny round glasses, slate blue knit beanie with a pompom and teal coat roars with laughter, and the bald old man with the white walrus mustache, sage green tweed jacket and teal bow tie holds up his phone to vote with a grudging smirk. Keep every character exactly as in the first reference. Funny, theatrical, waist-up framing. No signs, posters, clocks or screens with content, no lettering or numerals anywhere.
```
</details>

<details>
<summary><b>Crossed Wires cover</b> → <code>public/games/crossed-wires/cover.webp</code></summary>

References: `art/reference/cast-sheet.png`, `public/games/crossed-wires/bg.webp`

```text
Use case: key art for a game card in a menu, landscape 16:9; it will be cropped to a wide strip, so keep all heads and faces inside the middle horizontal band with generous margins at top and bottom. In the vintage telephone exchange with the walnut switchboards and looping patch cords from the second reference image, four characters from the first reference stand shoulder to shoulder, each holding an old-fashioned telephone receiver to one ear, its curly cord running back to the switchboard: the lanky man with the grey-brown flat cap, long nose, curled mustache, terracotta red scarf and tan coat answers with a sly, theatrical grin; the woman with the tall curly brown bun, big cat-eye glasses, red lips and mustard ribbed turtleneck gives a knowing sideways glance; the bald old man with the white walrus mustache, sage green tweed jacket and teal bow tie squints with deep suspicion; and in the middle the round bearded man with tiny round glasses, slate blue knit beanie with a pompom and teal coat over a cream cable-knit sweater is utterly baffled, scratching his head, his own cord comically crossed over everyone else's and tied in a knot, while the other three side-eye him. Keep every character exactly as in the first reference. Funny, theatrical, waist-up framing. No clocks, dials, signs or labels, no question marks, lettering or numerals anywhere.
```
</details>

<details>
<summary><b>Title screen</b> → <code>public/console/brand.webp</code></summary>

References: `art/reference/cast-sheet.png`

```text
Use case: full-screen title backdrop for a living-room party game console, landscape 16:9. A page from a character designer's sketchbook on warm cream paper. In the lower third, the five characters from the reference image are gathered around a long low mid-century sofa playing a party game with their phones: the lanky man with the cap swings his phone like a racket, the woman with the bun tilts hers like a steering wheel, the bearded man laughs with his arms up, the old man with the walrus mustache squints suspiciously at the others, the young man with the quiff leaps off the sofa cheering. Drawn in graphite pencil with loose construction lines and selective flat gouache color on their clothes (same colors as the reference), the sofa and floor left mostly as pencil on paper. The upper 55 percent of the page is calm empty cream paper reserved for a title, with only a few faint pencil doodles of stars, little balls and motion swooshes near the far left and right edges.
```
</details>
