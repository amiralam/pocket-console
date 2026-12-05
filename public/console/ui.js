// Shared canvas HUD kit. Every game gets it as `api.ui`, so all games share one look:
// the "Sketchbook" style (warm paper, ink lines, flat gouache color, a cast of drawn characters),
// a type scale that grows with the screen, paper cards, a player strip, a timer, a results screen and keycap hints.
// Everything is sized from the viewport, because the console is read from 2-3 m away.

// Display type is Fraunces (a soft editorial serif), UI text is the system sans, and Caveat is the hand for small asides.
// The fonts are served from /fonts and declared with @font-face in index.html; canvas text falls back until they load.
export const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif';
export const SERIF = '"Fraunces", Georgia, "Times New Roman", serif';
export const HAND = '"Caveat", "Marker Felt", "Bradley Hand", cursive';
const FAMILY = { sans: FONT, serif: SERIF, hand: HAND };

// Colors that carry meaning. Player colors (PLAYER_COLORS) never do: they only mean "this player".
// Gold means a reward (stars, crown, trophy) and always comes with its own shape.
export const COLORS = {
  bg: '#efe6d3', bg2: '#e5d9c0', paper: '#f7f1e3',       // page, sunk wells, cards
  fg: '#2a2420', ink: '#2a2420',                        // text and lines
  dim: 'rgba(42,36,32,0.68)', faint: 'rgba(42,36,32,0.45)', hair: 'rgba(42,36,32,0.16)',
  shadow: 'rgba(42,36,32,0.88)',                        // the hard offset shadow under cards
  scrim: 'rgba(239,230,211,0.9)',                       // paper laid over a scene (results)
  warn: '#e0662a', ok: '#3e8e5e', gold: '#e2a63b',
  // older names, kept so games written for the first kit still draw something sensible
  glass: '#f7f1e3', glassHi: '#fffaf0', backing: 'rgba(42,36,32,0.06)', glow: '#e5d9c0',
};

// One color per phone seat (8 seats), assigned by the server in this order; the laptop's keyboard player has its own.
// The first four seats and the keyboard have a character from the cast drawn wearing their color
// (console/cast/av<n>.webp, a round avatar, and p<n>.webp, the whole bust). Seats 5-8 have no drawing yet,
// so they show their initial on a disc of their color.
export const PLAYER_COLORS = ['#d2453c', '#4e79a7', '#e0a532', '#4e9a6a', '#d46f97', '#2b8ec7', '#a0673f', '#5c5f6e'];
export const KEYBOARD_COLOR = '#8e5a8c';
// Cast numbers: seats 1-4 are 1-4 and the keyboard stays 5, so its character never moves to a new seat.
const CAST = [...PLAYER_COLORS.slice(0, 4), KEYBOARD_COLOR, ...PLAYER_COLORS.slice(4)];
const DRAWN = 5; // cast numbers that have art files; raise it when av6.webp/p6.webp and on are added
export const DRAWN_COLORS = CAST.slice(0, DRAWN).filter(c => c !== KEYBOARD_COLOR); // seat colors with a drawn character
export const castIndex = color => CAST.indexOf(String(color).toLowerCase()) + 1; // 1..9, or 0 for an unknown color
const drawn = color => castIndex(color) > 0 && castIndex(color) <= DRAWN;
export const avatarUrl = color => drawn(color) ? `/console/cast/av${castIndex(color)}.webp` : null;
export const bustUrl = color => drawn(color) ? `/console/cast/p${castIndex(color)}.webp` : null;

