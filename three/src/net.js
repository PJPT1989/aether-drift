// Online races with friends. One player hosts a room and runs the race (bots, world events,
// results); the others join with its code. Browsers talk peer to peer over WebRTC, everyone to
// the host. To find each other they swap a few messages through a channel named after the room:
// the shop page's window.AetherSignal, or a BroadcastChannel between tabs of one browser.
import { STRIDE } from './car.js';
import { TEAMS } from './teams.js';
import { TRACKS } from './track.js';

const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] };
const CODE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', RATE = 1 / 20;
const PREFIX = '3';                    // rooms of this version, apart from the Godot game's
export const MAX = 8, LAPS = [1, 2, 3, 5];

function outer() { try { if (window.parent !== window && window.parent.location.href) return window.parent; } catch { /* another site's frame */ } return null; }
function param(name, own) {
  for (const w of own ? [window] : [window, outer()]) { try { const v = w && new URLSearchParams(w.location.search).get(name); if (v) return v; } catch { /* not ours */ } }
  return '';
}
export const testArgs = Object.fromEntries(param('aenet', true).split(',').filter(Boolean).map((a) => a.split('=')).map(([k, v]) => [k, v ?? '1']));
export const inviteCode = () => param('room').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);

/** The channel two browsers use to find each other; outgoing messages leave in batches five times a second. */
class Signal {
  constructor(room, heard) {
    const deliver = (m) => { try { for (const one of JSON.parse(m)) heard(JSON.parse(one)); } catch { /* not a message of ours */ } };
    const shop = outer()?.AetherSignal;
    if (shop && (!Object.keys(testArgs).length || testArgs.sig)) this.ch = shop.open(PREFIX + room, deliver);
    else { const bc = new BroadcastChannel('aether-room:' + PREFIX + room); bc.onmessage = (e) => deliver(e.data); this.ch = { send: (m) => bc.postMessage(m), close: () => bc.close(), ready: () => true }; }
    this.out = [];
    this.timer = setInterval(() => { if (this.out.length && this.ch.ready()) { this.ch.send(JSON.stringify(this.out)); this.out = []; } }, 200);
  }
  get ready() { return this.ch.ready(); }
  send(m) { this.out.push(JSON.stringify(m)); }
  close() { clearInterval(this.timer); this.ch.close(); }
}

export class Net {
  /** `on` hears: lobby, status, start(cfg), go, results(list), again, left(reason). */
  constructor(on) { this.on = on; this.role = ''; this.status = ''; this.reset(); }

  reset() { this.players = {}; this.conns = new Map(); this.track = this.track ?? 0; this.laps = this.laps ?? 3; this.bots = this.bots ?? true; this.inRace = false; this.race = null; this.loaded = new Set(); this.goWait = -1; this.joinWait = 0; this.sendT = 0; this.code = ''; }
  get isHost() { return this.role === 'host'; }
  say(s) { this.status = s; this.on.status(s); }

  // --- rooms ---------------------------------------------------------------------------

  host(name) {
    this.leave();
    this.role = 'host'; this.id = 1;
    this.code = testArgs.host && testArgs.host !== '1' ? testArgs.host : Array.from({ length: 5 }, () => CODE[Math.floor(Math.random() * CODE.length)]).join('');
    this.players = { 1: { name, team: 5 + Math.floor(Math.random() * 3) } };
    this.sig = new Signal(this.code, (m) => this.signal(m));
    this.beat();
    this.say('Room open. Share the code with your friends.');
    this.on.lobby();
  }

  join(code, name) {
    this.leave();
    code = code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    if (!code) return this.say('Type the room code first.');
    this.role = 'guest'; this.id = 2 + Math.floor(Math.random() * 2147483000); this.code = code; this.name = name;
    this.sig = new Signal(code, (m) => this.signal(m));
    this.joinWait = 20; this.helloT = 0;
    this.beat();
    this.say(`Looking for room ${code}...`);
  }

  leave() {
    this.sig?.close(); this.sig = null;
    clearInterval(this.timer);
    for (const c of this.conns.values()) { c.gone = true; c.pc.close(); }
    this.reset();
    this.role = '';
  }

  fail(reason) { if (!this.role) return; this.leave(); this.status = reason; this.on.left(reason); }

  beat() {      // waits that run whatever the page is showing
    this.timer = setInterval(() => {
      if (this.role === 'guest' && this.joinWait > 0) {
        this.joinWait -= 0.25; this.helloT -= 0.25;
        if (this.helloT <= 0 && this.sig.ready && !this.conns.has(1)) { this.helloT = 1; this.sig.send({ t: 'hello', f: this.id, o: 1 }); }
        if (this.joinWait <= 0) this.fail(this.conns.has(1) ? 'Found the room, but could not connect to the host. One of your networks blocks direct connections.' : `No room ${this.code} found. Check the code, and that the host is still in the room.`);
      }
      if (this.goWait > 0 && (this.goWait -= 0.25) <= 0) this.countdown();
      // a browser that vanished without a word closes its channels only after a long while
      for (const [id, c] of this.conns) if (c.open && performance.now() - c.heard > 12000) this.lost(id, c); else if (c.open) this.to(id, { t: 'ping' });
    }, 250);
  }

