// Sound for the console, shared by the platform and every game. Silent until unlock() runs inside a
// click or key press (a browser rule). Three layers:
//   tone() / noise() / chord()  a tiny synth, always there; games use it as the fallback when a file is missing
//   sound(url)        a sample: fetched and decoded right away (before unlock, with an offline context).
//                     .play() returns false while it is not ready, so `snd.play() || audio.tone(...)`
//                     always makes a sound.
//   music(url)        one looping soundtrack at a time on its own, quieter bus, crossfaded on change.
//                     The files are made to loop end-to-start without a seam (see PROTOCOL.md).
const MASTER = 0.5, SFX = 0.8, MUSIC = 0.34;
const PREF = 'console.music';

export function createAudio() {
  let ac = null, master = null, sfxBus = null, musicBus = null;
  let offline;               // decodes before unlock; an AudioBuffer plays in any context
  const files = new Map();   // url -> { bytes: Promise<ArrayBuffer|null>, buf, decoding, edges }
  const playing = new Set(); // effect sources, so the platform can cut a game's sounds when it unloads
  let song = null;           // { url, src, gain }
  let wanted = null;         // { url, vol } the music that should be playing (kept while locked or loading)
  let level = 1;             // musicLevel(): 1 = normal, lower to sit under talking or a jingle
  let musicOn = true;
  try { musicOn = localStorage.getItem(PREF) !== 'off'; } catch {}

  function unlock() {
    if (ac) { if (ac.state === 'suspended') ac.resume().catch(() => {}); return; }
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      master = ac.createGain(); master.gain.value = MASTER; master.connect(ac.destination);
      sfxBus = ac.createGain(); sfxBus.gain.value = SFX; sfxBus.connect(master);
      musicBus = ac.createGain(); musicBus.gain.value = musicGain(); musicBus.connect(master);
    } catch { ac = null; return; }
    for (const e of files.values()) if (!e.music) decode(e);
    startWanted(1.2);
  }

  function decoder() {
    if (ac) return ac;
    if (offline === undefined) {
      try { offline = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, 1, 44100); } catch { offline = null; }
    }
    return offline;
  }

  // ---------- the synth ----------
  function tone(freq, dur, type = 'sine', vol = 0.3, slideTo = null, delay = 0) {
    if (!ac) return;
    const t = ac.currentTime + delay;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
  }

  function noise(dur, vol, filterType = 'lowpass', f1 = 1000, f2 = null) {
    if (!ac) return;
    const t = ac.currentTime;
    const buf = ac.createBuffer(1, Math.ceil(ac.sampleRate * dur), ac.sampleRate);
    const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource(); src.buffer = buf;
    const f = ac.createBiquadFilter(); f.type = filterType; f.frequency.setValueAtTime(f1, t);
    if (f2) f.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = ac.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(master); src.start(t);
  }

  // A rising arpeggio: `steps` are semitones above `root`, played `gap` seconds apart. A fanfare fallback.
  function chord(root, steps, gap, vol = 0.16, delay = 0) {
    steps.forEach((s, i) => tone(root * 2 ** (s / 12), 0.3, 'triangle', vol, null, delay + i * gap));
  }

  // ---------- files ----------
  function load(url, music = false) {
    let e = files.get(url);
    if (!e) {
      e = { url, music, buf: null, decoding: null, edges: null, bytes: fetch(url).then(r => (r.ok ? r.arrayBuffer() : null)).catch(() => null) };
      files.set(url, e);
      if (!music) decode(e);
    }
    return e;
  }
  // Decodes a copy, so the compressed bytes stay around and a released music buffer can be decoded again.
  // A file that is missing or will not decode is marked failed and never retried; retrying would spin
  // forever on promises that are already settled and freeze the page.
  function decode(e) {
    const dc = decoder();
    if (!dc || e.buf || e.decoding || e.failed) return e.decoding;
    e.decoding = e.bytes
      .then(b => (b ? dc.decodeAudioData(b.slice(0)) : null))
      .catch(() => null)
      .then(buf => { e.buf = buf; e.failed = !buf; })
      .finally(() => { e.decoding = null; });
    return e.decoding;
  }

  function play(url, { vol = 1, rate = 1, pan = 0, delay = 0 } = {}) {
    const e = load(url);
    if (!ac) return false;
    if (!e.buf) { decode(e); return false; }
    const src = ac.createBufferSource(); src.buffer = e.buf; src.playbackRate.value = rate;
    const g = ac.createGain(); g.gain.value = vol;
    src.connect(g);
    if (pan && ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p); p.connect(sfxBus); }
    else g.connect(sfxBus);
    playing.add(src); src.onended = () => playing.delete(src);
    src.start(ac.currentTime + delay);
    return true;
  }

  // A handle a game keeps: snd.play({ vol, rate, pan, delay }) -> true if it played.
  function sound(url) {
    load(url);
    return { url, play: opts => play(url, opts), get ready() { return !!files.get(url)?.buf; } };
  }

  function stopEffects() {
    for (const src of playing) { try { src.stop(); } catch {} }
    playing.clear();
  }

  // ---------- music ----------
  function musicGain() { return musicOn ? MUSIC * level : 0; }
  function rampMusic(secs = 0.6) {
    if (!ac) return;
    const g = musicBus.gain, t = ac.currentTime;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(musicGain(), t + secs);
  }

  // Where the sound starts and ends inside the decoded buffer. Some decoders add a few ms of
  // silence at either end of an MP3; looping over it would leave a gap.
  function edges(e) {
    if (e.edges) return e.edges;
    const b = e.buf, n = b.length, sr = b.sampleRate, scan = Math.min(n >> 1, Math.round(sr * 0.25));
    const loud = i => { for (let c = 0; c < b.numberOfChannels; c++) if (Math.abs(b.getChannelData(c)[i]) > 1e-4) return true; return false; };
    let a = 0; while (a < scan && !loud(a)) a++;
    let z = n - 1; while (z > n - scan && !loud(z)) z--;
    return (e.edges = [a / sr, (z + 1) / sr]);
  }

  function stopSong(s, fade) {
    const t = ac.currentTime;
    s.gain.gain.cancelScheduledValues(t); s.gain.gain.setValueAtTime(s.gain.gain.value, t);
    s.gain.gain.linearRampToValueAtTime(0, t + fade);
    try { s.src.stop(t + fade + 0.05); } catch {}
    const e = files.get(s.url);
    setTimeout(() => { if (song?.url !== s.url && wanted?.url !== s.url && e) { e.buf = null; e.edges = null; } }, (fade + 0.2) * 1000); // a decoded track is ~20 MB
  }

  function startWanted(fade = 1) {
    if (!ac) return;
    const w = wanted;
    if (song && song.url !== w?.url) { stopSong(song, Math.min(fade, 0.8)); song = null; }
    if (!w) return;
    if (song) { // same track: just adjust its volume
      const g = song.gain.gain, t = ac.currentTime;
      g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(w.vol, t + 0.5);
      return;
    }
    const e = load(w.url, true);
    if (!e.buf) { decode(e)?.then(() => { if (wanted === w && !song && e.buf) startWanted(fade); }); return; }
    const [a, z] = edges(e);
    const src = ac.createBufferSource(); src.buffer = e.buf;
    src.loop = true; src.loopStart = a; src.loopEnd = z;
    const g = ac.createGain(), t = ac.currentTime;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(w.vol, t + fade);
    src.connect(g); g.connect(musicBus); src.start(t, a);
    song = { url: w.url, src, gain: g };
  }

  // music(url, { vol, fade }) loops a track (crossfading from the current one); music(null) fades out.
  function music(url, { vol = 1, fade = 1 } = {}) {
    if (url && wanted?.url === url && wanted.vol === vol) return;
    wanted = url ? { url, vol } : null;
    if (url) decode(load(url, true)); // decode now so it can start the moment audio unlocks
    startWanted(fade);
  }

  // Lowers or restores the soundtrack: musicLevel(0.4) under talking or a jingle, musicLevel(1) after.
  function musicLevel(v = 1, secs = 0.6) {
    v = Math.max(0, Math.min(1, v));
    if (v === level) return;
    level = v; rampMusic(secs);
  }

  function toggleMusic(on = !musicOn) {
    musicOn = on;
    try { localStorage.setItem(PREF, on ? 'on' : 'off'); } catch {}
    rampMusic(0.4);
    return on;
  }

  return {
    unlock, tone, noise, chord, sound, play, music, musicLevel, toggleMusic, stopEffects,
    get ready() { return !!ac; },
    get musicOn() { return musicOn; },
    get song() { return song?.url ?? null; }, // for tests: the track playing now
  };
}
