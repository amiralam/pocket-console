# Console protocol

Three parts talk over WebSocket (`/ws`), with JSON messages that each have a `t` (type) field.

```
iPhone (public/phone.html)  <->  server.js (relay)  <->  laptop screen (public/index.html + console/platform.js + games/<id>/game.js)
```

- The **server** knows nothing about games. It owns player slots (max 8; a ninth phone gets `full {max}`, or a 409 `{error: 'full', max}` over HTTP), relays messages, and remembers the current controller config.
- The **phone page** is one generic controller. It never reloads between games, because a reload costs a new motion-permission tap on iOS.
- The **screen** is one page. It loads games as ES modules and tells phones what to show through a `config` message.

## Connecting

| Who | URL |
|---|---|
| Screen | `ws://localhost:3000/ws?role=screen`. Only one screen at a time; a new one replaces the old (`{t:'replaced'}`). |
| Phone | `wss://<lan-ip>:8443/ws?role=phone&pid=<stable id>&name=<name>`. The same `pid` reconnects into the same slot. |
| Phone, fallback | `POST /api/input` with `{pid, name, cv, msgs:[...]}` every ~33 ms, when the secure WebSocket fails. The reply is `{id, color, out:[...], config?}`. `config` is included when `cv` (the phone's config version) is out of date. |

A phone with no live socket and no HTTP poll for 8 s is removed.

## Phone → screen (relayed; the server adds `id`)

| `t` | Fields | When |
|---|---|---|
| `aim` | `x, y` from -1 to 1 (about ±1.3 past the edge) | `pointer` input, ~40 Hz, only when changed |
| `swing` | `power` 1-3, `ax, ay` (aim ~150 ms before the flick) | `swing` input, on a wrist flick |
| `tilt` | `x, y` from -1 to 1. Phone flat like a tray: right edge down is +x, top edge down (away from you) is -y = up the screen | `tilt` input, ~40 Hz |
| `motion` | `ax, ay, az` (m/s²), `ra, rb, rg` (°/s) | `motion` input, ~40 Hz |
| `button` | `button` (id from config), `down` true/false | the game's buttons |
| `recenter` | none | the player tapped Re-center |
| `text` | `text` (trimmed, at most `entry.max` characters) | the player sent the text field (`entry` in the config) |
| `name` | `name` | handled by the server, comes back as a `join` |

The server drops `players`, `join`, `leave` and `replaced` from phones, since those are server-only control messages. It passes any other `t` through unchanged. **A new input type needs a change in `phone.html` only**, never in `server.js`.

## Server → screen

`players {list}` on connect, then `join {id, name, color}` and `leave {id}`.

## Screen → phones

| Screen sends | Effect |
|---|---|
| `config {config}` | Stored on the server and sent to every phone, now and on every later join or reconnect. |
| `toPhone {id, msg}` | Delivers `msg` to one phone. |
| `toAllPhones {msg}` | Delivers `msg` to every phone. |

Messages the phone understands: `config`, `feedback {text, tone: good|bad|info}` (flashes for 0.7 s), `score {score}`, and `card {title, text, sub, wait}`.

`card` is private text for one phone, for example a secret prompt. A line break (`\n`) in `text` starts a new line. A card with a new `title` or `text` empties the phone's text field, so a player answering several prompts in a row starts each one fresh; a re-send, or a change to `sub` only, keeps what was typed. `wait: true` means this phone sits the moment out: while the card shows, its buttons, text field, title and hint are hidden, even though the config (which goes to every phone) has them. It stays until replaced, and `card` with no `text` hides it. A new `config` clears it, so send the card after the config. It is silent and safe to re-send; re-send it every second or two during a phase so a phone that reconnects gets it back.

### Config shape

```js
{
  game: 'orb-smash',             // set by the platform
  title: 'Orb Smash',
  hint: 'How to hold the phone',
  inputs: ['pointer', 'swing'],  // any of pointer | swing | tilt | motion
  buttons: [{ id: 'a', label: 'A' }],  // optional color: '#rrggbb' for meaning, never a player color
  choice: true,                  // optional: the buttons are a one-of-N pick (an answer, a vote);
                                 // the phone keeps the last pick highlighted until the next config
  stack: true,                   // optional: one button per row, sized for a few words (typed answers)
  entry: { placeholder: 'Your answer', max: 40, label: 'Send' }, // optional: a text field and a Send button;
                                 // it starts empty each time a config turns it on, and keeps its text while it stays on
  pointer: { rangeX: 28, rangeY: 20 },         // optional tuning, degrees to screen edge
  swing: { acc: 14, rot: 480, cooldown: 380 }, // optional; lower = more sensitive
  tilt: { range: 30 },                         // optional, degrees for full tilt
}
```

Button ids of the form `p:<playerId>` pick a player. The phone marks the one that is itself as "YOU" and disables it.

The phone picks its layout from the config. Pointer, swing or tilt make the pad a big aim or tilt field. A `card` makes the private card the hero, with the text field (if any) right under it. Buttons alone fill the bottom of the screen. Button rows size themselves by count: 1 is a wide bar, 2 are side by side, 3 sit in a row (or stack when `choice` is set, so no name gets a bigger target), and 4 make a 2×2 grid.

In the main menu the platform sends three buttons, `prev`, `play` and `next`, so players can pick a game from their phones.

## Adding a game

1. Copy `public/games/_template/` to `public/games/<id>/`.
2. Edit `meta.json` and `game.js` (config + `create(api)`). `meta.json` holds the menu card: `name`, `description`, `tagline` (one short line), `controls` (e.g. `["Tilt", "Tap"]`), `accent` (the game's color) and `players`. Optional art in the folder: `cover.webp` (16:9 key art for the menu card, cropped to fit, so keep the subject in the middle; `icon.svg` is the fallback) and `bg.webp` (16:9, for the game to draw behind itself).
3. Reload the laptop page. The game appears in the menu. Phones stay connected.

The `api` object is documented at the top of `_template/game.js` and defined in `public/console/platform.js`. `api.ui` (`public/console/ui.js`) is the shared look, "Sketchbook": warm paper, ink outlines and flat gouache color, Fraunces for display type, the system sans for UI text and Caveat (role `hand`) for small asides; the fonts are served from `public/fonts`. It has a type scale that grows with the screen, paper cards with an ink outline and a hard shadow (`ui.panel`), paper surfaces (`ui.paper`, `ui.grain`), the player strip, the timer, the results screen and keycap hints, a prompt card (`ui.promptCard`), a landing rubber stamp (`ui.stamp`), and `ui.hit(rects, point)` for the host's mouse clicks. Use it so every game reads the same from the couch. Text drawn straight onto a painted scene should pass `shadow: true`, which gives it a paper outline.

New art and sound should follow [STYLE_GUIDE.md](STYLE_GUIDE.md), which covers the Sketchbook look, the cast, both palettes, prompt templates and the exact prompts behind every shipped asset.

Images: `api.image('bg.webp')` loads a file from the game's folder (or a root path such as `/console/sparkle.webp`) once and caches it. Draw it with `ui.cover(img, x, y, w, h, {fx, fy, tx, ty})` (crop like `object-fit: cover`, pinning image point `fx, fy` to screen point `tx, ty`), `ui.sprite(img, x, y, size, {rot, alpha, blend})`, or recolor a light, neutral sprite once with `ui.tint(img, color)` (multiply by default, so its ink lines stay dark). They all return false (or null) until the image has loaded, so keep a drawn fallback: a missing file must never break a game. Ship sprites as WebP, 256 to 512 px, and backgrounds at 1920 px wide. Player colors only ever mean "this player". The server hands them out in seat order (`#d2453c`, `#4e79a7`, `#e0a532`, `#4e9a6a`, `#d46f97`, `#2b8ec7`, `#a0673f`, `#5c5f6e`; the laptop's Keyboard player is `#8e5a8c`). Seats 1-4 and the Keyboard each have a character from the cast drawn wearing their color (`public/console/cast/av<n>.webp` round avatars, `p<n>.webp` busts), which `ui.avatar` draws for that player; seats 5-8 have no drawing yet, so `ui.avatar` shows their initial on a disc of their color. For a lineup of cast art, use `ui.DRAWN_COLORS` (the seat colors that have a drawing), not `ui.PLAYER_COLORS`. A game can get up to 8 phones plus the Keyboard player, so lay out answers, votes and scores for 9; `ui.playerStrip` and `ui.results` already shrink to fit. For text in a player's color on paper, use `ui.deep(p.color)`; the plain colors are too light to read as text. For meaning (yes or no, urgency, caught), use shapes, `api.accent` or `ui.COLORS.warn`. Gold art (stars, the leader's crown, the trophy) means a reward; it always has its own shape, so it never reads as the mustard player.