  // --- finding each other --------------------------------------------------------------

  async signal(m) {
    if (!this.role || m.f === this.id || m.o !== this.id) return;
    try {
      if (m.t === 'hello' && this.isHost) {
        const full = Object.keys(this.players).length >= MAX;
        if (this.inRace || full) return this.sig.send({ t: 'busy', f: 1, o: m.f, full });
        const old = this.conns.get(m.f);
        if (old && old.pc.connectionState !== 'failed') return;
        const c = this.connect(m.f);
        c.rel = c.pc.createDataChannel('r'); c.fast = c.pc.createDataChannel('u', { ordered: false, maxRetransmits: 0 });
        this.wire(m.f, c, c.rel); this.wire(m.f, c, c.fast);
        await c.pc.setLocalDescription(await c.pc.createOffer());
        this.sig.send({ t: 'sdp', f: 1, o: m.f, d: c.pc.localDescription });
      } else if (m.t === 'sdp') {
        let c = this.conns.get(m.f);
        if (!c) {
          if (this.isHost || m.f !== 1) return;
          c = this.connect(1);
          c.pc.ondatachannel = (e) => { c[e.channel.label === 'r' ? 'rel' : 'fast'] = e.channel; this.wire(1, c, e.channel); };
        }
        await c.pc.setRemoteDescription(m.d);
        for (const i of c.ice.splice(0)) await c.pc.addIceCandidate(i);
        if (m.d.type === 'offer') { await c.pc.setLocalDescription(await c.pc.createAnswer()); this.sig?.send({ t: 'sdp', f: this.id, o: m.f, d: c.pc.localDescription }); }
      } else if (m.t === 'ice') {
        const c = this.conns.get(m.f);
        if (!c) return;
        if (c.pc.remoteDescription) await c.pc.addIceCandidate(m.c); else c.ice.push(m.c);
      } else if (m.t === 'busy' && !this.isHost) this.fail(m.full ? 'That room is full.' : 'A race is already running in that room. Try again after it.');
    } catch (e) { console.warn('signalling', e.message); }
  }