// role -> [min px, fraction of screen height, max px, weight, tracking in em, family]
const SCALE = {
  hero:    [140, 0.22,  260, 800, -0.02,  'serif'],
  display: [64,  0.09,  120, 800, -0.02,  'serif'],
  title:   [44,  0.06,  72,  700, -0.01,  'serif'],
  heading: [30,  0.04,  48,  700, -0.005, 'serif'],
  label:   [22,  0.028, 34,  600, 0,      'sans'],
  body:    [19,  0.023, 28,  500, 0,      'sans'],
  caption: [15,  0.018, 21,  700, 0.08,   'sans'],
  hand:    [26,  0.036, 46,  600, 0,      'hand'],
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const ease = {
  out: t => 1 - Math.pow(1 - clamp(t, 0, 1), 3),
  // small overshoot: only for causal hits (score bumps, countdown digits, stamps)
  back: t => { t = clamp(t, 0, 1); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
};

const hexRgb = hex => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
// A darker shade of a color, for text in that color on paper (mustard text on cream is unreadable, deep mustard is fine).
export function deep(color, k = 0.64) {
  const c = hexRgb(color);
  return c ? `rgb(${c.map(v => Math.round(v * k)).join(',')})` : color;
}
// Ink or paper, whichever reads better on top of `color`.
export function inkOn(color) {
  const c = hexRgb(color);
  if (!c) return COLORS.ink;
  const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.24 ? COLORS.ink : COLORS.paper;
}

// Images load once per URL and are shared by everyone who asks for them.
const images = new Map();
export function loadImage(url) {
  if (!images.has(url)) {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    img.decode?.().catch(() => {}); // decode off the frame loop; a 404 just stays "not ready"
    images.set(url, img);
  }
  return images.get(url);
}
export const ready = img => !!(img && img.complete && img.naturalWidth > 0);

// Ask for the fonts once, so the first frames that need them trigger the download.
if (document.fonts?.load) for (const f of [`800 40px ${SERIF}`, `600 40px ${HAND}`]) document.fonts.load(f).catch(() => {});

// Paper grain: a small tile of ink specks and fibers, drawn with 'multiply' over any paper surface.
let grainTile = null;
function grain() {
  if (grainTile) return grainTile;
  const n = 192, c = document.createElement('canvas'); c.width = c.height = n;
  const x = c.getContext('2d'), d = x.createImageData(n, n);
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n * n; i++) {
    const v = rnd(), a = v < 0.5 ? v * 34 : v > 0.985 ? 70 : 0; // fine tooth plus the odd darker fleck
    d.data[i * 4] = 120; d.data[i * 4 + 1] = 100; d.data[i * 4 + 2] = 76; d.data[i * 4 + 3] = a;
  }
  x.putImageData(d, 0, 0);
  for (let i = 0; i < 26; i++) { // a few soft fibers
    x.strokeStyle = `rgba(120,100,76,${0.05 + rnd() * 0.06})`; x.lineWidth = 0.6 + rnd();
    const px = rnd() * n, py = rnd() * n, a = rnd() * Math.PI, l = 4 + rnd() * 10;
    x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px + Math.cos(a) * l, py + Math.sin(a + 1) * l * 0.4, px + Math.cos(a) * l * 1.6, py + Math.sin(a) * l * 1.6); x.stroke();
  }
  return (grainTile = c);
}

