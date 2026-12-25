// The menus: title, track and team choice, pause, results, Grand Prix standings and online rooms.
// Plain HTML over the 3D view; every button carries data-act and the game's `act` answers it.
import { css, fmt, nth } from './hud.js';
import { LAPS, MAX } from './net.js';
import { TEAMS } from './teams.js';
import { TRACKS } from './track.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const btn = (act, text, cls = '', more = '') => `<button class="${cls}" data-act="${act}" ${more}>${text}</button>`;
export const POINTS = [10, 8, 6, 5, 4, 3, 2, 1];

export class UI {
  constructor(game) {
    this.game = game; this.el = $('screen'); this.name = '';
    const go = (e) => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) { game.sound(b.dataset.act === 'back' ? 'back' : 'click'); game.act(b.dataset.act, b.dataset.v); } };
    this.el.addEventListener('click', go);
    this.el.addEventListener('input', (e) => { if (e.target.id === 'pname') game.setName(e.target.value); });
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'pcode') game.act('join'); });
  }

  show(name, html, cls = '') { this.name = name; this.el.className = 'screen ' + cls; this.el.hidden = !name; if (name) { const f = document.activeElement?.id; this.el.innerHTML = html; const k = f && $(f); if (k && this.el.contains(k)) { k.focus(); k.setSelectionRange?.(99, 99); } } else this.el.innerHTML = ''; }
  hide() { this.show('', ''); }

  loading(text, part) { $('loading').hidden = text === null; if (text !== null) { $('note').textContent = text; $('bar').style.width = Math.round(part * 100) + '%'; } }

  settings() { const g = this.game; return btn('quality', `Graphics: ${g.quality.name}`) + btn('sound', `Sound: ${g.audio.on ? 'on' : 'off'}`); }

  title() {
    this.show('title', `<h1><small>Need for Speed:</small><s>Tokyo</s><br>Aether Drift</h1>
      <p class="tag">It's time for planeswalkers to learn how to drive a stick, and the importance of family.</p>
      <div class="col">${btn('gp', '<b>Grand Prix</b><span>Six legs across three planes for the Aetherspark</span>', 'big go')}${btn('quick', '<b>Quick race</b><span>Any track, three laps, seven rivals</span>', 'big')}${btn('mp', '<b>Multiplayer</b><span>Race your friends online, with or without bots</span>', 'big')}</div>
      <div><div class="row">${this.settings()}</div><p class="dim">W A S D or arrows to drive, Space to drift, Shift to boost, C camera, L graphics, M sound. A gamepad works too.</p></div>`, 'side');
  }

  tracks(sel) {
    const d = TRACKS[sel];
    this.show('tracks', `<h2>Choose a track</h2><div class="cards">${TRACKS.map((t, i) => `<button class="card ${i === sel ? 'on' : ''}" data-act="track" data-v="${i}"><img src="images/track${i}.webp" alt="" loading="lazy"><b>${i + 1}. ${esc(t.name)}</b><span>${esc(t.plane)}</span></button>`).join('')}</div>
      <p class="blurb">${esc(d.blurb)}</p><div class="row">${btn('teams', 'Choose a team', 'go')}${btn('laps', `Laps: ${this.game.laps}`)}${btn('back', 'Back')}</div>`, 'solid');
  }

  teams(sel, taken = []) {
    const t = TEAMS[sel], bar = (n, v) => `<div class="stat"><span>${n}</span><i style="--w:${Math.round((v - 0.88) / 0.22 * 100)}%"></i></div>`;
    this.show('teams', `<h2>${this.game.mode === 'gp' ? 'Grand Prix: choose' : 'Choose'} your team</h2><div class="teams">${TEAMS.map((x, i) => `<button data-act="team" data-v="${i}" class="${i === sel ? 'on' : ''}" style="--c:${css(x.glow)}">${esc(x.name)}</button>`).join('')}</div>
      <div class="about"><h3>${esc(t.name)}</h3><p class="dim">From ${esc(t.home)}. ${esc(t.desc)}</p>${bar('Top speed', t.speed)}${bar('Acceleration', t.accel)}${bar('Grip', t.grip)}</div>
      <div class="row">${btn('race', 'Race', 'go')}${btn('back', 'Back')}</div>`, 'side');
    void taken;
  }

  pause() {
    const net = this.game.mode === 'net';
    this.show('pause', `<h2>${net ? 'Menu' : 'Paused'}</h2>${net ? '<p class="dim">The race goes on for everyone.</p>' : ''}<div class="col">${btn('resume', 'Resume', 'go')}${net ? '' : btn('restart', this.game.mode === 'gp' ? 'Restart this leg' : 'Restart')}${this.settings()}${btn('quit', net ? 'Leave the room' : 'Quit to the menu')}</div>`, 'mid');
  }

  results(list, me) {
    const g = this.game, gp = g.mode === 'gp', net = g.mode === 'net', mine = list.find((r) => r.slot === me);
    const rows = list.map((r) => `<tr class="${r.slot === me ? 'me' : ''}"><td>${r.place}</td><td><i style="--c:${css(TEAMS[r.team].glow)}"></i>${esc(r.driver ? r.driver : TEAMS[r.team].name)}</td><td>${fmt(r.time)}</td><td>${fmt(r.best)}</td>${gp ? `<td>+${POINTS[r.place - 1] || 0}</td>` : ''}</tr>`).join('');
    const next = gp ? btn('standings', 'Standings', 'go') : net ? (g.net.isHost ? btn('room', 'Back to the room', 'go') : '<p class="dim">Waiting for the host to open the room again.</p>') + btn('quit', 'Leave') : btn('restart', 'Race again', 'go') + btn('quit', 'Menu');
    this.show('results', `<h2>${mine ? nth(mine.place) + ' place' : 'Results'}</h2><p class="dim">${esc(TRACKS[g.world.track.index].name)}</p><table><tr><th></th><th>${net ? 'Racer' : 'Team'}</th><th>Time</th><th>Best lap</th>${gp ? '<th>Points</th>' : ''}</tr>${rows}</table><div class="row">${next}</div>`, 'mid');
  }

  standings(gp, team) {
    const order = TEAMS.map((t, i) => ({ t, i, p: gp.points[i] })).sort((a, b) => b.p - a.p || (gp.wins[b.i] || 0) - (gp.wins[a.i] || 0)), over = gp.leg >= TRACKS.length - 1, place = order.findIndex((o) => o.i === team) + 1;
    const head = over ? (place === 1 ? 'You win the Aetherspark!' : `Grand Prix over: ${nth(place)}`) : `After leg ${gp.leg + 1} of ${TRACKS.length}`, nx = TRACKS[gp.leg + 1];
    this.show('standings', `<h2>${head}</h2><table><tr><th></th><th>Team</th><th>Points</th></tr>${order.map((o, k) => `<tr class="${o.i === team ? 'me' : ''}"><td>${k + 1}</td><td><i style="--c:${css(o.t.glow)}"></i>${esc(o.t.name)}</td><td>${o.p}</td></tr>`).join('')}</table>
      ${over ? '' : `<div class="next"><img src="images/track${gp.leg + 1}.webp" alt=""><div><b>${esc(nx.name)}</b><p class="dim">${esc(nx.leg)}. ${esc(nx.blurb)}</p></div></div>`}<div class="row">${over ? btn('quit', 'Menu', 'go') : btn('leg', 'Next leg', 'go') + btn('quit', 'Leave the Grand Prix')}</div>`, 'mid');
  }

  mp(code, msg = '') {
    const g = this.game, old = $('pcode')?.value;
    this.show('mp', `<h2>Multiplayer</h2><p class="dim">Up to ${MAX} racers. One of you hosts a room, the others join with its code. Bots can fill the free places.</p>
      <label>Your name<input id="pname" maxlength="16" autocomplete="off" value="${esc(g.playerName)}"></label>
      <div class="two"><div><h3>Host a room</h3><p class="dim">You choose the track, the laps and the bots.</p>${btn('host', 'Host', 'go')}</div>
      <div><h3>Join a friend</h3><div class="row"><input id="pcode" maxlength="8" placeholder="Room code" autocomplete="off" value="${esc(old ?? code)}">${btn('join', 'Join', 'go')}</div></div></div>
      <p class="status" id="status">${esc(msg || g.net.status)}</p><div class="row">${btn('back', 'Back')}</div>`, 'solid');
  }

  status(s) { const e = $('status'); if (e) e.textContent = s; }

  lobby(net) {
    const me = net.players[net.id], taken = net.taken(), ids = Object.keys(net.players), d = TRACKS[net.track], bots = net.bots ? TEAMS.length - ids.length : 0;
    this.show('lobby', `<div class="head"><h2>Room ${esc(net.code)}</h2>${btn('copy', 'Copy the code')}</div><div class="two wide"><div><h3>Racers ${ids.length} of ${MAX}</h3><ul>${ids.map((id) => { const p = net.players[id]; return `<li><i style="--c:${css(TEAMS[p.team].glow)}"></i><b>${esc(p.name)}</b> ${esc(TEAMS[p.team].name)}${id === '1' ? ' (host)' : ''}${Number(id) === net.id ? ' - you' : ''}</li>`; }).join('')}${bots > 0 ? `<li class="dim">and ${bots} bot${bots > 1 ? 's' : ''}</li>` : ''}</ul></div>
      <div><h3>Your team</h3><div class="teams small">${TEAMS.map((x, i) => `<button data-act="pick" data-v="${i}" class="${me?.team === i ? 'on' : ''}" ${taken.includes(i) && me?.team !== i ? 'disabled' : ''} style="--c:${css(x.glow)}">${esc(x.name)}</button>`).join('')}</div></div></div>
      <div class="next"><img src="images/track${net.track}.webp" alt=""><div><b>${net.track + 1}. ${esc(d.name)}</b><p class="dim">${esc(d.plane)}. ${net.laps} lap${net.laps > 1 ? 's' : ''}, bots ${net.bots ? 'on' : 'off'}.</p>${net.isHost ? `<div class="row">${btn('ntrack', 'Previous track', '', 'data-v="-1"')}${btn('ntrack', 'Next track', '', 'data-v="1"')}${btn('nlaps', `Laps: ${net.laps}`)}${btn('nbots', `Bots: ${net.bots ? 'on' : 'off'}`)}</div>` : ''}</div></div>
      <p class="status" id="status">${esc(net.status)}</p><div class="row">${net.isHost ? btn('nstart', 'Start the race', 'go') : '<p class="dim">The host starts the race.</p>'}${btn('back', 'Leave the room')}</div>`, 'solid');
  }
}
export { LAPS };