  connect(id) {
    const c = { pc: new RTCPeerConnection(ICE), ice: [], open: false, heard: performance.now() };
    c.pc.onicecandidate = (e) => { if (e.candidate && this.sig) this.sig.send({ t: 'ice', f: this.id, o: id, c: e.candidate }); };
    c.pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(c.pc.connectionState)) this.lost(id, c); };
    this.conns.set(id, c);
    return c;
  }

  wire(id, c, ch) {
    ch.binaryType = 'arraybuffer';
    ch.onopen = () => {
      if (ch.label !== 'r') return;
      c.open = true; c.heard = performance.now();
      if (!this.isHost) { this.joinWait = 8; this.say('Connected, joining the room...'); this.to(1, { t: 'join', name: this.name }); }
    };
    ch.onclose = () => this.lost(id, c);
    ch.onmessage = (e) => { c.heard = performance.now(); if (typeof e.data === 'string') { let m; try { m = JSON.parse(e.data); } catch { return; } this.message(id, m); } else this.state(id, new Float32Array(e.data)); };
  }

  lost(id, c) {
    if (c.gone || this.conns.get(id) !== c) return;
    c.gone = true; c.pc.close();
    this.conns.delete(id);
    if (!this.isHost) return this.fail('The host left the room.');
    if (!this.players[id]) return;
    const who = this.players[id].name;
    delete this.players[id];
    this.loaded.delete(id);
    this.race?.peerLeft(id);
    if (this.race) this.on.note(`${who} left the race`);
    if (this.goWait > 0) this.mark(1);
    this.push();
  }

  to(id, m) { const c = this.conns.get(id); if (c?.rel?.readyState === 'open') c.rel.send(JSON.stringify(m)); }
  all(m) { for (const id of this.conns.keys()) if (this.players[id]) this.to(id, m); }

  // --- the room ------------------------------------------------------------------------

  push() { if (this.isHost) { this.all({ t: 'lobby', players: this.players, track: this.track, laps: this.laps, bots: this.bots }); this.on.lobby(); } }
  set(k, v) { if (this.isHost) { this[k] = v; this.push(); } }
  taken() { return Object.values(this.players).map((p) => p.team); }
  pick(team) { if (this.isHost) this.give(1, team); else this.to(1, { t: 'team', team }); }
  give(id, team) { if (this.players[id] && TEAMS[team] && !this.taken().includes(team)) { this.players[id].team = team; this.push(); } }

  message(id, m) {
    if (this.isHost) {
      if (m.t === 'join') {
        if (this.inRace) return this.to(id, { t: 'kick', why: 'A race is already running in that room. Try again after it.' });
        const name = String(m.name || 'Racer').slice(0, 16), free = TEAMS.findIndex((_, i) => !this.taken().includes(i));
        this.players[id] ||= { team: Math.max(0, free) };
        this.players[id].name = name;
        this.push();
      } else if (m.t === 'team') this.give(id, m.team);
      else if (m.t === 'loaded') this.mark(id);
      return;
    }
    if (m.t === 'lobby') {
      this.joinWait = 0;
      Object.assign(this, { players: m.players, track: Math.min(TRACKS.length - 1, Math.max(0, m.track | 0)), laps: m.laps, bots: m.bots });
      this.status = `In room ${this.code}.`;
      this.on.lobby();
    } else if (m.t === 'kick') this.fail(m.why);
    else if (m.t === 'start') { this.inRace = true; this.on.start(m.cfg); } else if (m.t === 'go') this.on.go();
    else if (m.t === 'event') this.race?.hazards.start(m.kind, m.s0, m.seed);
    else if (m.t === 'strike') { const c = this.race?.cars[m.slot]; if (c) this.race.hazards.strike(c); } else if (m.t === 'results') { this.inRace = false; this.race?.finish(m.list); } else if (m.t === 'again') { this.inRace = false; this.race = null; this.on.again(); }
  }

  // --- a race --------------------------------------------------------------------------

  startRace() {
    if (!this.isHost || this.inRace) return;
    const grid = Object.entries(this.players).map(([id, p]) => ({ team: p.team, peer: Number(id), name: p.name }));
    if (this.bots) TEAMS.forEach((_, i) => { if (!this.taken().includes(i)) grid.push({ team: i, peer: 0, name: '' }); });
    for (let i = grid.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [grid[i], grid[j]] = [grid[j], grid[i]]; }
    const cfg = { track: this.track, laps: this.laps, grid };
    this.inRace = true; this.loaded = new Set(); this.goWait = 40;
    this.all({ t: 'start', cfg });
    this.on.start(cfg);
  }

  /** This computer has built the race. */
  ready(race) { this.race = race; if (this.isHost) this.mark(1); else this.to(1, { t: 'loaded' }); }
  mark(id) { this.loaded.add(id); if (this.goWait > 0 && Object.keys(this.players).every((p) => this.loaded.has(Number(p)))) this.countdown(); }
  countdown() { this.goWait = -1; this.all({ t: 'go' }); this.on.go(); }

  /** What the race tells the others, on the host. */
  relay(name, d) {
    if (!this.isHost) return;
    if (name === 'event') this.all({ t: 'event', ...d });
    if (name === 'strike') this.all({ t: 'strike', slot: d });
    if (name === 'results') { this.inRace = false; this.all({ t: 'results', list: d }); }
  }

  backToRoom() { if (!this.isHost) return; this.inRace = false; this.race = null; this.all({ t: 'again' }); this.on.again(); this.push(); }

  /** Every physics step: this computer's cars go out twenty times a second. */
  tick(dt) {
    const r = this.race;
    if (!r || !this.role || (this.sendT -= dt) > 0) return;
    this.sendT = RATE;
    const cars = this.isHost ? r.cars : [r.player], a = new Float32Array(1 + cars.length * STRIDE);
    a[0] = this.seq = (this.seq || 0) + 1;
    cars.forEach((c, k) => c.netPack(a, 1 + k * STRIDE));
    for (const c of this.conns.values()) if (c.fast?.readyState === 'open' && c.fast.bufferedAmount < 60000) c.fast.send(a);
  }

  state(id, a) {
    const r = this.race, c = this.conns.get(id);
    if (!r || !c || a[0] <= (c.seq || 0) || a.some((x) => Number.isNaN(x))) return;      // late or broken
    c.seq = a[0];
    if (this.isHost) { const car = r.cars.find((q) => q.peer === id); if (car?.remote && a.length > STRIDE) car.netApply(a, 1); } else r.cars.forEach((car, k) => { if (car.remote && 1 + (k + 1) * STRIDE <= a.length) car.netApply(a, 1 + k * STRIDE); });
  }

  copyCode() {
    const w = outer() || window;
    if (w.navigator.clipboard) w.navigator.clipboard.writeText(this.code).then(() => this.say('Code copied. Send it to your friends.'), () => this.say(`Send your friends this code: ${this.code}`));
    else this.say(`Send your friends this code: ${this.code}`);
  }
}