export function createUI(ctx, view) {
  const hasSpacing = 'letterSpacing' in ctx;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const W = () => view.W, H = () => view.H;
  let grainPattern = null;

  const ui = {
    COLORS, FONT, SERIF, HAND, PLAYER_COLORS, DRAWN_COLORS, ease, deep, inkOn,
    get u() { return Math.min(W() / 1920, H() / 1080); },
    get gutter() { return clamp(W() * 0.03, 24, 64); },
    get reducedMotion() { return reduced.matches; },
    get safe() { return view.safe(); },   // {x,y,w,h,cx,cy}: the screen minus the join panel when it shows
    // line weights: the ink outline of cards, and the hard shadow that lifts them off the page
    get line() { return clamp(2.2 * ui.u, 1.6, 3); },
    get lift() { return clamp(5 * ui.u, 3, 7); },

    type(role = 'body') { const s = SCALE[role] || SCALE.body; return clamp(H() * s[1], s[0], s[2]); },

    font(role = 'body', o = {}) {
      const s = SCALE[role] || SCALE.body, size = o.size ?? ui.type(role);
      ctx.font = `${o.weight ?? s[3]} ${size}px ${FAMILY[o.family || s[5]]}`;
      if (hasSpacing) ctx.letterSpacing = `${((o.tracking ?? s[4]) * size).toFixed(2)}px`;
      return size;
    },

    // Draws text in a type role. o: {color, align, baseline, weight, size, family, maxW, wrap, lh, alpha, upper, shadow}
    // shadow: true (or a color) puts a paper halo behind the letters, so text stays readable on top of a painted scene.
    // Returns {w, h} of what was drawn. caption is uppercase unless upper: false.
    text(s, x, y, role = 'body', o = {}) {
      s = String(s ?? '');
      ctx.save();
      const size = ui.font(role, o);
      if (role === 'caption' && o.upper !== false) s = s.toUpperCase();
      ctx.textAlign = o.align || 'center'; ctx.textBaseline = o.baseline || 'middle';
      if (o.alpha != null) ctx.globalAlpha *= o.alpha;
      let lines = [s];
      if (o.wrap && o.maxW) lines = wrapLines(s, o.maxW);
      else if (o.maxW) lines = [ellipsize(s, o.maxW)];
      const lh = size * (o.lh || 1.18);
      let w = 0;
      if (o.shadow) {
        ctx.lineJoin = 'round'; ctx.miterLimit = 2;
        ctx.strokeStyle = typeof o.shadow === 'string' ? o.shadow : COLORS.bg;
        ctx.lineWidth = Math.max(3, size * 0.2);
        lines.forEach((l, i) => ctx.strokeText(l, x, y + (i - (lines.length - 1) / 2) * lh));
      }
      ctx.fillStyle = o.color || COLORS.fg;
      lines.forEach((l, i) => { ctx.fillText(l, x, y + (i - (lines.length - 1) / 2) * lh); w = Math.max(w, ctx.measureText(l).width); });
      ctx.restore();
      return { w, h: lh * lines.length, lines: lines.length };
    },

    measure(s, role = 'body', o = {}) { ctx.save(); ui.font(role, o); const w = ctx.measureText(String(s)).width; ctx.restore(); return w; },

    // Fill a rect with flat paper and its grain. o: {color, alpha, grain (0..1)}
    paper(x, y, w, h, o = {}) {
      ctx.save();
      if (o.alpha != null) ctx.globalAlpha *= o.alpha;
      ctx.fillStyle = o.color || COLORS.bg; ctx.fillRect(x, y, w, h);
      ui.grain(x, y, w, h, o.grain ?? 1);
      ctx.restore();
    },
    // Lay the paper grain over a rect (multiply, so it only darkens).
    grain(x, y, w, h, a = 1) {
      grainPattern ||= ctx.createPattern(grain(), 'repeat');
      ctx.save(); ctx.globalAlpha *= a; ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = grainPattern;
      ctx.fillRect(x, y, w, h); ctx.restore();
    },

    // A paper card: flat fill, an ink outline, and a hard ink shadow under it, like a cut-out stuck on the page.
    // o: {r, ring (color), ringW, fill, alpha, lift (shadow offset; 0 for none), line (outline color)}
    panel(x, y, w, h, o = {}) {
      const r = Math.min(o.r ?? 18 * Math.max(0.6, ui.u), h / 2, w / 2), lw = ui.line, lift = o.lift ?? ui.lift;
      ctx.save();
      if (o.alpha != null) ctx.globalAlpha *= o.alpha;
      if (lift > 0) {
        // the shadow only where it sticks out below the card, so a faded card doesn't show it through
        ctx.save();
        if (ctx.globalAlpha < 1) { ctx.beginPath(); ctx.rect(x - 2, y - 2, w + 4, h + lift + 4); ctx.roundRect(x, y, w, h, r); ctx.clip('evenodd'); }
        ctx.beginPath(); ctx.roundRect(x, y + lift, w, h, r); ctx.fillStyle = COLORS.shadow; ctx.fill();
        ctx.restore();
      }
      ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
      ctx.fillStyle = o.fill || COLORS.paper; ctx.fill();
      ctx.save(); ctx.clip(); ui.grain(x, y, w, h, 0.6); ctx.restore();
      ctx.lineWidth = lw; ctx.strokeStyle = o.line || COLORS.ink; ctx.stroke();
      if (o.ring) {
        const rw = o.ringW ?? 3, inset = lw / 2 + rw / 2;
        ctx.beginPath(); ctx.roundRect(x + inset, y + inset, w - inset * 2, h - inset * 2, Math.max(0, r - inset));
        ctx.lineWidth = rw; ctx.strokeStyle = o.ring; ctx.stroke();
      }
      ctx.restore();
    },

    // A player's character in a disc of their color (the initial, until the drawing loads or for an unknown color).
    // o: {ring, alpha}
    avatar(p, x, y, r, o = {}) {
      ctx.save();
      if (o.alpha != null) ctx.globalAlpha *= o.alpha;
      const lw = Math.max(1.5, r * 0.07);
      if (o.ring) { ctx.beginPath(); ctx.arc(x, y, r + lw + Math.max(3, r * 0.14), 0, Math.PI * 2); ctx.fillStyle = o.ring; ctx.fill(); }
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = p.color; ctx.fill();
      const img = ui.castImage(p.color);
      if (ready(img)) {
        ctx.save(); ctx.clip(); ctx.drawImage(img, x - r, y - r, r * 2, r * 2); ctx.restore();
      } else {
        ctx.font = `800 ${Math.round(r * 1.05)}px ${SERIF}`; if (hasSpacing) ctx.letterSpacing = '0px';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = inkOn(p.color);
        ctx.fillText(initial(p.name), x, y + r * 0.06);
      }
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.lineWidth = lw; ctx.strokeStyle = COLORS.ink; ctx.stroke();
      ctx.restore();
    },

    crown(x, y, s, color = COLORS.gold) {
      if (ui.sprite(art.crown, x, y - s * 0.1, s * 1.3)) return;
      ctx.save(); ctx.translate(x, y); ctx.scale(s / 24, s / 24);
      ctx.beginPath();
      ctx.moveTo(-12, 8); ctx.lineTo(-14, -6); ctx.lineTo(-6, 0); ctx.lineTo(0, -10); ctx.lineTo(6, 0); ctx.lineTo(14, -6); ctx.lineTo(12, 8); ctx.closePath();
      ctx.fillStyle = color; ctx.fill(); ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.strokeStyle = COLORS.ink; ctx.stroke();
      ctx.restore();
    },

    // Small round badge with a check mark (answered, voted, ready).
    check(x, y, r) {
      ctx.save();
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = COLORS.ink; ctx.fill();
      ctx.lineWidth = Math.max(2, r * 0.28); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = COLORS.paper;
      ctx.beginPath(); ctx.moveTo(x - r * 0.45, y + r * 0.02); ctx.lineTo(x - r * 0.1, y + r * 0.36); ctx.lineTo(x + r * 0.5, y - r * 0.34); ctx.stroke();
      ctx.restore();
    },

    // One row of player pills, the same in every game. o: {score: p => n, badge: p => bool, dim: p => bool, y, leader: bool}
    playerStrip(list, o = {}) {
      list = [...list];
      if (!list.length) return;
      const w = W(), h = clamp(H() * 0.07, 52, 76), gap = clamp(16 * ui.u, 10, 18), g = ui.gutter;
      const pw = Math.min(clamp(380 * ui.u, 230, 380), (w - 2 * g - gap * (list.length - 1)) / list.length);
      const y = o.y ?? H() - g * 0.6 - h - ui.lift;
      const x0 = w / 2 - (list.length * pw + (list.length - 1) * gap) / 2;
      const scores = o.score ? list.map(o.score) : null;
      const top = scores ? Math.max(...scores) : 0;
      const leader = o.leader !== false && scores && top > 0 && scores.filter(s => s === top).length === 1 ? list[scores.indexOf(top)] : null;
      const narrow = pw < h * 3.8, ar = h * (narrow ? 0.32 : 0.36), pad = h * (narrow ? 0.1 : 0.14);
      list.forEach((p, i) => {
        const x = x0 + i * (pw + gap), dim = o.dim?.(p);
        ui.panel(x, y, pw, h, { r: h / 2, ring: p === leader ? COLORS.ink : null, ringW: 2.5, alpha: dim ? 0.55 : 1 }); // the leader: a double ink line, and the gold crown
        const ax = x + pad + ar, ay = y + h / 2;
        ui.avatar(p, ax, ay, ar, { alpha: dim ? 0.55 : 1 });
        if (p === leader) ui.crown(ax, y - h * 0.04, h * 0.46);
        if (o.badge?.(p)) ui.check(ax + ar * 0.78, ay - ar * 0.72, ar * 0.42);
        const nameX = ax + ar + pad * 0.9;
        if (narrow && scores) {
          // a crowded strip (5+ players): the score goes under the name instead of beside it
          const maxW = Math.max(20, x + pw - pad * 1.2 - nameX);
          ui.text(p.name, nameX, ay - h * 0.17, 'label', { align: 'left', size: h * 0.27, maxW, alpha: dim ? 0.6 : 1 });
          ui.text(String(scores[i]), nameX, ay + h * 0.19, 'title', { align: 'left', size: h * 0.36, color: deep(p.color) });
        } else {
          const scoreW = scores ? ui.measure('0000', 'title', { size: h * 0.46 }) : 0;
          const nameMax = x + pw - pad * 1.6 - scoreW - nameX;
          ui.text(p.name, nameX, ay, 'label', { align: 'left', maxW: Math.max(20, nameMax), alpha: dim ? 0.6 : 1, ...(narrow ? { size: h * 0.3 } : {}) });
          if (scores) ui.text(String(scores[i]), x + pw - pad * 1.6, ay + h * 0.02, 'title', { align: 'right', size: h * 0.46, color: deep(p.color) });
        }
      });
      return { y, h };
    },

    // Countdown timer. mode 'pill': top-center paper pill with a drain bar. mode 'hero': a big numeral in a draining ring.
    // In the last seconds the pill turns ink and the number takes the warn color. o: {mode, x, y, r, warnAt, accent}
    timer(left, total, o = {}) {
      left = Math.max(0, left);
      const n = Math.ceil(left), warn = left <= (o.warnAt ?? 10), frac = total ? clamp(left / total, 0, 1) : 0;
      const k = n - left; // 0 right when a new number appears
      const bounce = warn && !ui.reducedMotion ? 1 + 0.15 * Math.max(0, 1 - k / 0.25) : 1;
      const color = warn ? COLORS.warn : (o.accent || COLORS.ink);
      ctx.save();
      if (o.mode === 'hero') {
        const r = o.r ?? clamp(H() * 0.16, 90, 190), x = o.x ?? W() / 2, y = o.y ?? H() / 2;
        ctx.beginPath(); ctx.arc(x, y + ui.lift, r * 1.04, 0, Math.PI * 2); ctx.fillStyle = COLORS.shadow; ctx.fill();
        ctx.beginPath(); ctx.arc(x, y, r * 1.04, 0, Math.PI * 2); ctx.fillStyle = COLORS.paper; ctx.fill();
        ctx.lineWidth = ui.line; ctx.strokeStyle = COLORS.ink; ctx.stroke();
        ctx.lineCap = 'round'; ctx.lineWidth = r * 0.08; ctx.strokeStyle = COLORS.hair;
        ctx.beginPath(); ctx.arc(x, y, r * 0.86, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = color; ctx.beginPath(); ctx.arc(x, y, r * 0.86, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2); ctx.stroke();
        ctx.translate(x, y); ctx.scale(bounce, bounce);
        ui.text(String(Math.max(1, n)), 0, r * 0.02, 'hero', { size: r * 0.92, color: warn ? COLORS.warn : COLORS.ink });
      } else {
        const h = clamp(H() * 0.07, 48, 76), w = h * 2.3, x = (o.x ?? W() / 2) - w / 2, y = o.y ?? ui.gutter * 0.6;
        ui.panel(x, y, w, h, { r: h / 2, fill: warn ? COLORS.ink : COLORS.paper });
        ctx.save(); ctx.translate(x + w / 2, y + h * 0.45); ctx.scale(bounce, bounce);
        ui.text(String(n), 0, 0, 'title', { size: h * 0.6, weight: 800, color: warn ? COLORS.warn : COLORS.ink });
        ctx.restore();
        const bw = w - h * 0.9, by = y + h - h * 0.18;
        ctx.fillStyle = warn ? 'rgba(247,241,227,0.25)' : COLORS.hair; ctx.beginPath(); ctx.roundRect(x + (w - bw) / 2, by, bw, 4, 2); ctx.fill();
        ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(x + (w - bw) / 2, by, Math.max(4, bw * frac), 4, 2); ctx.fill();
      }
      ctx.restore();
    },

    // Animated ranking. rows: [{p, score, stat}]; el: seconds since the results appeared.
    // Ties share a rank (1, 1, 3). o: {title, accent, unit, empty}
    results(rows, el, o = {}) {
      const w = W(), h = H();
      rows = [...rows].sort((a, b) => b.score - a.score);
      let rank = 0;
      rows.forEach((r, i) => { if (i === 0 || r.score !== rows[i - 1].score) rank = i + 1; r.rank = rank; });
      const allZero = rows.every(r => !r.score), allTied = rows.length > 1 && rows.every(r => r.rank === 1);
      const sole = !allZero && rows.filter(r => r.rank === 1).length === 1; // the trophy goes to a single winner only
      const t0 = ease.out(el / 0.5);
      ui.text(o.title || 'Results', w / 2, h * 0.14 + (1 - t0) * 20, 'display', { alpha: t0, color: o.accent || COLORS.fg });
      const sub = allZero ? (o.empty || 'No winner this time') : allTied ? 'Everyone tied!' : (rows.filter(r => r.rank === 1).length > 1 ? 'It\'s a tie at the top!' : `${rows[0]?.p.name} wins!`);
      ui.text(sub, w / 2, h * 0.14 + ui.type('display') * 0.74, 'hand', { alpha: t0, color: COLORS.dim });
      // rows shrink to fit a crowd: up to 9 rows (8 phones and the keyboard) between y = 0.3h and the keycap hints,
      // counting the taller first-place rows (several when they tie)
      const firsts = allZero || allTied ? 0 : rows.filter(r => r.rank === 1).length;
      const fit = (h * 0.56) / (rows.length + 0.18 * firsts + 0.26 * Math.max(0, rows.length - 1));
      const rw = clamp(w * 0.5, 560, 980), rh = Math.min(clamp(h * 0.09, 62, 104), Math.max(36, fit)), gap = rh * 0.26;
      let y = h * 0.3;
      rows.forEach((r, i) => {
        const big = r.rank === 1 && !allZero && !allTied, s = big ? 1.18 : 1, rowH = rh * s, rowW = rw * (big ? 1.06 : 1);
        const appear = el - 0.35 - i * 0.12, a = ease.out(appear / 0.4);
        if (appear <= 0) { y += rowH + gap; return; }
        const x = w / 2 - rowW / 2, yy = y + (1 - a) * 24;
        ctx.save(); ctx.globalAlpha *= a;
        ui.panel(x, yy, rowW, rowH, { r: rowH * 0.3, ring: big ? r.p.color : null, ringW: 4 });
        const pad = rowH * 0.2, ar = rowH * 0.34;
        ui.text(String(r.rank), x + pad + rowH * 0.18, yy + rowH / 2, 'heading', { color: big ? COLORS.fg : COLORS.dim, size: rowH * 0.4 });
        const ax = x + pad + rowH * 0.62 + ar;
        ui.avatar(r.p, ax, yy + rowH / 2, ar);
        if (big) ui.crown(ax, yy + rowH / 2 - ar - rowH * 0.1, rowH * 0.38);
        if (big && sole && ready(art.trophy)) {
          // the trophy pops in beside the winner's row and then floats
          const k = ease.back((appear - 0.25) / 0.5), bob = ui.reducedMotion ? 0 : Math.sin(el * 2) * rowH * 0.05;
          const tx = x - rowH * 0.95, ty = yy + rowH / 2 + bob, ts = rowH * 1.55 * Math.max(0, k);
          if (ts > 1) {
            ui.sprite(art.trophy, tx, ty, ts, { rot: -0.08 });
            const tw = (el * 0.7) % 2.2;
            if (tw < 0.5 && !ui.reducedMotion) ui.sprite(art.spark, tx + ts * 0.3, ty - ts * 0.36, ts * 0.42 * Math.sin(tw / 0.5 * Math.PI), { rot: tw });
          }
        }
        const nx = ax + ar + pad;
        const count = Math.round(r.score * ease.out((appear - 0.1) / 0.8));
        const scoreW = ui.measure(String(r.score), 'title', { size: rowH * 0.52 }) + pad;
        if (r.stat) {
          ui.text(r.p.name, nx, yy + rowH * 0.4, 'heading', { align: 'left', size: rowH * 0.34, maxW: rowW - (nx - x) - scoreW - pad });
          ui.text(r.stat, nx, yy + rowH * 0.72, 'body', { align: 'left', size: rowH * 0.2, color: COLORS.dim, maxW: rowW - (nx - x) - scoreW - pad });
        } else ui.text(r.p.name, nx, yy + rowH / 2, 'heading', { align: 'left', size: rowH * 0.36, maxW: rowW - (nx - x) - scoreW - pad });
        ui.text(String(count), x + rowW - pad * 1.6, yy + rowH / 2, 'title', { align: 'right', size: rowH * 0.52, weight: 800, color: deep(r.p.color) });
        ctx.restore();
        y += rowH + gap;
      });
      return { bottom: y };
    },

    // Keycap hints along the bottom: [['Space', 'Play again'], ['Esc', 'Menu']], each a small paper tag. o: {x, y, alpha}
    hints(pairs, o = {}) {
      const h = clamp(H() * 0.045, 30, 46), fs = h * 0.4, gap = h * 0.45, lift = Math.max(2, ui.lift * 0.6), kh = h * 0.7, pad = (h - kh) / 2;
      ctx.save();
      if (o.alpha != null) ctx.globalAlpha *= o.alpha;
      const items = pairs.map(([k, label]) => {
        const kw = Math.max(kh, ui.measure(k, 'caption', { size: fs, weight: 800, tracking: 0.02 }) + kh * 0.6);
        const lw = ui.measure(label, 'body', { size: fs * 1.15, weight: 600 });
        return { k, label, kw, lw, w: pad + kw + h * 0.3 + lw + h * 0.45 };
      });
      const total = items.reduce((s, it) => s + it.w, 0) + gap * (items.length - 1);
      let x = (o.x ?? W() / 2) - total / 2;
      const y = o.y ?? H() - ui.gutter * 0.6 - h - lift;
      for (const it of items) {
        ui.panel(x, y, it.w, h, { r: h / 2, lift });
        ctx.beginPath(); ctx.roundRect(x + pad, y + pad, it.kw, kh, kh * 0.28);
        ctx.fillStyle = COLORS.bg2; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = COLORS.ink; ctx.stroke();
        ui.text(it.k, x + pad + it.kw / 2, y + h / 2, 'caption', { size: fs, weight: 800, tracking: 0.02, upper: false });
        ui.text(it.label, x + pad + it.kw + h * 0.3, y + h / 2, 'body', { size: fs * 1.15, weight: 600, align: 'left' });
        x += it.w + gap;
      }
      ctx.restore();
      return { y, h };
    },

    // A question or prompt on a paper card across the middle of the screen, with an optional caption above it.
    // o: {role, label}. Returns {y, h}.
    promptCard(text, y, o = {}) {
      const role = o.role || 'title', w = Math.min(W() * 0.8, 1400), pad = ui.gutter * 0.8;
      const h = ui.lines(text, role, w - pad * 2) * ui.type(role) * 1.2 + pad * 1.6;
      if (o.label) ui.text(o.label, W() / 2, y - ui.type('caption') * 0.9, 'caption', { color: COLORS.dim });
      ui.panel(W() / 2 - w / 2, y, w, h, { r: 22 * Math.max(0.6, ui.u) });
      ui.text(text, W() / 2, y + h / 2, role, { wrap: true, maxW: w - pad * 2, lh: 1.2 });
      return { y, h };
    },

    // A rubber stamp landing: s runs 0..1 over the landing (nothing drawn at 0 or below). Solid ink, or an
    // outline in o.accent. o: {accent, solid, h, rot}
    stamp(label, x, y, s, o = {}) {
      if (s <= 0) return;
      const accent = o.accent || COLORS.ink, sh = o.h || clamp(H() * 0.07, 46, 80);
      const font = { size: sh * 0.52, weight: 900, tracking: 0.12 }, sw = ui.measure(label, 'title', font) + sh * 1.1;
      ctx.save();
      ctx.translate(x, y); ctx.rotate(o.rot ?? -0.06);
      const z = 1.6 - 0.6 * ease.back(s); ctx.scale(z, z); ctx.globalAlpha = clamp(s * 3, 0, 1);
      ctx.beginPath(); ctx.roundRect(-sw / 2, -sh / 2, sw, sh, 8);
      if (o.solid) { ctx.fillStyle = COLORS.ink; ctx.fill(); }
      else {
        ctx.fillStyle = COLORS.paper; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = accent; ctx.stroke();
        ctx.beginPath(); ctx.roundRect(-sw / 2 + 7, -sh / 2 + 7, sw - 14, sh - 14, 4); ctx.lineWidth = 1.5; ctx.stroke();
      }
      ui.text(label, 0, 2, 'title', { ...font, color: o.solid ? COLORS.paper : accent });
      ctx.restore();
    },

    // The first of `rects` ({x, y, w, h, ...}) under the point, or undefined. For the host's mouse clicks.
    hit(rects, pt) {
      return pt ? rects.find(r => pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h) : undefined;
    },

    // Title block for a game's lobby, centered in the safe area on a paper card.
    // o: {title, tagline, status, statusColor, statusAlpha, accent, y}
    lobby(o) {
      const s = ui.safe, g = ui.gutter, w = Math.min(s.w - g * 2, clamp(W() * 0.5, 520, 900)), pad = g * 0.9;
      const tSize = ui.type('display') * 1.2, bSize = ui.type('body'), lSize = ui.type('label'), gap = bSize * 0.9;
      const tagLines = o.tagline ? ui.lines(o.tagline, 'body', w - pad * 2) : 0, tagH = tagLines * bSize * 1.35;
      const h = pad * 2 + tSize + (tagLines ? gap + tagH : 0) + (o.status ? gap * 1.3 + lSize : 0);
      const x = s.cx - w / 2, y = o.y ?? clamp(H() * 0.42 - h / 2, g, H());
      ui.panel(x, y, w, h, { r: 22 * Math.max(0.6, ui.u) });
      let cy = y + pad + tSize * 0.5;
      ui.text(o.title, s.cx, cy, 'display', { size: tSize, color: o.accent || COLORS.fg });
      cy += tSize * 0.5;
      if (tagLines) { ui.text(o.tagline, s.cx, cy + gap + tagH / 2, 'body', { color: COLORS.dim, wrap: true, maxW: w - pad * 2, lh: 1.35 }); cy += gap + tagH; }
      if (o.status) ui.text(o.status, s.cx, cy + gap * 1.3 + lSize / 2, 'label', { color: o.statusColor || COLORS.fg, maxW: w - pad, alpha: o.statusAlpha });
      return { x, y, w, h };
    },

    lines(s, role, maxW, o = {}) { ctx.save(); ui.font(role, o); const n = wrapLines(String(s), maxW).length; ctx.restore(); return n; },

    // ---------- images ----------
    // Every draw helper returns false when the image is not usable yet (still loading, or 404),
    // so a game can keep its code-drawn look as the fallback.
    ready,
    // Fill a rect with an image, cropping like CSS object-fit: cover. (fx, fy) is a point in the image
    // (0..1) that should land on (tx, ty) on screen, e.g. a vanishing point; the crop still covers the rect.
    cover(img, x, y, w, h, o = {}) {
      if (!ready(img)) return false;
      const iw = img.naturalWidth, ih = img.naturalHeight, s = Math.max(w / iw, h / ih) * (o.zoom || 1);
      const dw = iw * s, dh = ih * s;
      const fx = o.fx ?? 0.5, fy = o.fy ?? 0.5, tx = o.tx ?? x + w / 2, ty = o.ty ?? y + h / 2;
      const dx = clamp(tx - fx * dw, x + w - dw, x), dy = clamp(ty - fy * dh, y + h - dh, y);
      ctx.save(); if (o.alpha != null) ctx.globalAlpha *= o.alpha;
      ctx.drawImage(img, dx, dy, dw, dh);
      ctx.restore();
      return true;
    },
    // Draw an image (or a canvas from ui.tint) centered on (x, y), `size` px wide.
    sprite(img, x, y, size, o = {}) {
      if (!(img instanceof HTMLCanvasElement) && !ready(img)) return false;
      const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, h = size * ih / iw;
      ctx.save(); if (o.alpha != null) ctx.globalAlpha *= o.alpha;
      if (o.blend) ctx.globalCompositeOperation = o.blend;
      ctx.translate(x, y); if (o.rot) ctx.rotate(o.rot);
      ctx.drawImage(img, -size / 2, -h / 2, size, h);
      ctx.restore();
      return true;
    },
    // A recolored copy of a light, neutral sprite: keeps its ink lines and shading, takes `color`.
    // 'multiply' suits the drawn sprites (light fill, dark ink); 'hard-light' and 'overlay' suit glossy grayscale art.
    // Made once per (image, color, mode) and cached, so drawing it costs the same as the original.
    tint(img, color, mode = 'multiply') {
      if (!ready(img)) return null;
      let byColor = tints.get(img);
      if (!byColor) tints.set(img, byColor = new Map());
      const key = color + mode;
      if (!byColor.has(key)) {
        const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
        const x = c.getContext('2d');
        x.drawImage(img, 0, 0);
        x.globalCompositeOperation = mode; x.fillStyle = color; x.fillRect(0, 0, c.width, c.height);
        x.globalCompositeOperation = 'destination-in'; x.drawImage(img, 0, 0);
        byColor.set(key, c);
      }
      return byColor.get(key);
    },
    // The cast: the drawn character for a player color, as a round avatar ('av') or the whole bust ('bust').
    castImage(color, kind = 'av') { const url = kind === 'bust' ? bustUrl(color) : avatarUrl(color); return url ? loadImage(url) : null; },
  };
  const tints = new WeakMap();
  // the kit's own art: the leader's crown, the winner's trophy, a sparkle any game can use
  const art = { crown: loadImage('/console/crown.webp'), trophy: loadImage('/console/trophy.webp'), spark: loadImage('/console/sparkle.webp') };

  function initial(name) { return (String(name || '?').trim()[0] || '?').toUpperCase(); }
  function ellipsize(s, maxW) {
    if (ctx.measureText(s).width <= maxW) return s;
    while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
    return s + '…';
  }
  function wrapLines(s, maxW) {
    const lines = []; let line = '';
    for (const word of s.split(' ')) {
      const t = line ? line + ' ' + word : word;
      if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = word; } else line = t;
    }
    lines.push(line);
    return lines;
  }
  ui.initial = initial;
  return ui;
}
