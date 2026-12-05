// End-to-end test: real server + headless Chrome running the console + fake phones.
// Runs on separate ports (3100/8543) so a console you have open on 3000 is untouched.
// Usage: npm test   (needs Google Chrome; set CHROME_PATH if it is not in /Applications)

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');

const HTTP = 3100, HTTPS = 8543, CDP = 9333;
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function check(name, ok, detail = '') { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`); }

const agent = new (require('https').Agent)({ rejectUnauthorized: false });
function postInput(body) {
  return new Promise((resolve, reject) => {
    const req = require('https').request({ host: 'localhost', port: HTTPS, path: '/api/input', method: 'POST', agent, headers: { 'Content-Type': 'application/json' } }, res => {
      let d = ''; res.on('data', c => d += c); res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } });
    });
    req.on('error', reject); req.end(JSON.stringify(body));
  });
}
function phone(pid, name) {
  const got = [];
  const ws = new WebSocket(`wss://localhost:${HTTPS}/ws?role=phone&pid=${pid}&name=${name}`, { rejectUnauthorized: false });
  ws.on('message', d => got.push(JSON.parse(d)));
  const send = m => ws.send(JSON.stringify(m));
  const configs = () => got.filter(m => m.t === 'config').map(m => m.config.game);
  return { ws, got, send, configs, open: new Promise(r => ws.on('open', r)) };
}
// Returns an evaluate(expr) function for one Chrome tab.
async function connectTab(wsUrl) {
  const cdp = new WebSocket(wsUrl); await new Promise(r => cdp.on('open', r));
  let n = 0; const pend = {};
  cdp.on('message', d => { const m = JSON.parse(d); if (pend[m.id]) pend[m.id](m.result?.result?.value); });
  return expr => new Promise(r => { const id = ++n; pend[id] = r; cdp.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true, awaitPromise: true } })); });
}
async function waitFor(fn, ms = 3000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(50); } return false; }

