# Pocket Console

Your laptop is the console. Your iPhones are motion controllers, up to 8 at once. No app install needed.
Games: **Orb Smash** (point and swing), **Star Roll** (tilt and button), **Blend In** (party bluffing game for 3-8 phones), **Tall Tales** (bluffing trivia for 2-8 phones: type a fake answer, then spot the true one; some facts are about the players, and the final asks for one lie that fits two facts), **Wisecracks** (comedy writing for 3-8 phones: two funny answers go head to head and the others vote; it ends with the Hat Trick, three answers each) and **Crossed Wires** (for 3-8 phones: everyone answers the same question except one player, who got a slightly different one without knowing it; compare answers and vote out whose wires are crossed).

## Run

```bash
npm install
npm start
```

1. On the laptop, open **http://localhost:3000** and click once to turn on sound.
2. On the iPhone, scan the QR code with the Camera app. The phone and laptop must be on the same network (Wi-Fi or the iPhone's hotspot).
3. Safari says the connection is not private, because the certificate is self-signed. Tap **Show Details**, then **visit this website**, then confirm.
4. Type a name, tap **Start controller**, and tap **Allow** on the motion prompt.
5. If macOS asks whether `node` may accept incoming connections, click **Allow**.

Pick a game on the laptop (click it, press its number, or use the arrow keys and Enter), or from any phone with ◀ PLAY ▶. Esc returns to the menu. Phones stay connected and switch layout by themselves.

No phone? The mouse aims, a click swings, the arrow keys tilt, Space/Z/X press buttons, and F goes fullscreen.

## Make a new game

Copy `public/games/_template/` to `public/games/<your-game>/`, then edit `meta.json` and `game.js`. Add a `cover.webp` (or an `icon.svg`) for the menu card and a `bg.webp` backdrop if you like. Reload the laptop page.
To make art and sound that match the rest of the console, follow `STYLE_GUIDE.md`: the look, the cast, the palette, the prompts that made every shipped asset, and the processing steps.
`PROTOCOL.md` lists every message and controller option. You never need to edit `server.js` or `phone.html` for a new game, unless you add a new kind of phone sensor input.

## Test

```bash
npm test
```

This runs the unit tests (deck dealing, Blend In's prompts, Tall Tales' facts, questions and rules, Wisecracks' prompts and rules, Crossed Wires' question pairs and rules), then starts its own server on ports 3100 and 8543 and a hidden Chrome, so a console open on port 3000 is untouched. Fake phones then play every game. It needs Google Chrome installed (set `CHROME_PATH` if Chrome is not in /Applications).

## Troubleshooting

On the phone controller, tap the connection dot in the top bar to open the status panel:

- `sensors: denied`: close the Safari tab, reopen the link, and tap Allow.
- `link: ... (http)`: the secure WebSocket failed, so the phone uses a slower HTTP link. It still works.
- `orientation: no data` or `motion events: 0`: the page is not on `https://`, or permission was not granted.
- Phone cannot load the page: the laptop IP may have changed. Restart the server and rescan the QR code.
- Aim moves the wrong way or swings trigger too easily: tune `pointer` or `swing` in the game's `config` (see `PROTOCOL.md`).
