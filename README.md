# Orb Smash

Your laptop is the console. Your iPhone is the motion controller. No app install needed.

## Run

```bash
npm install
npm start
```

1. On the laptop, open **http://localhost:3000** and click once to turn on sound.
2. On the iPhone, scan the QR code with the Camera app. The phone and laptop must be on the same Wi-Fi.
3. Safari says the connection is not private, because the certificate is self-signed. Tap **Show Details**, then **visit this website**, then confirm.
4. Type a name, tap **Start controller**, and tap **Allow** on the motion prompt.
5. If macOS asks whether `node` may accept incoming connections, click **Allow**.

## Play

- Hold the phone like a TV remote: screen up, top edge pointing at the laptop.
- Point to aim. Flick your wrist to swing.
- Hit orbs when their ring turns bright. Hitting them right at the ring gives **PERFECT** (2x points).
- Gold star orbs are worth 3x. Red spiky orbs cost 250 points and break your combo.
- Up to 4 phones play at once. A round lasts 60 seconds.
- Cursor drifting? Point at the middle of the screen and tap **Re-center**.
- No phone? Mouse aims, click swings, Space starts, F goes fullscreen.

## Troubleshooting

The phone controller shows a status panel at the bottom:

- `sensors: denied`: close the Safari tab, reopen the link, and tap Allow.
- `link: ... (http)`: the secure WebSocket failed, so the phone uses a slower HTTP link. It still works.
- `motion events: 0`: the page is not on `https://`, or permission was not granted.
- Phone cannot load the page: check both devices are on the same network. The laptop IP can change, so restart the server and rescan the QR code.
