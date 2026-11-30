---
name: pocket-console-assets
description: Make or replace images and sounds for Pocket Console in its Sketchbook look. Covers backgrounds, menu covers, sprites, cast characters, avatars, icons, music loops, stings and sound effects. It generates them with Codex $imagegen and ElevenLabs, processes them with tools/art and tools/audio, and wires them into a game. Use it whenever work in this repo needs a new or changed picture or sound file. That includes a new game that needs art, a missing cover, a new event sound, a new character, or a request to "make it look/sound like the rest", even when the user doesn't say "asset" or name a tool.
---

# Making art and sound for Pocket Console

Every image and sound here follows one look, **Sketchbook**:
- pencil, brown ink and flat gouache on cream paper, with a recurring cast of caricature characters;
- music from small acoustic mid-century bands;
- effects made from real objects.

`STYLE_GUIDE.md` is the source of truth. It holds the rules, palettes, cast, file specs, the prompt parts word for word, and the exact prompt behind every shipped asset. This skill is the procedure for using it: what to read, which tools to run and what to check, so a new asset sits next to the shipped ones without standing out.

The set looks consistent because every prompt shares the same wording. Don't paraphrase or "improve" the guide's style block or brief phrasing. Copy it and change only what is different about the new asset.

## Before you start

| For | You need | Check |
|---|---|---|
| Images | Codex CLI with its `$imagegen` skill; Python 3 with Pillow (and numpy for `seams`) | `codex --version`, `python3 -c "import PIL, numpy"` |
| Sound | The ElevenLabs MCP tools `compose_music` and `text_to_sound_effects` (load them with ToolSearch if they are deferred); ffmpeg and numpy | the tools appear in your tool list; `ffmpeg -version` |

The ElevenLabs server is configured in the gitignored `.mcp.json`, which holds an API key. Never print, copy or commit that file.

If something is missing, stop and tell the user what to set up. Don't switch to another image or sound generator: a different model won't match the set, and the guide's lessons are about these two tools.

Each image and each sound is a paid call, and music costs the most. When the user names an asset, that is the go-ahead for it and a few retries, and you can still show the plan as you start. Ask first when:
- you decide on your own that something is needed (an end sting, an icon, an extra effect);
- the batch is large, about seven or more generations;
- you would replace a file that already ships.

## 1. Read what applies

Always read STYLE_GUIDE.md sections 1–2, the look and the rules. Then read by asset:

| Making | Read |
|---|---|
| Background, title art or menu cover | §7 specs; §8 prompt parts; the closest brief in the appendix |
| Object sprite | §4 colour meaning (gold = reward, seat colours = players only); §7; the §8 sprite pattern; §10 |
| A person: cast member, new character, avatar | §6 cast; the §8 bust pattern; §10 |
| Icon | §11. Icons are hand-written SVG, not generated |
| Music, sting or effect | §12, including the shipped prompt tables |
| Using any of it in code | PROTOCOL.md, the "Images:" and "Sound:" paragraphs |

## 2. Plan the set

List each file before generating anything. For each one, note:
- its path in `public/`;
- its type and spec from §7;
- the references it needs;
- its brief or prompt.

A new game usually needs:
- `bg.webp` and `cover.webp`;
- one to three sprites, and `icon.svg`;
- `sound/music.mp3`, an end sting, and one effect per main event.

Check what already exists (`ls public/games/<id> public/console`). If the game folder doesn't exist yet, the asset tools create the folders they write to. Setting up the game itself (`meta.json`, `game.js`, from `_template` per PROTOCOL.md) is separate work; do it only if asked.

Reuse the shared console assets instead of making near copies:
- the crown, trophy and sparkle;
- `/console/sound/go.mp3` (the start whistle) and `/console/sound/count.mp3` (the countdown knock);
- `/console/sound/deal.mp3` (cards dealt), `check.mp3` (a pencil tick), `clock.mp3` (a clock tick) and `stamp.mp3` (a rubber stamp).

Respect what depends on what, and run the rest in parallel:
- A new character comes before anything that shows it.
- A cover waits for its game's background, which it passes as a reference.
- Backgrounds, sprite sheets and sounds don't depend on each other.

## 3. Images