(async () => {
  const procs = [];
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'console-test-'));
  const cleanup = () => { for (const p of procs) try { p.kill(); } catch {} ; try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch {} };
  process.on('exit', cleanup);

  const server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: HTTP, HTTPS_PORT: HTTPS }, stdio: 'ignore' });
  procs.push(server);
  await waitFor(async () => { try { return (await fetch(`http://localhost:${HTTP}/api/games`)).ok; } catch { return false; } }, 8000);

  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP}`, `--user-data-dir=${profile}`, '--no-first-run', '--ignore-certificate-errors', '--window-size=1440,900', `http://localhost:${HTTP}/#orb-smash`], { stdio: 'ignore' });
  procs.push(chrome);
  let page;
  await waitFor(async () => { try { page = (await (await fetch(`http://127.0.0.1:${CDP}/json`)).json()).find(t => t.type === 'page'); return !!page; } catch { return false; } }, 15000);
  const ev = await connectTab(page.webSocketDebuggerUrl);
  await waitFor(async () => (await ev('window.__console?.game')) === 'orb-smash', 8000);

  const games = await (await fetch(`http://localhost:${HTTP}/api/games`)).json();
  check('server lists games from folders', games.some(g => g.id === 'orb-smash') && games.some(g => g.id === 'star-roll'), games.map(g => g.id).join(','));

  const bad = await fetch(`http://localhost:${HTTP}/%`).then(r => r.status).catch(() => 0);
  const alive = await fetch(`http://localhost:${HTTP}/api/games`).then(r => r.ok).catch(() => false);
  check('malformed URL gets a 404 and the server stays up', bad === 404 && alive);

  // ---- Orb Smash: same behaviour as before the restructure ----
  const A = phone('testA', 'Alice'); await A.open;
  const b0 = await postInput({ pid: 'testB', name: 'Bob', cv: -1, msgs: [] });
  await sleep(300);
  check('phone over WebSocket gets the current game config on join', A.configs()[0] === 'orb-smash');
  check('phone over HTTP fallback gets the current game config', b0.config?.game === 'orb-smash');
  check('both phones appear on the screen', (await ev('[...__console.players.values()].map(p=>p.name).sort().join()')) === 'Alice,Bob');

  A.send({ t: 'aim', x: 0.5, y: -0.3 }); await sleep(300);
  const aim = await ev('(p=>p.x.toFixed(2)+","+p.y.toFixed(2))([...__console.players.values()].find(p=>p.name==="Alice"))');
  check('aim lands where the phone points', aim === '0.50,-0.30', aim);

  A.send({ t: 'replaced' }); A.send({ t: 'leave', id: 'whatever' }); await sleep(300);
  check('phones cannot send server-only control messages', (await ev('__console.game')) === 'orb-smash' && (await ev('__console.players.size')) === 2);

  await sleep(4700); // practice orbs are in flight by now
  A.send({ t: 'aim', x: 1.2, y: 1.2 }); await sleep(200);
  A.send({ t: 'swing', power: 1.5 }); await sleep(300);
  check('swing at empty space starts the round, even with practice orbs flying', (await ev('__console.instance.state')) === 'countdown');
  await sleep(3800);
  check('round begins after the countdown', (await ev('__console.instance.state')) === 'play');

  let hits = 0, tries = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < 20000 && tries < 3) {
    const o = await ev('(()=>{const o=__console.instance.orbs.filter(o=>!o.hit&&o.type!=="bomb"&&o.z<0.35&&o.z>0.12).sort((a,b)=>a.z-b.z)[0];return o?{x:o.x,y:o.y,z:o.z,s:o.speed}:null})()');
    if (!o) { await sleep(20); continue; }
    // Aim where the orb will be on screen when the swing lands (z = 0.06), as a player tracking it would.
    const ZT = 0.06, persp = 1 / (1 + ZT * 6);
    const ax = o.x * persp, ay = ((0.42 + (0.5 + o.y / 2 - 0.42) * persp) - 0.5) * 2;
    A.send({ t: 'aim', x: ax, y: ay });
    await sleep(Math.max(120, ((o.z - ZT) / o.s) * 1000 - 60));
    A.send({ t: 'aim', x: ax, y: ay + 0.6 }); await sleep(60);           // the flick drags the live aim off target...
    const before = A.got.length;
    A.send({ t: 'swing', power: 1.5, ax, ay }); tries++;                  // ...but the swing carries the pre-flick aim
    await sleep(150);
    const res = A.got.slice(before).filter(m => m.t === 'feedback').map(m => m.text).join(' ');
    if (A.got.slice(before).some(m => m.t === 'feedback' && m.tone === 'good')) hits++;
    if (process.env.DEBUG) console.log('   swing', JSON.stringify(o), '->', res, await ev('JSON.stringify(__console.instance.orbs.map(q=>[+q.x.toFixed(2),+q.y.toFixed(2),+q.z.toFixed(2),!!q.hit]))'));
  }
  check('aimed swings hit even when the flick drags the aim', hits === 3 && tries === 3, `${hits}/${tries}`);

  // ---- the real controller page (public/phone.html) in a second tab, with synthetic sensor events ----
  // A separate browser, so the console tab stays visible (hidden tabs pause animation frames).
  const profile2 = fs.mkdtempSync(path.join(os.tmpdir(), 'console-test-phone-'));
  const chrome2 = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP + 1}`, `--user-data-dir=${profile2}`, '--no-first-run', '--ignore-certificate-errors', '--window-size=390,844', `https://localhost:${HTTPS}/phone`], { stdio: 'ignore' });
  procs.push(chrome2); process.on('exit', () => { try { fs.rmSync(profile2, { recursive: true, force: true, maxRetries: 5 }); } catch {} });
  let phonePage;
  await waitFor(async () => { try { phonePage = (await (await fetch(`http://127.0.0.1:${CDP + 1}/json`)).json()).find(t => t.type === 'page' && t.url.includes('/phone')); return !!phonePage; } catch { return false; } }, 15000);
  const pv = await connectTab(phonePage.webSocketDebuggerUrl);
  await waitFor(async () => (await pv('document.readyState === "complete" && !!document.getElementById("startBtn")')) === true, 8000);
  await sleep(500);
  // Headless Chrome has no one to answer the motion-permission prompt; the test plays the user tapping Allow.
  await pv(`for (const E of [window.DeviceOrientationEvent, window.DeviceMotionEvent]) if (E) E.requestPermission = async () => 'granted'; 1`);
  for (let i = 0; i < 3 && !(await pv('!document.getElementById("ctrl").classList.contains("hidden")')); i++) {
    await pv(`for (const E of [window.DeviceOrientationEvent, window.DeviceMotionEvent]) if (E) E.requestPermission = async () => 'granted'; document.getElementById('name').value='Real'; document.getElementById('startBtn').click(); window.__marker = 42; 1`);
    await sleep(700);
  }
  const joined = await waitFor(async () => await ev('[...__console.players.values()].some(p=>p.name==="Real")'), 6000);
  check('real phone page connects and joins', joined, await pv('document.getElementById("status").innerText.split("\\n")[0]'));
  check('real phone page shows the current game', await waitFor(async () => (await pv('document.getElementById("title").textContent')) === 'Orb Smash', 3000));
  const SPY = `(()=>{window.__seen=[];const i=__console.instance;const o=i.onInput;i.onInput=(p,m)=>{if(p.name==="Real")__seen.push(m);return o.call(i,p,m)};return 1})()`;
  const orient = (a, b, g) => pv(`dispatchEvent(new DeviceOrientationEvent('deviceorientation',{alpha:${a},beta:${b},gamma:${g}}));1`);
  await ev(SPY);
  await orient(0, 10, 0); await sleep(100); await orient(-14, 10, 0); await sleep(250);
  const realAim = await ev('(__seen.filter(m=>m.t==="aim").at(-1)||{}).x');
  check('real phone: turning right moves the aim right', Math.abs(realAim - 0.5) < 0.01, String(realAim));
  await pv(`dispatchEvent(new DeviceMotionEvent('devicemotion',{acceleration:{x:30,y:0,z:0},accelerationIncludingGravity:{x:30,y:0,z:9.8},rotationRate:{alpha:0,beta:0,gamma:0},interval:16}));1`);
  await sleep(250);
  check('real phone: a wrist flick sends a swing with the pre-flick aim', await ev('__seen.some(m=>m.t==="swing" && Math.abs(m.ax-0.5)<0.01)'));
  check('real phone: Orb Smash receives no tilt stream', await ev('!__seen.some(m=>m.t==="tilt")'));

  // ---- switching games reconfigures connected phones without a reload ----
  await ev('__console.load("star-roll")');
  await sleep(400);
  check('connected phone switches to the new game layout without reconnecting', A.configs().at(-1) === 'star-roll' && A.ws.readyState === 1);
  const b1 = await postInput({ pid: 'testB', name: 'Bob', cv: b0.config.v, msgs: [] });
  check('HTTP phone picks up the new layout on its next poll', b1.config?.game === 'star-roll');
  const C = phone('testC', 'Cara'); await C.open; await sleep(300);
  check('phone that joins after the switch gets the current layout', C.configs()[0] === 'star-roll', C.configs().join());

  // ---- Star Roll: inputs Orb Smash never used (button + tilt), zero server changes ----
  A.send({ t: 'button', button: 'dash', down: true }); A.send({ t: 'button', button: 'dash', down: false });
  await sleep(200);
  check('phone button starts Star Roll', (await ev('__console.instance.state')) === 'play');
  const x0 = await ev('[...__console.players.values()].find(p=>p.name==="Alice").game.x');
  for (let i = 0; i < 20; i++) { A.send({ t: 'tilt', x: 1, y: 0 }); await sleep(25); }
  await sleep(200);
  const x1 = await ev('[...__console.players.values()].find(p=>p.name==="Alice").game.x');
  check('tilting right rolls the marble right', x1 > x0 + 20, `${Math.round(x0)} -> ${Math.round(x1)}`);

  check('real phone switched to Star Roll without reloading, DASH button shown',
    await waitFor(async () => await pv('window.__marker===42 && document.getElementById("title").textContent==="Star Roll" && [...document.querySelectorAll("#buttons button")].map(b=>b.textContent).join()==="DASH"'), 3000));
  await ev(SPY);
  await orient(0, 10, 0); await sleep(100); await orient(0, 25, 0); await sleep(250);   // lift the top edge 15°
  const ty = await ev('(__seen.filter(m=>m.t==="tilt").at(-1)||{}).y');
  check('real phone: lifting the top edge tilts toward the player (+y, down the screen)', Math.abs(ty - 0.5) < 0.01, String(ty));
  await orient(0, 10, 15); await sleep(250);                                              // right edge down 15°
  const tx = await ev('(__seen.filter(m=>m.t==="tilt").at(-1)||{}).x');
  check('real phone: right edge down tilts right (+x)', Math.abs(tx - 0.5) < 0.01, String(tx));
  await pv(`(b=>{b.dispatchEvent(new MouseEvent('mousedown'));b.dispatchEvent(new MouseEvent('mouseup'))})(document.querySelector('#buttons button'));1`);
  await sleep(250);
  check('real phone: DASH button reaches the game', await ev('__seen.some(m=>m.t==="button"&&m.button==="dash"&&m.down)') && await ev('__seen.some(m=>m.t==="button"&&!m.down)'));
  check('real phone: Star Roll receives no aim stream', await ev('!__seen.some(m=>m.t==="aim")'));

  // ---- Blend In: private per-phone cards, per-phase layouts, voting ----
  await waitFor(async () => (await ev('[...__console.players.values()].filter(p=>p.id!=="local").map(p=>p.name).sort().join()')) === 'Alice,Cara,Real', 10000); // Bob (HTTP) timed out
  await ev('__console.load("blend-in")'); await sleep(400);
  A.send({ t: 'button', button: 'start', down: true }); await sleep(400);
  check('Blend In starts with 3 phones', (await ev('__console.instance.phase')) === 'brief');
  const ids = await ev('Object.fromEntries([...__console.players.values()].map(p=>[p.name,p.id]))');
  const fakerId = await ev('__console.instance.faker'), promptText = await ev('__console.instance.prompt');
  const fakerName = Object.keys(ids).find(n => ids[n] === fakerId);
  const lastCard = c => c.got.filter(m => m.t === 'card').at(-1) || {};
  const realCard = () => pv('document.getElementById("card").classList.contains("hidden") ? "" : document.querySelector("#card .cx").textContent');
  await waitFor(async () => !!(await realCard()), 3000);
  const cards = { Alice: lastCard(A).text, Cara: lastCard(C).text, Real: await realCard() };
  const fakers = Object.keys(cards).filter(n => cards[n] !== promptText);
  check('exactly one phone (the Faker) does not see the prompt', fakers.length === 1 && fakers[0] === fakerName, `faker ${fakerName}, cards ${JSON.stringify(cards)}`);
  check('the prompt never goes out in the shared config', !A.got.some(m => m.t === 'config' && JSON.stringify(m).includes(promptText)));
  const decks = await ev('JSON.parse(localStorage.getItem("blend-in.decks"))'), roundType = await ev("__console.instance.type");
  check('the dealt prompt and type are saved in localStorage', decks?.types?.last === roundType && decks?.[roundType]?.last === promptText && !decks[roundType].left.includes(promptText), `${roundType}: ${decks?.[roundType]?.left?.length} left`);
  await ev('__console.instance.advance()'); await sleep(300);
  check('answer phase sends the round layout to phones', A.configs().at(-1) === 'blend-in' && (await ev('__console.instance.phase')) === 'answer');
  await ev('__console.instance.advance()'); await sleep(200);
  for (const [n, c] of [['Alice', A], ['Cara', C]]) c.send({ t: 'button', button: 'ready', down: true });
  await pv(`(b=>{b.dispatchEvent(new MouseEvent('mousedown'));b.dispatchEvent(new MouseEvent('mouseup'))})(document.querySelector('#buttons button'));1`);
  check('all players READY skips the discussion', await waitFor(async () => (await ev('__console.instance.phase')) === 'vote', 2000));
  await sleep(300);
  // Everyone else votes the Faker; the Faker votes someone innocent.
  const innocent = Object.keys(ids).find(n => n !== fakerName && n !== 'Keyboard');
  const voteFor = n => (n === fakerName ? innocent : fakerName);
  A.send({ t: 'button', button: 'p:' + ids.Alice, down: true }); await sleep(150);
  check('a self-vote is refused', !(await ev(`__console.instance.votes.has("${ids.Alice}")`)));
  A.send({ t: 'button', button: 'p:' + ids[voteFor('Alice')], down: true });
  C.send({ t: 'button', button: 'p:' + ids[voteFor('Cara')], down: true });
  await pv(`(b=>{b.dispatchEvent(new MouseEvent('mousedown'));b.dispatchEvent(new MouseEvent('mouseup'))})([...document.querySelectorAll('#buttons button')].find(b=>b.textContent===${JSON.stringify(voteFor('Real'))}));1`);
  check('when everyone has voted, the verdict shows', await waitFor(async () => (await ev('__console.instance.phase')) === 'verdict', 2000));
  const scores = await ev('Object.fromEntries([...__console.players.values()].filter(p=>p.id!=="local").map(p=>[p.name,p.game.score]))');
  check('majority on the Faker catches them: each hunter +200, Faker 0',
    Object.entries(scores).every(([n, s]) => s === (n === fakerName ? 0 : 200)), JSON.stringify(scores));
  await ev('__console.menu()'); await sleep(400);
  check('leaving the game clears the private card on the phone', (await realCard()) === '');

  // ---- Tall Tales: typed answers from the phone (config.entry), stacked answer buttons, scoring ----
  await ev('__console.load("tall-tales")'); await sleep(400);
  A.send({ t: 'button', button: 'start', down: true }); await sleep(400);
  check('Tall Tales opens with a question about each player, with the text field', (await ev('__console.instance.phase')) === 'intake'
    && await waitFor(async () => (await realCard()) === (await ev(`__console.instance.asked.get("${ids.Real}").you`)), 3000)
    && await waitFor(async () => await pv('!document.getElementById("entry").classList.contains("hidden")'), 3000));
  A.send({ t: 'text', text: 'a goat named Steve' }); C.send({ t: 'text', text: 'tap dancing' }); await sleep(200);
  await pv(`(()=>{const f=document.getElementById('entryText');f.value='the moon landing';document.getElementById('entry').requestSubmit();return 1})()`);
  check('when everyone has answered, the rounds start: facts first, a round about each player, the final last',
    await waitFor(async () => (await ev('__console.instance.phase')) === 'intro', 3000)
    && (await ev('__console.instance.plan.map(r=>r.kind).join()')) === 'fact,about,fact,about,fact,about,final'
    && (await ev(`__console.instance.answers.get("${ids.Real}")`)) === 'the moon landing', await ev('__console.instance.plan.map(r=>r.kind).join()'));
  check('Tall Tales round 1 shows the fact on every phone card', (await ev('__console.instance.phase')) === 'intro'
    && await waitFor(async () => (await realCard()) === (await ev('__console.instance.fact.q')), 3000));
  const truth = await ev('__console.instance.fact.a');
  await ev('__console.instance.advance()'); await sleep(400);
  check('write phase shows the text field on the real phone', (await ev('__console.instance.phase')) === 'write'
    && await waitFor(async () => await pv('!document.getElementById("entry").classList.contains("hidden")'), 3000));
  A.send({ t: 'text', text: '  ' + truth.toUpperCase() + '! ' }); await sleep(300);
  check('typing the real answer is refused', !(await ev(`__console.instance.lies.has("${ids.Alice}")`)) && A.got.some(m => m.t === 'feedback' && m.tone === 'bad'));
  A.send({ t: 'text', text: 'zorblax the third' });
  C.send({ t: 'text', text: 'quintuple fondue' }); await sleep(300);
  await pv(`(()=>{const f=document.getElementById('entryText');f.value='  purple   wallaby ';document.getElementById('entry').requestSubmit();return 1})()`);
  check('when everyone has sent a lie, the answers go out as stacked buttons', await waitFor(async () => (await ev('__console.instance.phase')) === 'choose', 3000)
    && (await ev('__console.instance.lies.get("' + ids.Real + '")')) === 'purple wallaby');
  const labels = () => pv('[...document.querySelectorAll("#buttons button")].map(b=>b.textContent)');
  await waitFor(async () => (await labels()).length > 0, 3000);
  const choiceLabels = await labels();
  check('the real phone lists every answer, truth included', choiceLabels.length === (await ev('__console.instance.choices.length')) && choiceLabels.includes(truth.toUpperCase())
    && choiceLabels.includes('ZORBLAX THE THIRD') && (await pv('document.getElementById("buttons").classList.contains("stack")')), choiceLabels.join(' / '));
  const idx = text => ev(`__console.instance.choices.findIndex(c=>c.text.toUpperCase()===${JSON.stringify(text.toUpperCase())})`);
  A.send({ t: 'button', button: 'c:' + await idx('zorblax the third'), down: true }); await sleep(200);
  check('picking your own lie is refused', !(await ev(`__console.instance.picks.has("${ids.Alice}")`)));
  A.send({ t: 'button', button: 'c:' + await idx(truth), down: true });
  C.send({ t: 'button', button: 'c:' + await idx('zorblax the third'), down: true });
  await pv(`(b=>{b.dispatchEvent(new MouseEvent('mousedown'));b.dispatchEvent(new MouseEvent('mouseup'))})([...document.querySelectorAll('#buttons button')].find(b=>b.textContent===${JSON.stringify(truth.toUpperCase())}));1`);
  check('when everyone has picked, the reveal starts', await waitFor(async () => (await ev('__console.instance.phase')) === 'reveal', 2000));
  for (let i = 0; i < 6 && (await ev('__console.instance.phase')) === 'reveal'; i++) { await ev('__console.instance.advance()'); await sleep(100); }
  const tt = await ev('Object.fromEntries([...__console.players.values()].filter(p=>p.id!=="local").map(p=>[p.name,p.game.score]))');
  check('finding the truth +500, fooling a friend +250', (await ev('__console.instance.phase')) === 'scores' && tt.Alice === 750 && tt.Cara === 0 && tt.Real === 500, JSON.stringify(tt));
  check('the reveal hides the text field again', await waitFor(async () => await pv('document.getElementById("entry").classList.contains("hidden")'), 2000));
  await ev('__console.menu()'); await sleep(300);

  // ---- Wisecracks: several prompts per phone, head-to-head votes, the Hat Trick ----
  await ev('__console.load("wisecracks")'); await sleep(400);
  A.send({ t: 'button', button: 'start', down: true }); await sleep(300);
  await ev('__console.instance.advance()'); await sleep(300);
  const W = () => ev('__console.instance.phase');
  const wm = await ev('__console.instance.matches.map(m=>({ids:m.ids,prompt:m.prompt}))');
  check('Wisecracks: 3 players get 3 matchups, two prompts each', (await W()) === 'write' && wm.length === 3
    && Object.values(ids).filter(id => id !== 'local').every(id => wm.filter(m => m.ids.includes(id)).length === 2));
  const firstOf = id => wm.find(m => m.ids.includes(id)).prompt;
  check('the real phone shows its first prompt with the text field', await waitFor(async () => (await realCard()) === firstOf(ids.Real), 3000)
    && await pv('!document.getElementById("entry").classList.contains("hidden")'));
  const submit = text => pv(`(()=>{const f=document.getElementById('entryText');f.value=${JSON.stringify(text)};document.getElementById('entry').requestSubmit();return 1})()`);
  await submit('a very polite llama');
  const secondReal = wm.filter(m => m.ids.includes(ids.Real))[1].prompt;
  check('after an answer the real phone moves to its second prompt with an empty field', await waitFor(async () => (await realCard()) === secondReal, 3000)
    && (await pv('document.getElementById("entryText").value')) === '');
  await submit('soup');
  for (const [n, c] of [['Alice', A], ['Cara', C]]) { c.send({ t: 'text', text: `${n} one` }); c.send({ t: 'text', text: n === 'Alice' ? 'soup' : `${n} two` }); }
  check('when every prompt has two answers, the first matchup goes to a vote', await waitFor(async () => (await W()) === 'vote' || (await W()) === 'result', 3000));
  // Play out round 1: the voter in each matchup picks the first answer.
  const conn = { [ids.Alice]: A, [ids.Cara]: C };
  for (let k = 0; k < 3; k++) {
    await waitFor(async () => ['vote', 'result'].includes(await W()), 2000);
    if ((await W()) === 'vote' && k === 1) {
      // the host clicks the left answer on the laptop: it is hidden and loses by forfeit; a second click brings it back
      const card = await ev('(h=>({x:h.x+h.w/2,y:h.y+h.h/2}))(__console.instance.hits.find(h=>h.side===0))');
      const click = () => ev(`(c=>{for(const t of ['mousemove','mousedown'])c.dispatchEvent(new MouseEvent(t,{clientX:${card.x},clientY:${card.y},bubbles:true}));1})(document.querySelector('canvas'))`);
      await click(); await sleep(150);
      const hid = await ev('(m=>({phase:__console.instance.phase,res:m.res,hidden:m.hidden}))(__console.instance.matches[__console.instance.mi])');
      await click(); await sleep(150);
      const back = await ev('(m=>({res:m.res,paid:m.paid}))(__console.instance.matches[__console.instance.mi])');
      check('the host clicks an answer to hide it: it loses by forfeit, and a second click brings it back',
        hid.phase === 'result' && hid.hidden[0] && hid.res.kind === 'forfeit' && hid.res.win === 1 && back.res.kind === 'vote' && back.paid.every(n => n === 0),
        JSON.stringify({ hid, back }));
    } else if ((await W()) === 'vote') {
      const m = await ev('(m=>({ids:m.ids,answers:m.answers}))(__console.instance.matches[__console.instance.mi])');
      const voter = Object.values(ids).find(id => id !== 'local' && !m.ids.includes(id));
      if (k === 0) {
        const realIsAuthor = m.ids.includes(ids.Real);
        check('an author\'s phone waits during their matchup, a voter\'s phone shows both answers',
          await waitFor(async () => realIsAuthor ? await pv('document.getElementById("ctrl").classList.contains("waiting")')
            : (await pv('[...document.querySelectorAll("#buttons button")].map(b=>b.textContent).join("|")')) === m.answers.join('|'), 3000));
      }
      if (conn[voter]) { conn[m.ids[0]]?.send({ t: 'button', button: 'v:0', down: true }); conn[voter].send({ t: 'button', button: 'v:0', down: true }); }
      else await pv(`(b=>{b.dispatchEvent(new MouseEvent('mousedown'));b.dispatchEvent(new MouseEvent('mouseup'))})(document.querySelectorAll('#buttons button')[0]);1`);
      await waitFor(async () => (await W()) === 'result', 2000);
    }
    const res = await ev('(m=>m.res)(__console.instance.matches[__console.instance.mi])');
    if (k === 0) check('one vote and the win: +200 for the winner, an author cannot vote on their own matchup', res.win === 0 && res.pts[0] === 200 && res.pts[1] === 0 && res.n[0] === 1, JSON.stringify(res));
    await ev('__console.instance.advance()'); await sleep(150);
  }
  check('after the matchups, the scores show', (await W()) === 'scores');
  const wscore = () => ev('Object.fromEntries([...__console.players.values()].filter(p=>p.id!=="local").map(p=>[p.name,__console.instance.scoreOf(p.id)]))');
  const r1 = JSON.stringify(await wscore());
  for (let i = 0; i < 12 && (await W()) !== 'trickWrite'; i++) { await ev('__console.instance.advance()'); await sleep(100); } // round 2 with nobody answering
  check('a round nobody answers scores nothing, then the Hat Trick starts', (await W()) === 'trickWrite' && JSON.stringify(await wscore()) === r1, r1);
  for (const [n, c] of [['Alice', A], ['Cara', C]]) for (const k of [1, 2, 3]) c.send({ t: 'text', text: `${n} trick ${k}` });
  for (const k of [1, 2, 3]) { await submit(`real trick ${k}`); await sleep(150); }
  check('three answers each start the Hat Trick vote', await waitFor(async () => (await W()) === 'trickVote', 3000)
    && (await ev(`__console.instance.trick.answers.get("${ids.Real}").join()`)) === 'real trick 1,real trick 2,real trick 3');
  const entry = id => ev(`__console.instance.trick.entries.indexOf("${id}")`);
  const before = await wscore();
  A.send({ t: 'button', button: 't:' + await entry(ids.Alice), down: true }); await sleep(150);
  check('a Hat Trick vote for your own entry is refused', !(await ev(`__console.instance.trick.votes.has("${ids.Alice}")`)));
  for (let k = 0; k < 4; k++) A.send({ t: 'button', button: 't:' + await entry(ids.Cara), down: true }); // the 4th is one too many
  for (let k = 0; k < 3; k++) C.send({ t: 'button', button: 't:' + await entry(ids.Real), down: true });
  const realBtn = await entry(ids.Alice);
  for (let k = 0; k < 3; k++) { await pv(`(b=>{b.dispatchEvent(new MouseEvent('mousedown'));b.dispatchEvent(new MouseEvent('mouseup'))})(document.querySelectorAll('#buttons button')[${realBtn}]);1`); await sleep(120); }
  check('when every vote is in, the entries are unmasked', await waitFor(async () => (await W()) === 'trickReveal', 3000));
  for (let i = 0; i < 6 && (await W()) === 'trickReveal'; i++) { await ev('__console.instance.advance()'); await sleep(100); }
  const after = await wscore();
  check('each Hat Trick vote is worth 200, capped at 3 votes per voter, then the final scores', (await W()) === 'final'
    && ['Alice', 'Cara', 'Real'].every(n => after[n] - before[n] === 600), JSON.stringify({ before, after }));
  await ev('__console.menu()'); await sleep(300);

  // ---- Crossed Wires: one phone gets a different question, nobody is told, everyone votes ----
  await ev('__console.load("crossed-wires")'); await sleep(400);
  A.send({ t: 'button', button: 'start', down: true }); await sleep(300);
  await ev('__console.instance.advance()'); await sleep(300);
  const X = () => ev('__console.instance.phase');
  const xr = () => ev('(c=>({odd:c.odd,q:c.pair.q,oddQ:c.pair.odd,res:c.res,paid:Object.fromEntries(c.paid)}))(__console.instance.cur)');
  const xscore = () => ev('Object.fromEntries([...__console.players.values()].filter(p=>p.id!=="local").map(p=>[p.name,__console.instance.scoreOf(p.id)]))');
  const tapLabel = label => pv(`(b=>{b.dispatchEvent(new MouseEvent('mousedown'));b.dispatchEvent(new MouseEvent('mouseup'));return 1})([...document.querySelectorAll('#buttons button')].find(b=>b.textContent===${JSON.stringify(label)}))`);
  const xconn = { [ids.Alice]: A, [ids.Cara]: C };
  let x = await xr();
  check('Crossed Wires: everyone answers a question, and the real phone shows its own one with the text field',
    (await X()) === 'write' && await waitFor(async () => (await realCard()) === (x.odd === ids.Real ? x.oddQ : x.q), 3000)
    && await pv('!document.getElementById("entry").classList.contains("hidden")'), JSON.stringify(x));
  A.send({ t: 'text', text: 'sandwiches' }); C.send({ t: 'text', text: 'a blanket' }); await submit('lemonade');
  check('when every answer is in, the answers go up one by one, then the talk starts', await waitFor(async () => (await X()) === 'reveal', 3000)
    && await waitFor(async () => (await X()) === 'discuss', 8000));
  A.send({ t: 'button', button: 'ready', down: true }); C.send({ t: 'button', button: 'ready', down: true }); await tapLabel('READY TO VOTE');
  check('everyone tapping READY starts the vote, with every name and IT WAS ME! on the phone', await waitFor(async () => (await X()) === 'vote', 3000)
    && await waitFor(async () => (await pv('[...document.querySelectorAll("#buttons button")].map(b=>b.textContent).sort().join("|")')) === 'Alice|Cara|IT WAS ME!|Real', 3000),
    await pv('[...document.querySelectorAll("#buttons button")].map(b=>b.textContent).join("|")'));
  // the odd one claims it, everyone else accuses them
  const xvote = async (id, target) => { if (xconn[id]) xconn[id].send({ t: 'button', button: target === 'me' ? 'claim' : 'v:' + target, down: true }); else await tapLabel(target === 'me' ? 'IT WAS ME!' : Object.keys(ids).find(n => ids[n] === target)); };
  const before1 = await xscore();
  for (const id of [ids.Alice, ids.Cara, ids.Real]) await xvote(id, id === x.odd ? 'me' : x.odd);
  check('when every vote is in, the unmask starts', await waitFor(async () => (await X()) === 'unmask', 3000));
  await ev('__console.instance.advance()'); await sleep(200); // the stamp lands
  x = await xr(); const after1 = await xscore();
  const oddName = Object.keys(ids).find(n => ids[n] === x.odd);
  check('caught: each catcher +100, and the odd one +200 for "It was me!"', x.res.kind === 'caught'
    && Object.keys(after1).every(n => after1[n] - before1[n] === (n === oddName ? 200 : 100)), JSON.stringify({ x, after1 }));
  check('the phones learn the truth at the unmask', await waitFor(async () => (await pv('document.querySelector("#card .cx")?.textContent || ""')).includes(x.oddQ), 3000));
  // round 2: the host hides the odd one's answer, so the round doesn't count; showing it again scores it
  await ev('__console.instance.advance()'); await sleep(150); // scores
  await ev('__console.instance.advance()'); await sleep(150); // intro
  await ev('__console.instance.advance()'); await sleep(150); // write
  for (const c of [A, C]) c.send({ t: 'text', text: 'pizza' }); await submit('pasta');
  await waitFor(async () => (await X()) === 'reveal', 3000); await ev('__console.instance.advance()'); await sleep(200);
  x = await xr();
  const card2 = await ev(`(h=>h&&({x:h.x+h.w/2,y:h.y+h.h/2}))(__console.instance.hits.find(h=>h.id==="${x.odd}"))`);
  const click2 = () => ev(`(c=>{for(const t of ['mousemove','mousedown'])c.dispatchEvent(new MouseEvent(t,{clientX:${card2?.x},clientY:${card2?.y},bubbles:true}));1})(document.querySelector('canvas'))`);
  await click2(); await sleep(150);
  const hid2 = await ev(`__console.instance.cur.hidden.has("${x.odd}")`);
  const before2 = await xscore();
  await ev('__console.instance.advance()'); await sleep(150); // discuss -> vote
  for (const id of [ids.Alice, ids.Cara, ids.Real]) if (id !== x.odd) await xvote(id, x.odd);
  await sleep(150); await ev('__console.instance.advance()'); await sleep(100); // vote -> unmask
  await ev('__console.instance.advance()'); await sleep(200); // the stamp
  const void2 = await xr(), mid2 = await xscore();
  await click2(); await sleep(200);
  const back2 = await xr();
  check('the host clicks the odd answer to hide it: the round is void; a second click brings it back and scores it',
    !!card2 && hid2 && void2.res.kind === 'void' && JSON.stringify(mid2) === JSON.stringify(before2) && back2.res.kind !== 'void', JSON.stringify({ card2, hid2, void2: void2.res, back2: back2.res }));
  // the last three rounds with nobody answering: each goes straight to a void unmask, then the final scores
  for (let i = 0; i < 30 && (await X()) !== 'final'; i++) { await ev('__console.instance.advance()'); await sleep(80); }
  check('five rounds, then the final scores', (await X()) === 'final' && (await ev('__console.instance.round')) === 5);
  const oddTurns = await ev('[...__console.instance.turns.values()].reduce((a,b)=>a+b,0)');
  check('every round dealt one odd question', oddTurns === 5, String(oddTurns));
  await ev('__console.menu()'); await sleep(300);

  // ---- laptop controls ----
  const key = (code, up = true) => ev(`dispatchEvent(new KeyboardEvent('keydown',{code:'${code}'}));${up ? `dispatchEvent(new KeyboardEvent('keyup',{code:'${code}'}));` : ''}1`);
  await key('Escape'); await sleep(200);
  check('Esc returns to the menu', (await ev('__console.game')) === null && (await ev('!document.getElementById("menu").classList.contains("hidden")')));
  await key('Digit1');
  check('number key 1 opens the first game', await waitFor(async () => (await ev('__console.game')) === 'orb-smash'));
  await sleep(100); await key('Space'); await sleep(200);
  check('Space starts Orb Smash', (await ev('__console.instance.state')) === 'countdown');
  await ev('__console.menu()'); await sleep(200);
  await ev(`document.querySelector('.card[data-id="star-roll"]').click();1`);
  check('clicking a menu card opens it', await waitFor(async () => (await ev('__console.game')) === 'star-roll'));
  await key('ArrowRight', false); await sleep(100);
  const lx0 = await ev('__console.players.get("local").game.x'); await sleep(500);
  const lx1 = await ev('__console.players.get("local").game.x'); await ev(`dispatchEvent(new KeyboardEvent('keyup',{code:'ArrowRight'}));1`);
  check('arrow keys tilt on the laptop', lx1 > lx0 + 20, `${Math.round(lx0)} -> ${Math.round(lx1)}`);

  await ev('__console.menu()'); await sleep(300);
  check('back to the menu resets the phone layout', A.configs().at(-1) === null && (await pv('document.getElementById("title").textContent')) === 'Main menu');

  // ---- eight seats ----
  const phonesOnScreen = () => ev('[...__console.players.keys()].filter(id => id !== "local").length');
  let fill = 0;
  while ((await phonesOnScreen()) < 8 && fill < 12) await postInput({ pid: `seat${fill++}`, name: `Seat${fill}`, cv: -1, msgs: [] });
  await sleep(200);
  const over = await postInput({ pid: 'seatOver', name: 'Over', cv: -1, msgs: [] });
  const W9 = phone('seatOverWs', 'OverWs'); await W9.open.catch(() => {}); await sleep(300);
  check('eight phones get a seat; a ninth is turned away over HTTP and WebSocket',
    (await phonesOnScreen()) === 8 && over.error === 'full' && over.max === 8 && W9.got.some(m => m.t === 'full' && m.max === 8), JSON.stringify(over));
  check('the lobby shows all eight seats', (await ev('document.querySelectorAll("#roster .slot:not(.open)").length')) === 8 && (await ev('document.getElementById("count").textContent')) === '8 of 8 joined');

  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('ERROR', e); process.exit(1); });
