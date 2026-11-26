# Console protocol

Three parts talk over WebSocket (`/ws`), with JSON messages that each have a `t` (type) field.

```
iPhone (public/phone.html)  <->  server.js (relay)  <->  laptop screen (public/index.html + console/platform.js + games/<id>/game.js)
```

- The **server** knows nothing about games. It owns player slots (max 4), relays messages, and remembers the current controller config.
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

Messages the phone understands: `config`, `feedback {text, tone: good|bad|info}` (flashes for 0.7 s), `score {score}`, and `card {title, text, sub}`.

`card` is private text for one phone, for example a secret prompt. It stays until replaced, and `card` with no `text` hides it. A new `config` clears it, so send the card after the config. It is silent and safe to re-send; re-send it every second or two during a phase so a phone that reconnects gets it back.

### Config shape

```js
{
  game: 'orb-smash',             // set by the platform
  title: 'Orb Smash',
  hint: 'How to hold the phone',
  inputs: ['pointer', 'swing'],  // any of pointer | swing | tilt | motion
  buttons: [{ id: 'a', label: 'A', color: '#ffd23f' }],
  pointer: { rangeX: 28, rangeY: 20 },         // optional tuning, degrees to screen edge
  swing: { acc: 14, rot: 480, cooldown: 380 }, // optional; lower = more sensitive
  tilt: { range: 30 },                         // optional, degrees for full tilt
}
```

## Adding a game

1. Copy `public/games/_template/` to `public/games/<id>/`.
2. Edit `meta.json` (menu name, description) and `game.js` (config + `create(api)`).
3. Reload the laptop page. The game appears in the menu. Phones stay connected.

The `api` object is documented at the top of `_template/game.js` and defined in `public/console/platform.js`.

## Laptop fallback input

A local "Keyboard" player sends the same messages: the mouse sends `aim`, a click sends `swing`, the arrow keys send `tilt`, and Space/Z, X and C send `button` for the 1st, 2nd and 3rd configured button. Esc returns to the menu.
