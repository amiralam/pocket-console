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
    // api.audio.tone(...), api.audio.noise(...), api.showJoin(bool), api.toast(text), api.exit()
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
        ctx.fillStyle = '#101030'; ctx.fillRect(0, 0, api.W, api.H);
        for (const p of api.players.values()) api.drawCursor(p);
      },
      destroy() { api.showJoin(false); }, // stop timers, remove listeners you added
    };
  },
};
