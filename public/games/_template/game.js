// Template for a new game. Copy this folder to public/games/<your-game-id>/ and edit.
// Folders starting with "_" are hidden from the menu.
// The full message list is in PROTOCOL.md.

export default {
  // Sent to every phone when the game loads. Phones switch layout without reloading.
  config: {
    title: 'My Game',
    hint: 'One line telling players how to hold the phone.',
    // Pick any of: 'pointer' (aim msgs), 'swing' (flick gesture), 'tilt' (steering), 'motion' (raw sensors, ~40 Hz)
    inputs: ['pointer', 'swing'],
    // Big buttons on the phone. Each sends { t: 'button', button: id, down: true|false }.
    buttons: [{ id: 'a', label: 'A' }],
    // Optional tuning: pointer: { rangeX, rangeY }, swing: { acc, rot, cooldown }, tilt: { range }
  },

  // Called once when the game loads. Return the game instance.
  create(api) {
    // api.ctx, api.W, api.H, api.now()        canvas + size + clock (seconds)
    // api.players                             Map of players; p.name, p.color, p.x/p.y (smoothed aim, -1..1), p.game (your per-player state)
    // api.cursor(p) / api.drawCursor(p)       aim in pixels / standard cursor
    // api.feedback(id, text, 'good'|'bad'|'info'), api.score(id, n)   messages on the player's phone
    // api.card(id, {title, text, sub})       private text on one phone (secret roles, prompts); null clears
    // api.setConfig({...})                    change the phone layout mid-game
    // api.showJoin(bool), api.toast(text), api.exit()
    // api.sound('sound/hit.mp3')              a sound from this folder: snd.play({vol, rate, pan}) returns false until it has
    //                                         loaded, so keep a synth fallback: snd.play() || api.audio.tone(440, 0.1)
    // api.music('sound/music.mp3')            this game's looping soundtrack (stops when the game unloads);
    //                                         api.musicLevel(0.4) lowers it while people talk or a jingle plays, 1 restores
    // api.audio.tone(freq, dur, type, vol), api.audio.noise(dur, vol)   the built-in synth
    // api.accent                              this game's color from meta.json
    // api.ui                                  shared HUD kit (console/ui.js): ui.text(s, x, y, role), ui.panel(...),
    //                                         ui.playerStrip(players, {score}), ui.timer(left, total), ui.results(rows, el),
    //                                         ui.hints([['Space', 'Start']]), ui.lobby({title, tagline, status}), ui.COLORS
    // api.image('bg.webp')                    an image from this folder; draw with ui.cover(img, 0, 0, W, H) or ui.sprite(img, x, y, size).
    //                                         Both return false until it has loaded, so keep a drawn fallback.
    api.showJoin(true);

    return {
      onInput(p, m) {
        // m.t is 'aim' | 'swing' | 'tilt' | 'motion' | 'button' | 'recenter'
        if (m.t === 'swing') api.feedback(p.id, 'swing!', 'good');
        if (m.t === 'button' && m.down) api.toast(`${p.name} pressed ${m.button}`, p.color);
      },
      onJoin(p) {},
      onLeave(p) {},
      update(dt, t) {},
      draw(ctx, t) {
        const { ui } = api;
        ui.paper(0, 0, api.W, api.H);
        ui.lobby({ title: 'My Game', accent: api.accent, tagline: 'One line telling players what to do.' });
        for (const p of api.players.values()) api.drawCursor(p);
        ui.playerStrip(api.players.values());
      },
      destroy() { api.showJoin(false); }, // stop timers, remove listeners you added
    };
  },
};