Work in a scratch folder (this session's scratchpad, e.g. `<scratch>/art/<game>/`). Nothing raw goes in `public/`.

**Write the brief.** A brief is parts 3–5 of §8: it starts with `Use case:`, then the subject, then the composition.
- Start from the closest shipped brief in the guide's appendix and change only what differs. Keep the phrasing that is known to work:
  - "transparent background (real alpha)";
  - "each fully separated by wide gaps of empty transparent background";
  - "the large middle area stays calm and plain";
  - "in light neutral warm grey gouache ... meant to be recolored", for a sprite the game tints.
- Describe people by their look, e.g. "the lanky man with the flat cap and red scarf". Never use the handles: the image model doesn't know "Cap".
- **Sprite wording:** "no paper" in the sprite pattern means no paper *background*. For an object made of paper, write "no paper background" so the two don't clash.
- **Rotated sprites:** if the code will rotate a sprite to point where it travels (a plane, an arrow), draw it seen from the side pointing right, so `ui.sprite`'s `rot` is its heading. Round things stay "viewed straight on".
- **Background edges:** `ui.cover` crops the background to the screen. A 16:10 laptop loses about 5% on each side, and a 4:3 screen about 12%. Keep anything the game relies on away from the far left and right.
- Never name an artist, studio, film, game or brand.
- Save the brief as `<name>.brief.txt`.

**Generate:**

```sh
python3 tools/art/gen.py <scratch>/<name>.png <scratch>/<name>.brief.txt [--cast] [--ref public/games/<id>/bg.webp]
```

- `gen.py` adds the reference preamble, the style block (read from STYLE_GUIDE.md), the `$imagegen` line and the save line.
- It writes `<name>.prompt.txt` with the exact prompt, and `<name>.log`.
- Use `--cast` whenever a person appears.
- A cover also passes the game's background with `--ref`.
- A new character passes `--cast`, and its brief asks for "the same drawing style and scale as the reference busts".
- `--dry-run` writes and prints the prompt without calling Codex, so you can show the user prompts before a batch. It accepts references that don't exist yet, such as the background a cover will use.
- Each image takes a few minutes. Run independent images in parallel as background commands.

**Look at the raw PNG** (open it with Read) before processing it. Regenerate if you see any of these:
- **Text:** letters, numbers, a signature or fake lettering. Look closely at signs, books, labels and corners; this is the most common failure.
- **The wrong look:** gloss, 3D shading, neon, glow or photorealism.
- **Off-model people:** they don't match the cast sheet's faces, glasses, hair and seat-colour clothes.
- **Sheet problems:** the wrong number of objects, objects touching, or no real transparency.
- **A cover problem:** a painted paper border, or the action outside the middle band.

When you retry, fix the brief at the point that failed (add "no lettering on the shop sign"); don't rewrite it. Run `gen.py` again with the same output path: it keeps the earlier attempt as `<name>.1.png` (with its prompt and log), so you can compare the tries and nothing is lost. Make at most three tries per asset. After that, stop and show the user the best attempt and what keeps going wrong.

**Process** into the file that ships. These tools rebuild every shipped image byte for byte from its raw; run `python3 tools/art/process.py -h` for details.

| Asset | Command |
|---|---|
| Background or title art | `process.py bg raw.png public/games/<id>/bg.webp` (1920 wide, q84). If it warns that the file is heavy, rerun with `--cwebp 76`. |
| Menu cover | `process.py cover raw.png public/games/<id>/cover.webp` (960 wide, q82) |
| Object sprites | `process.py sheet raw.png <scratch>/out plane:512 ball:384`, then copy each `.webp` into the game folder. Sizes are 256–512, per §7. |
| A character or prop bust | `process.py sheet raw.png <scratch>/out faker:384 magnifier:384 --bust` |
| Busts that touch | `process.py seams raw.png <scratch>/out p1 p2 p3 --valleys 305,646` (the x of each gap in the raw) |
| Avatar | `process.py avatar bust.png av.webp --center CX,CY --side S --preview <scratch>/prev.png --color '#hex'` |

If `sheet` reports the wrong number of objects, they either touch (use `seams`) or there is stray ink (regenerate).

**Look at the processed files.**
- **Sprites:** check for a halo against both a light and a dark background.
- **Avatars:** check the `--preview`, which shows the avatar the way `ui.avatar` draws it.
- **Code measurements:** if the code depends on where something sits in the image, measure the new image and update the numbers. Orb Smash keeps `BODY`, `FUSE` and `BG_VP`.
  - Measure on the processed file. Open it with Read to find the spot, then confirm the pixel position with a few lines of Pillow; `process.py` shows how to find an alpha bounding box.
  - Store the result as a fraction of the image's width and height, as `BG_VP` does, so it survives resizing.

## 4. Sound

Always pass `output_directory` pointing into your scratch folder; otherwise the files land on the user's Desktop. The tools choose their own file names, so rename each raw to `<event>.raw.mp3`. Write a `<event>.prompt.txt` beside it holding the tool name, its arguments and the prompt; that file is what gets archived.

**Effects:** use `text_to_sound_effects`.
- Set `duration_seconds` to about 1 (0.5–1.5). The tool's default is 2 s, so always set it.
- Follow the §12 pattern: a real object, an action, a surface, "single" or "one", then "short, starts instantly".
- For short percussive hits (taps, ticks, knocks, bells, stamps, clacks), write "loud close-up" and ask for 1 s; the short versions came back nearly silent. Paper rustles, flips and whooshes came back fine without it.
- Then run:

```sh
python3 tools/audio/sfx.py raw.mp3 public/games/<id>/sound/<event>.mp3
```

Read the `gain=` that it prints:
- **Above about +20 dB**, the raw was quiet. Every rejected effect sat at +24 to +44 dB, though some that shipped sat at +20 to +28 dB.
- **Over +30 dB**, regenerate with "loud close-up" at 1 s.
- **Between +20 and +30 dB**, ask the user to listen before you keep it.

**Music:** use `compose_music`.
- Set `force_instrumental: true` and `music_length_ms` to 90000–120000, and leave the model at its default.
- Follow the §12 pattern. It ends with "Even energy throughout, no long intro, no fade-out and no final ending, so it can loop. No vocals."
- Then run:

```sh
python3 tools/audio/loop.py raw.mp3 public/games/<id>/sound/music.mp3
```

Start with the defaults. If the track fades in or out, adjust as §12 describes.

**Stings:** use `compose_music` with `music_length_ms` 4000–5000 and the §12 sting pattern. Then run `python3 tools/audio/sfx.py raw.mp3 public/games/<id>/sound/end.mp3 <max_seconds> stereo`.

You can't hear the results. Check what you can: the length and the tool reports. Then ask the user to listen. `afplay <file>` works for a single effect. Music is best judged in the running game, which loops it exactly as it will ship.

## 5. Wire it in

Follow PROTOCOL.md, and copy the patterns from a shipped game such as `public/games/star-roll/game.js`:
- **Cover and icon:** the menu finds `cover.webp` and `icon.svg` in the game folder by name. Nothing in `meta.json` points at them.
- **Images:** `api.image('bg.webp')`, drawn with `ui.cover`, `ui.sprite` or `ui.tint(img, p.color)`. Each returns false until the image loads, so keep a drawn fallback.
- **Effects:** use `api.sound('sound/<event>.mp3')`, and pair every play with the synth: `snd.play({ vol }) || api.audio.tone(...)` (or `.noise(...)`). A missing file must never leave the game silent.
- **Music:** `api.music('sound/music.mp3')`.
- **Ducking:** lower the music with `api.musicLevel(0.3)` under an end sting and restore it with `api.musicLevel(1)`.

## 6. Verify and record

1. Run `npm test`.
2. Run the app and look at every screen where the asset appears, at real size. Then go through the §13 review checklist.
3. Add each new image brief to the guide's appendix, in the same `<details>` format and with its references. Add each new sound prompt to the §12 tables, with the file, length, prompt and any `loop.py` arguments. That keeps the guide a complete record the next asset can copy from.
4. Archive the raw PNGs and MP3s with their `.prompt.txt` files outside the repo, because they are large. The default is `../<repo folder>-snapshots/<YYYY-MM-DD>-<topic>-sources/`, beside the repo. Tell the user where they went.
5. Don't commit unless the user asks.

## When the guide doesn't cover it

For a new kind of asset, a new palette colour or a new cast member:
- Follow the rules in §2.
- Ask the user before deciding anything that changes the look, such as a new character's design.
- A sixth seat would also need changes to `CAST` and `PLAYER_COLORS` in `ui.js` and to `COLORS` in `server.js`. Point that out rather than doing it as a side effect.