Sound: `api.sound('sound/hit.mp3')` loads a sound from the game's folder (or a root path such as `/console/sound/go.mp3`, the shared start whistle; `count.mp3` is the countdown knock) and returns a handle. `snd.play({ vol, rate, pan, delay })` returns false until the file has loaded, so pair it with the synth: `snd.play() || api.audio.tone(440, 0.1)` (`api.audio.chord(root, semitones, gap)` plays a quick arpeggio for a fanfare). A missing file must never leave a game silent. `api.music('sound/music.mp3')` loops the game's soundtrack, crossfading from the menu music, and the platform stops it, along with any sounds still playing, when the game unloads. Lower it with `api.musicLevel(0.4)` while people talk or a jingle plays, and restore it with `api.musicLevel(1)`. Ship sounds as MP3 in `sound/`. Effects should be mono, start on the attack with no silence before it, and peak around -1 dBFS; set loudness per call with `vol`. A soundtrack should be instrumental and made to loop: the file's last sample flows straight into its first. `tools/audio/loop.py` finds a loop point on the beat and bakes in the crossfade, and `tools/audio/sfx.py` trims and levels an effect (both need ffmpeg and numpy). Keep the music small acoustic and mid-century to match the paper look (upright bass, brushes, vibraphone, marimba, clarinet, accordion), and keep effects to real foley (paper, pencil, wood, rubber stamp, glass). The laptop's `M` key turns music on or off and remembers the choice.

## Laptop fallback input

A local "Keyboard" player sends the same messages: the mouse sends `aim`, a click sends `swing`, the arrow keys send `tilt`, and Space/Z, X and C send `button` for the 1st, 2nd and 3rd configured button. Esc returns to the menu. In the menu, the arrow keys choose a game, and Enter or Space plays it.
