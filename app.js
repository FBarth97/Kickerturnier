/* Kickerliga – Oberfläche. Alle Daten bleiben im Speicher dieses Geräts (localStorage). */
(function () {
  'use strict';
  const K = window.KickerLogic;
  const KEY = 'kickerliga.v1';
  const META = 'kickerliga.meta';
  const APP_VERSION = '1.6.6';

  let db = load();
  const ui = { tab: 'spieltag', mdView: 'tische', planView: null, wizard: null, playerId: null, scope: null, historyId: null };

  // ---------- Speicher ----------
  // Zwei Betriebsarten:
  //  - Handy (GitHub Pages): Daten nur im Browser-Speicher, Abgleich per Export/Import.
  //  - PC (Docker): Daten zusätzlich in der Postgres-Datenbank des Containers (api/state).
  let serverMode = false, serverDown = false, saveTimer = null;
  function emptyDb() { return { version: 1, players: [], seasons: [], matchdays: [], activeMatchdayId: null, updatedAt: Date.now() }; }
  function load() {
    try { const s = localStorage.getItem(KEY); if (s) return JSON.parse(s); } catch (e) { /* leer starten */ }
    return emptyDb();
  }
  function save() {
    db.updatedAt = Date.now();
    try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { if (!serverMode) toast('Speichern fehlgeschlagen!'); }
    if (serverMode) { clearTimeout(saveTimer); saveTimer = setTimeout(pushServer, 250); }
  }
  async function pushServer() {
    try {
      const r = await fetch('api/state', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(db) });
      if (!r.ok) throw new Error(String(r.status));
      if (serverDown) { serverDown = false; toast('Wieder mit der PC-Datenbank verbunden'); render(); }
    } catch (e) {
      if (!serverDown) { serverDown = true; toast('PC-Datenbank nicht erreichbar, im Browser zwischengespeichert'); render(); }
      clearTimeout(saveTimer); saveTimer = setTimeout(pushServer, 5000);
    }
  }
  async function detectServer() {
    if (location.protocol === 'file:' || location.hostname.endsWith('github.io')) return;
    try {
      const ctrl = new AbortController();
      setTimeout(() => ctrl.abort(), 2500);
      const r = await fetch('api/state', { cache: 'no-store', signal: ctrl.signal });
      if (!r.ok) return;
      const s = await r.json();
      if (!s || s.version !== 1) return;
      serverMode = true;
      const serverEmpty = !s.players.length && !s.matchdays.length;
      const localHas = db.players.length || db.matchdays.length;
      if (serverEmpty && localHas && confirm('Die PC-Datenbank ist noch leer. Die Daten aus diesem Browser hineinkopieren?')) pushServer();
      else { db = s; try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { /* egal */ } }
      if (repairSnapshots()) save();
      render();
    } catch (e) { /* kein Server → Handy-Betrieb */ }
  }
  function meta() { try { return JSON.parse(localStorage.getItem(META)) || {}; } catch (e) { return {}; } }
  function setMeta(m) { try { localStorage.setItem(META, JSON.stringify(Object.assign(meta(), m))); } catch (e) { /* egal */ } }

  // ---------- Helfer ----------
  const $ = (s) => document.querySelector(s);
  const toTop = () => { const sc = document.getElementById('scroll'); if (sc) sc.scrollTop = 0; };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const today = () => new Date().toISOString().slice(0, 10);
  const fmtDate = (d) => { const [y, m, t] = String(d).split('-'); return t ? `${t}.${m}.${y}` : d; };
  const pct = (w, g) => (g ? Math.round((100 * w) / g) + ' %' : '–');
  const player = (id) => db.players.find((p) => p.id === id);
  const pname = (id) => (player(id) ? player(id).name : '?');
  const activeMd = () => db.matchdays.find((m) => m.id === db.activeMatchdayId) || null;
  const activeSeason = () => db.seasons.find((s) => !s.end) || null;
  // Neueste zuerst: nach Datum, bei gleichem Datum der zuletzt abgeschlossene oben
  const finishedMds = () => db.matchdays.filter((m) => m.finished)
    .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : (b.finishedAt || b.updatedAt || 0) - (a.finishedAt || a.updatedAt || 0)));
  const team = (md, no) => md.teams.find((t) => t.no === no);
  function teamPlayers(md, no) {
    const t = team(md, no);
    if (!t) return '';
    return t.joker ? `${esc(pname(t.players[0]))} + Joker` : t.players.map((p) => esc(pname(p))).join(' & ');
  }
  const tName = (no) => (no == null ? '?' : 'Team ' + no);
  const formatName = (f) => (f === 'A' ? 'Alle gegen alle' : 'Gruppen + Doppel-K.-o.');
  function srcText(s) {
    if (!s) return '?';
    if (s[0] === 'g') return `${s.slice(2)}. Gruppe ${s[1]}`;
    return (s[0] === 'W' ? 'Sieger' : 'Verlierer') + ' Spiel ' + s.slice(1);
  }
  function sideText(md, g, i) {
    const no = i === 1 ? g.t1 : g.t2;
    return no != null ? tName(no) : srcText(i === 1 ? g.srcA : g.srcB);
  }

  let toastTimer;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  // ---------- Rendern ----------
  function render() {
    const s = activeSeason();
    $('#season-label').textContent = (s ? s.name : 'keine aktive Saison') + (serverMode ? (serverDown ? ' · PC offline!' : ' · PC') : '');
    document.querySelectorAll('#tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.tab === ui.tab));
    $('#view').classList.toggle('wide', ui.tab === 'rangliste' || (ui.tab === 'spieltag' && ['baum', 'tische'].includes(ui.mdView) && !!activeMd()));
    $('#view').innerHTML = (VIEWS[ui.tab] || VIEWS.spieltag)();
    fitBracketText();
  }

  const VIEWS = {
    spieltag() {
      const md = activeMd();
      if (md) return viewMatchday(md);
      if (ui.wizard) return viewWizard();
      const last = finishedMds().slice(0, 3);
      return `
        <h2>Spieltag</h2>
        <div class="card stack">
          <p>Kein laufender Spieltag.</p>
          <button class="btn primary block" data-act="wStart">Neuen Spieltag starten</button>
        </div>
        ${last.length ? `<h3>Letzte Spieltage</h3><div class="card"><ul class="list">${last.map(mdListItem).join('')}</ul></div>` : ''}
        ${backupReminder()}`;
    },
    rangliste: viewRanking,
    mehr: () => (ui.historyId ? viewHistory(ui.historyId) : viewMore()),
  };

  function mdListItem(m) {
    const winners = m.placements ? m.teams.filter((t) => m.placements[t.no] === 1).map((t) => teamPlayers(m, t.no)).join('') : '';
    return `<li class="clickable" data-act="openHistory" data-id="${m.id}">
      <div class="grow"><b>${fmtDate(m.date)}</b> · ${formatName(m.format)} · ${m.teams.length} Teams
      <div class="small muted">Sieger: ${winners || '–'}</div></div><span class="muted">›</span></li>`;
  }

  function backupReminder() {
    if (serverMode) return '';
    const last = meta().lastExport || 0;
    const open = db.matchdays.filter((m) => m.finished && m.updatedAt > last).length;
    return open ? `<div class="note warn" style="margin-top:12px">${open} Spieltag(e) noch nicht gesichert. <button class="link" data-act="export">Jetzt exportieren</button></div>` : '';
  }

  // ---------- Spieltag-Assistent ----------
  function viewWizard() {
    const w = ui.wizard;
    const sel = w.selected;
    const nTeams = Math.ceil(sel.length / 2);
    if (w.step === 1) {
      const players = db.players.slice().sort((a, b) => a.name.localeCompare(b.name, 'de'));
      return `
        <h2>Neuer Spieltag · 1/3</h2>
        <div class="card stack">
          <label class="small muted" for="w-date">Datum</label>
          <input type="date" id="w-date" value="${w.date}" data-change="wDate">
        </div>
        <div class="card stack">
          <div class="row between"><b>Wer spielt mit?</b><span class="small muted">${sel.length} ausgewählt</span></div>
          ${players.length ? `<div class="chips">${players.map((p) => `<button class="chip ${sel.includes(p.id) ? 'on' : ''}" data-act="wToggle" data-id="${p.id}">${esc(p.name)}</button>`).join('')}</div>` : '<p class="muted small">Noch keine Spieler. Unten den ersten Vornamen eintragen.</p>'}
          <div class="row"><input type="text" id="w-new" placeholder="Neuer Spieler (nur Vorname)" maxlength="20" autocomplete="off" enterkeyhint="done"><button class="btn soft" data-act="wAdd">+</button></div>
          <p class="small muted">Nur Vornamen. Bei Doppelungen z. B. „Tim B.“</p>
        </div>
        <div class="note">${sel.length < 3 ? 'Mindestens 3 Personen auswählen.' : `${nTeams} Teams${sel.length % 2 ? ' (davon 1 Joker-Team)' : ''}`}</div>
        <div class="btn-row" style="margin-top:12px">
          <button class="btn" data-act="wCancel">Abbrechen</button>
          <button class="btn primary" data-act="wNext" ${sel.length < 3 ? 'disabled' : ''}>Weiter</button>
        </div>`;
    }
    if (w.step === 2) {
      const odd = sel.length % 2 === 1;
      const used = {};
      w.teams.forEach((t) => [t.a, t.b].forEach((v) => v && (used[v] = (used[v] || 0) + 1)));
      const opts = (val) => `<option value="">– wählen –</option>` + sel.slice().sort((x, y) => pname(x).localeCompare(pname(y), 'de'))
        .map((id) => `<option value="${id}" ${val === id ? 'selected' : ''} ${val !== id && used[id] ? 'disabled' : ''}>${esc(pname(id))}</option>`).join('');
      const dup = Object.keys(used).filter((k) => used[k] > 1);
      const missing = sel.filter((id) => !used[id]);
      return `
        <h2>Neuer Spieltag · 2/3</h2>
        <p class="muted small">Teams so eintragen, wie die Karten gezogen wurden. Kartennummer = Team-Nummer.</p>
        ${w.teams.map((t) => `
          <div class="card stack">
            <div class="row between"><b>Team ${t.no}</b>
              ${odd ? `<button class="chip ${t.joker ? 'on' : ''}" data-act="wJoker" data-team="${t.no}">Joker-Team</button>` : ''}</div>
            <div class="pair"><select data-change="wTeamSel" data-team="${t.no}" data-slot="a" aria-label="Team ${t.no} Person 1">${opts(t.a)}</select>
            ${t.joker ? '<p class="small muted">+ wechselnder Joker-Partner (wird nicht erfasst)</p>' : `<select data-change="wTeamSel" data-team="${t.no}" data-slot="b" aria-label="Team ${t.no} Person 2">${opts(t.b)}</select>`}</div>
          </div>`).join('')}
        ${dup.length ? `<div class="note warn">Doppelt eingetragen: ${dup.map((d) => esc(pname(d))).join(', ')}</div>` : ''}
        ${!dup.length && missing.length ? `<div class="note">Noch ohne Team: ${missing.map((d) => esc(pname(d))).join(', ')}</div>` : ''}
        ${odd && !w.teams.some((t) => t.joker) ? '<div class="note warn" style="margin-top:8px">Ungerade Personenzahl: ein Team als Joker-Team markieren.</div>' : ''}
        <div class="btn-row" style="margin-top:12px">
          <button class="btn" data-act="wBack">Zurück</button>
          <button class="btn primary" data-act="wNext">Weiter</button>
        </div>`;
    }
    // Schritt 3: Format
    const bOk = K.formatBAllowed(nTeams);
    const gamesA = (nTeams * (nTeams - 1)) / 2;
    let gamesB = 0;
    if (bOk) { const half = Math.floor(nTeams / 2), b = nTeams - half, el = Math.max(0, half - 4) + Math.max(0, b - 4); gamesB = (half * (half - 1)) / 2 + (b * (b - 1)) / 2 + 12 + (el >= 2 ? (el * (el - 1)) / 2 : 0); }
    return `
      <h2>Neuer Spieltag · 3/3</h2>
      <div class="card stack"><b>Gespielt wird bis</b>
        <div class="chips">${K.GOAL_OPTIONS.map((n) => `<button class="chip ${w.goals === n ? 'on' : ''}" data-act="wGoals" data-n="${n}">${n} Tore</button>`).join('')}</div></div>
      <button class="card ${w.format === 'A' ? 'accent' : ''}" style="width:100%;text-align:left" data-act="wFormat" data-f="A">
        <b>A · Alle gegen alle</b><p class="small muted">${gamesA} Spiele · jedes Team einmal gegen jedes</p></button>
      <button class="card ${w.format === 'B' ? 'accent' : ''}" style="width:100%;text-align:left" data-act="wFormat" data-f="B" ${bOk ? '' : 'disabled'}>
        <b>B · Gruppenphase + Doppel-K.-o.</b>
        <p class="small muted">${bOk ? `${gamesB} Spiele · Gruppe A: Team 1–${Math.floor(nTeams / 2)}, Gruppe B: Team ${Math.floor(nTeams / 2) + 1}–${nTeams}` : 'Nur mit 8 bis 12 Teams möglich'}</p></button>
      <div class="note">Datum ${fmtDate(w.date)} · ${sel.length} Personen · ${nTeams} Teams · bis ${w.goals} Tore</div>
      <div class="btn-row" style="margin-top:12px">
        <button class="btn" data-act="wBack">Zurück</button>
        <button class="btn primary" data-act="wCreate">Spieltag starten</button>
      </div>`;
  }

  // ---------- Laufender Spieltag ----------
  function viewMatchday(md) {
    const done = md.games.filter((g) => g.status === 'done').length;
    const tabs = [['tische', 'Tische'], ['plan', 'Spielplan'], ['gespielt', `Gespielt (${done})`], ['tabelle', md.format === 'A' ? 'Tabelle' : 'Gruppen'], ...(md.format === 'B' ? [['baum', 'K.-o.-Baum']] : [])];
    if (!tabs.some((t) => t[0] === ui.mdView)) ui.mdView = 'tische';
    const body = { tische: mdTables, plan: mdPlan, gespielt: mdPlayed, tabelle: mdStandings, baum: mdBracket }[ui.mdView](md);
    return `
      <div class="row between"><h2>Spieltag ${fmtDate(md.date)}</h2><span class="small muted">${done}/${md.games.length}</span></div>
      <p class="small muted" style="margin-top:-8px">${formatName(md.format)} · ${md.teams.length} Teams · bis ${md.goals || 5} Tore</p>
      <div class="seg">${tabs.map(([k, l]) => `<button class="${ui.mdView === k ? 'active' : ''}" data-act="mdView" data-v="${k}">${l}</button>`).join('')}</div>
      ${body}`;
  }

  function nextForTables(md) {
    const free = K.freeTables(md);
    const cands = K.candidates(md).filter((g) => !g.deferred);
    const picks = {};
    const usedTeams = new Set();
    free.forEach((t) => {
      const g = cands.find((c) => !Object.values(picks).includes(c) && !usedTeams.has(c.t1) && !usedTeams.has(c.t2));
      if (g) { picks[t] = g; usedTeams.add(g.t1); usedTeams.add(g.t2); }
    });
    return picks;
  }

  // Welche Phase läuft gerade? (groß oben auf der Tisch-Seite)
  function phaseBanner(md) {
    const cnt = (f) => { const gs = md.games.filter(f); return `${gs.filter((g) => g.status === 'done').length}/${gs.length}`; };
    if (md.format === 'A') return `<div class="phase"><span>Alle gegen alle</span><b>${cnt(() => true)} Spiele</b></div>`;
    if (!K.groupStageDone(md)) return `<div class="phase"><span>Phase 1 · Gruppenphase</span><b>${cnt((g) => g.phase === 'G')} Spiele</b></div>`;
    const koStarted = md.games.some((g) => g.phase !== 'G' && g.status !== 'pending');
    return `<div class="phase ko"><span>Phase 2 · Doppel-K.-o.</span><b>${cnt((g) => g.phase !== 'G')} Spiele</b></div>` +
      (koStarted ? '' : '<div class="note" style="margin-bottom:12px"><b>Gruppenphase beendet!</b> Die Top 4 jeder Gruppe spielen jetzt im K.-o.-Baum weiter. Paarungen siehe Reiter „K.-o.-Baum“.</div>');
  }
  // Runde groß als Etikett (z. B. „Großes Finale“, „Spiel um Platz 5“)
  function roundTag(g) {
    const txt = g.phase === 'A' ? g.label : g.phase === 'G' ? 'Gruppe ' + g.group : g.phase === 'P' ? 'Platz 9+' : `Spiel ${g.no} · ${g.round}`;
    const cls = g.phase === 'K' && g.no === 12 ? 'final' : g.phase === 'K' && g.place ? 'place' : g.phase === 'K' ? 'ko' : '';
    return `<span class="round-tag ${cls}">${esc(txt)}</span>`;
  }

  // Tisch-Seite = Steuerzentrale: links die Teams (Namen, da/weg, bearbeiten, Nachzügler), rechts die Tische
  function mdTables(md) {
    const right = K.allDone(md)
      ? `<div class="card accent stack"><b>Alle Spiele gespielt.</b>
        <p class="small muted">Abschließen berechnet die Endplatzierung und die Punkte für die Rangliste.</p>
        <button class="btn primary block" data-act="finish">Spieltag abschließen</button></div>
        <button class="link" data-act="mdView" data-v="gespielt">Ergebnisse prüfen</button>`
      : phaseBanner(md) + tableCards(md);
    return `<div class="tt-layout"><section class="tt-tables">${right}</section><aside class="tt-teams">${teamsPanel(md)}</aside></div>`;
  }

  function teamsPanel(md) {
    const busy = {};
    md.games.filter((g) => g.status === 'running').forEach((g) => { busy[g.t1] = g.table; busy[g.t2] = g.table; });
    const can = K.canAddLate(md);
    const done = K.allDone(md);
    const sub = (t) => [tName(t.no), md.format === 'B' ? 'Gr. ' + (md.groups.A.includes(t.no) ? 'A' : 'B') : '', t.late ? 'nachgekommen' : t.lateJoined ? esc(pname(t.lateJoined)) + ' nachgekommen' : ''].filter(Boolean).join(' · ');
    const state = (t) => busy[t.no] ? `<span class="pres play">Tisch ${busy[t.no]}</span>`
      : done ? '' : md.unavailable.includes(t.no) ? `<button class="pres away" data-act="away" data-team="${t.no}">weg</button>`
        : `<button class="pres here" data-act="away" data-team="${t.no}">da</button>`;
    return `<div class="card">
      <div class="row between"><b>Teams</b><span class="small muted">„da/weg“ antippen</span></div>
      <ul class="list team-list">${md.teams.map((t) => `<li>
        <div class="grow clickable" data-act="editTeam" data-team="${t.no}"><b>${teamPlayers(md, t.no)}</b> <span class="muted small">✎</span><div class="small muted">${sub(t)}</div></div>
        ${state(t)}</li>`).join('')}</ul>
      ${can.ok ? `<button class="btn soft block" style="margin-top:8px" data-act="lateSheet">+ Nachzügler hinzufügen</button>` : ''}
      <p class="small muted" style="margin-top:8px">Name antippen = Team korrigieren (bei Personen aus anderen Teams wird getauscht). „weg“ = Team bekommt gerade kein Spiel.</p>
    </div>
    <details class="more"><summary>Weitere Aktionen</summary><div class="stack" style="margin-top:8px">
      <button class="btn block" data-act="simulate">Test: restliche Spiele zufällig ausfüllen</button>
      <button class="btn danger block" data-act="discardMd">Spieltag verwerfen (löschen)</button></div></details>`;
  }

  function tableCards(md) {
    const picks = nextForTables(md);
    const deferred = md.games.some((g) => g.deferred && g.status === 'pending');
    const cards = [1, 2].map((t) => {
      const run = md.games.find((g) => g.status === 'running' && g.table === t);
      if (run) {
        return `<div class="card table-card running">
          <div class="row between"><span class="table-name">Tisch ${t} · läuft</span>${roundTag(run)}</div>
          ${matchLine(md, run)}
          <button class="btn primary block big" style="margin-top:12px" data-act="openGame" data-id="${run.id}">Ergebnis eintragen</button>
          <button class="link small" data-act="cancelGame" data-id="${run.id}">Doch nicht gestartet? Zurück in die Warteschlange</button></div>`;
      }
      const g = picks[t];
      if (!g) {
        const waiting = md.games.some((x) => x.status === 'pending' && !K.isReady(x));
        return `<div class="card table-card"><span class="table-name">Tisch ${t} · frei</span>
          <p class="muted small">${deferred ? 'Alle möglichen Spiele wurden übersprungen.' : waiting ? 'Nächste Spiele hängen noch von laufenden Ergebnissen ab.' : 'Gerade kein Spiel möglich (Teams spielen oder sind nicht da).'}</p>
          ${deferred ? '<button class="btn soft block" data-act="unskip">Übersprungene wieder anzeigen</button>' : ''}
          <button class="link" data-act="pickGame" data-table="${t}">Spiel aus Liste wählen</button></div>`;
      }
      return `<div class="card table-card">
        <div class="row between"><span class="table-name">Tisch ${t} · frei</span>${roundTag(g)}</div>
        <div class="small muted" style="margin-top:6px">Als Nächstes:</div>
        ${matchLine(md, g)}
        <div class="btn-row" style="margin-top:10px">
          <button class="btn" data-act="skip" data-id="${g.id}">Überspringen</button>
          <button class="btn primary" data-act="start" data-id="${g.id}" data-table="${t}">Starten</button>
        </div>
        <button class="link" data-act="pickGame" data-table="${t}">Anderes Spiel wählen</button></div>`;
    }).join('');
    return cards;
  }

  // Namen groß (die werden ausgerufen), Team-Nummer klein darunter
  const sideNames = (md, g, i) => { const no = i === 1 ? g.t1 : g.t2; return no != null ? teamPlayers(md, no) : esc(sideText(md, g, i)); };
  function matchLine(md, g) {
    return `<div class="match">${sideNames(md, g, 1)}<span class="vs">gegen</span>${sideNames(md, g, 2)}</div>
      <div class="players">${sideText(md, g, 1)} · ${sideText(md, g, 2)}</div>`;
  }

  function pairNames(md, g) {
    return g.t1 != null && g.t2 != null ? `${teamPlayers(md, g.t1)} vs ${teamPlayers(md, g.t2)}` : '';
  }

  function gameStatus(g) {
    if (g.status === 'done') return `<span class="score">${g.g1}:${g.g2}</span>`;
    if (g.status === 'running') return `<span class="badge run">Tisch ${g.table}</span>`;
    if (g.deferred) return '<span class="badge skip">übersprungen</span>';
    return '<span class="badge">offen</span>';
  }

  function gameList(md, games, numbered) {
    if (!games.length) return '<div class="card"><p class="muted">Keine Spiele.</p></div>';
    return `<div class="card"><ul class="list">${games.map((g, i) => `
      <li class="clickable" data-act="openGame" data-id="${g.id}">
        <span class="num">${numbered ? i + 1 : g.no || ''}</span>
        <div class="grow"><div>${sideNames(md, g, 1)} – ${sideNames(md, g, 2)}</div>
        <div class="small muted">${g.t1 != null && g.t2 != null ? `${tName(g.t1)} – ${tName(g.t2)}` : ''}${g.phase !== 'A' ? ' · ' + esc(g.round || 'Gruppe ' + g.group) : ''}</div></div>
        ${gameStatus(g)}</li>`).join('')}</ul></div>`;
  }

  function mdPlan(md) {
    const games = md.games.slice().sort((a, b) => a.order - b.order);
    if (md.format === 'A') return gameList(md, games, true) + '<p class="small muted">Antippen zum Starten, Überspringen oder Ergebnis ändern.</p>';
    if (!ui.planView) ui.planView = K.groupStageDone(md) ? 'K' : 'G';
    const sub = `<div class="seg">${[['G', 'Vorrunde'], ['K', 'K.-o.-Runde']].map(([k, l]) => `<button class="${ui.planView === k ? 'active' : ''}" data-act="planView" data-v="${k}">${l}</button>`).join('')}</div>`;
    const list = ui.planView === 'G' ? gameList(md, games.filter((g) => g.phase === 'G'), true) : gameList(md, games.filter((g) => g.phase !== 'G'), false);
    return sub + list + '<p class="small muted">Antippen zum Starten, Überspringen oder Ergebnis ändern.</p>';
  }

  function mdPlayed(md) {
    const games = md.games.filter((g) => g.status === 'done').sort((a, b) => a.order - b.order);
    return `<p class="small muted">Falsch eingetragen? Spiel antippen und Ergebnis ändern oder löschen. Tabelle, Baum und Punkte rechnen automatisch neu.</p>` +
      gameList(md, games, false);
  }

  function standingsTable(md, rows, cutAfter) {
    return `<div class="scroll-x"><table class="tbl"><thead><tr><th>#</th><th>Team</th><th>Sp</th><th>S</th><th>N</th><th>Tore</th><th>Diff</th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr class="${cutAfter && i === cutAfter - 1 ? 'cut' : ''}"><td>${i + 1}</td>
        <td>${tName(r.team)}<div class="small muted">${teamPlayers(md, r.team)}</div></td>
        <td>${r.played}</td><td>${r.wins}</td><td>${r.losses}</td><td>${r.gf}:${r.ga}</td><td>${r.diff > 0 ? '+' : ''}${r.diff}${r.tie ? '*' : ''}</td></tr>`).join('')}
      </tbody></table></div>`;
  }

  function mdStandings(md) {
    if (md.format === 'A') {
      const rows = K.standings(md.teams.map((t) => t.no), md.games);
      return `<div class="card">${standingsTable(md, rows)}</div>
        <p class="small muted">Reihenfolge: Siege → Tordifferenz → direkter Vergleich.${rows.some((r) => r.tie) ? ' * = komplett gleich, Team-Nummer entscheidet vorläufig.' : ''}</p>`;
    }
    return ['A', 'B'].map((grp) => `<h3>Gruppe ${grp}</h3><div class="card">${standingsTable(md, K.groupTable(md, grp), 4)}</div>`).join('') +
      '<p class="small muted">Die besten 4 jeder Gruppe (über der Linie) kommen ins Doppel-K.-o.</p>';
  }

  // Beschriftungen im K.-o.-Baum, die breiter als ihre Box sind, passend zusammenschieben
  function fitBracketText() {
    document.querySelectorAll('svg.bracket text[data-max]').forEach((t) => {
      const max = +t.getAttribute('data-max');
      try {
        if (t.getComputedTextLength() > max) { t.setAttribute('textLength', max); t.setAttribute('lengthAdjust', 'spacingAndGlyphs'); }
      } catch (e) { /* nicht sichtbar → egal */ }
    });
  }

  // Grafischer Doppel-K.-o.-Baum (SVG, auf dem Handy seitlich scrollbar)
  function bracketSvg(md) {
    const ko = {};
    md.games.filter((g) => g.phase === 'K').forEach((g) => (ko[g.no] = g));
    // Breitere Boxen; alle Beschriftungen bekommen eine Maximalbreite (data-max), die fitBracketText()
    // nach dem Zeichnen durchsetzt – so ragt auf keinem Handy Schrift über den Rand.
    const W = 184, H = 62, GAP = 24, PAD = 9;
    const X = [10, 10 + (W + GAP), 10 + 2 * (W + GAP), 10 + 3 * (W + GAP), 10 + 4 * (W + GAP)];
    const VW = X[4] + W + 10;
    const pos = { 4: [0, 30], 3: [0, 104], 8: [1, 67], 2: [0, 236], 1: [0, 310], 7: [1, 236], 6: [1, 310], 10: [2, 273], 11: [3, 273], 12: [4, 154], 5: [1, 420], 9: [2, 420] };
    const kind = { 4: 'ob', 3: 'ob', 8: 'ob', 12: 'fin', 5: 'pl', 9: 'pl' };
    const title = { 8: 'OB-Finale', 11: 'UB-Finale', 12: 'Finale', 5: 'Platz 7/8', 9: 'Platz 5/6', 10: 'V → Platz 4' };
    const short = (no) => {
      const t = team(md, no); if (!t) return '';
      const s = t.joker ? pname(t.players[0]) + ' + J' : t.players.map(pname).join(' / ');
      return s.length > 18 ? s.slice(0, 17) + '…' : s;
    };
    const srcShort = (s) => (s[0] === 'g' ? `${s.slice(2)}. Gruppe ${s[1]}` : (s[0] === 'W' ? 'Sieger' : 'Verlierer') + ' Spiel ' + s.slice(1));
    const box = (no) => {
      const g = ko[no], [c, y] = pos[no], x = X[c];
      const w = K.winner(g);
      const done = g.status === 'done';
      const row = (i, ty) => {
        const t = i === 1 ? g.t1 : g.t2, sc = i === 1 ? g.g1 : g.g2;
        const lbl = t != null ? `${t} · ${esc(short(t))}` : esc(srcShort(i === 1 ? g.srcA : g.srcB));
        const cls = done ? (t === w ? 'win' : 'lose') : t != null ? '' : 'm';
        return `<text x="${x + PAD}" y="${ty}" class="${cls}" data-max="${W - 2 * PAD - (done ? 22 : 0)}">${lbl}</text>${done ? `<text x="${x + W - PAD}" y="${ty}" text-anchor="end" class="${cls}">${sc}</text>` : ''}`;
      };
      const run = g.status === 'running';
      return `<g class="bk ${kind[no] || 'ub'} ${g.status}" data-act="openGame" data-id="${g.id}">
        <rect x="${x}" y="${y}" width="${W}" height="${H}" rx="8"/>
        <text x="${x + PAD}" y="${y + 16}" class="h" data-max="${W - 2 * PAD - (run ? 52 : 0)}">Spiel ${no}${title[no] ? ' · ' + title[no] : ''}</text>
        ${run ? `<text x="${x + W - PAD}" y="${y + 16}" text-anchor="end" class="h run">Tisch ${g.table}</text>` : ''}
        ${row(1, y + 36)}${row(2, y + 54)}</g>`;
    };
    // Verbindungslinien aus den Box-Positionen berechnen
    const mid = (no) => pos[no][1] + H / 2;
    const right = (no) => X[pos[no][0]] + W;
    const left = (no) => X[pos[no][0]];
    const elbow = (a, b, to) => { const xm = right(a) + GAP / 2; return `M${right(a)} ${mid(a)} H${xm} V${mid(to)} H${left(to)} M${right(b)} ${mid(b)} H${xm}`; };
    const straight = (a, to) => `M${right(a)} ${mid(a)} H${left(to)}`;
    const toFinal = (a) => { const xm = left(12) - GAP / 2; return `M${right(a)} ${mid(a)} H${xm} V${mid(12)} H${left(12)}`; };
    const lines = [elbow(4, 3, 8), straight(2, 7), straight(1, 6), elbow(7, 6, 10), straight(10, 11), toFinal(8), toFinal(11)]
      .map((d) => `<path d="${d}" class="ln"/>`).join('');
    return `<div class="bracket-wrap"><svg class="bracket" viewBox="0 0 ${VW} 500" role="img" aria-label="Doppel-K.-o.-Baum">
      <text x="10" y="18" class="sec">Oberes Bracket</text><text x="10" y="224" class="sec">Unteres Bracket</text><text x="10" y="410" class="sec">Platzierung</text>
      ${lines}${Object.keys(pos).map((n) => box(+n)).join('')}</svg></div>`;
  }

  function mdBracket(md) {
    const pg = md.games.filter((g) => g.phase === 'P');
    const line = (g) => `<li class="clickable" data-act="openGame" data-id="${g.id}">
      <div class="grow"><div>${sideText(md, g, 1)} – ${sideText(md, g, 2)}</div><div class="small muted">${pairNames(md, g)}</div></div>${gameStatus(g)}</li>`;
    const pl = K.placements(md);
    const placed = Object.entries(pl).sort((a, b) => a[1] - b[1]);
    return (K.groupStageDone(md) ? '' : '<div class="note">Die Paarungen füllen sich, sobald die Gruppenphase fertig ist.</div>') +
      bracketSvg(md) + '<p class="small muted">Seitlich wischen für den ganzen Baum. Spiel antippen zum Starten oder Ändern. S = Sieger, V = Verlierer.</p>' +
      (pg.length ? `<h3>Platz 9+ (Alle gegen alle)</h3><div class="card"><ul class="list">${pg.map(line).join('')}</ul></div>` : '') +
      (placed.length ? `<h3>Feststehende Plätze</h3><div class="card"><ul class="list place-list">${placed.map(([no, p]) => `<li><span class="place">${p}.</span><div class="grow">${tName(+no)}<div class="small muted">${teamPlayers(md, +no)}</div></div><span class="small muted">${K.points(p)} P.</span></li>`).join('')}</ul></div>` : '');
  }


  function editTeamSheet(no) {
    const md = activeMd(); const t = team(md, no);
    const teamOf = {};
    md.teams.forEach((x) => x.players.forEach((p) => (teamOf[p] = x.no)));
    const inMd = db.players.filter((p) => teamOf[p.id]).sort((a, b) => teamOf[a.id] - teamOf[b.id] || a.name.localeCompare(b.name, 'de'));
    const outMd = db.players.filter((p) => !teamOf[p.id]).sort((a, b) => a.name.localeCompare(b.name, 'de'));
    const opt = (p, i) => `<option value="${p.id}" ${t.players[i] === p.id ? 'selected' : ''}>${esc(p.name)}${teamOf[p.id] && teamOf[p.id] !== no ? ` (Team ${teamOf[p.id]} – wird getauscht)` : ''}</option>`;
    const sel = (i) => `<select id="te-${i}"><optgroup label="Heute dabei">${inMd.map((p) => opt(p, i)).join('')}</optgroup>${outMd.length ? `<optgroup label="Nicht dabei">${outMd.map((p) => opt(p, i)).join('')}</optgroup>` : ''}</select>`;
    sheet(`<h3>${tName(no)} korrigieren</h3>
      <div class="stack">${sel(0)}${t.joker ? '<p class="small muted">+ Joker-Partner</p>' : sel(1)}</div>
      <p class="small muted">Alle Personen stehen zur Auswahl. Ist jemand schon in einem anderen Team, werden die beiden automatisch getauscht. Das gilt als Korrektur, also auch für schon gespielte Spiele.</p>
      <div class="btn-row" style="margin-top:12px"><button class="btn" data-act="closeSheet">Abbrechen</button><button class="btn primary" data-act="saveTeam" data-team="${no}">Speichern</button></div>`);
  }

  let lateSel = [];
  function lateSheet() {
    const md = activeMd();
    const inMd = new Set(md.teams.flatMap((t) => t.players));
    const pool = db.players.filter((p) => !inMd.has(p.id)).sort((a, b) => a.name.localeCompare(b.name, 'de'));
    const joker = md.teams.find((t) => t.joker);
    const max = joker ? 1 : 2;
    sheet(`<h3>Nachzügler hinzufügen</h3>
      <p class="small muted">${joker ? `Es gibt ein Joker-Team (${tName(joker.no)}: ${teamPlayers(md, joker.no)}). 1 Person auswählen, sie spielt ab jetzt fest dort mit.` : '1 Person = neues Joker-Team, 2 Personen = neues Team. Die Spiele werden hinten angehängt.'}</p>
      <div class="chips">${pool.map((p) => `<button class="chip ${lateSel.includes(p.id) ? 'on' : ''}" data-act="lateToggle" data-id="${p.id}" data-max="${max}">${esc(p.name)}</button>`).join('') || '<span class="small muted">Alle bekannten Spieler sind schon dabei.</span>'}</div>
      <div class="row" style="margin-top:10px"><input type="text" id="late-new" placeholder="Neuer Spieler (nur Vorname)" maxlength="20" autocomplete="off"><button class="btn soft" data-act="lateAdd" data-max="${max}">+</button></div>
      <div class="btn-row" style="margin-top:14px"><button class="btn" data-act="closeSheet">Abbrechen</button>
        <button class="btn primary" data-act="lateSave" ${lateSel.length ? '' : 'disabled'}>${lateSel.length === 2 ? 'Als neues Team hinzufügen' : joker ? 'Ins Joker-Team' : 'Als Joker-Team hinzufügen'}</button></div>`);
  }

  // ---------- Bottom-Sheets ----------
  function sheet(html) {
    $('#sheet-root').innerHTML = `<div class="sheet-backdrop" data-act="closeSheet"><div class="sheet" role="dialog" aria-modal="true">${html}</div></div>`;
  }
  function closeSheet() { $('#sheet-root').innerHTML = ''; }

  let scoreState = null;
  function openGameSheet(id) {
    const md = activeMd();
    const g = md && md.games.find((x) => x.id === id);
    if (!g) return;
    const canResult = (g.status === 'running' || g.status === 'done') && K.canEdit(md, g);
    if (canResult) {
      scoreState = { id, winner: g.status === 'done' ? (g.g1 > g.g2 ? 1 : 2) : null, lose: g.status === 'done' ? Math.min(g.g1, g.g2) : null };
      return renderScoreSheet(md, g);
    }
    const free = K.freeTables(md);
    const playable = K.isPlayableNow(md, g);
    sheet(`<h3>${esc(g.round || g.label)}</h3>${matchLine(md, g)}
      <div class="stack" style="margin-top:14px">
        ${g.status === 'done' ? '<p class="note warn">Folgespiele laufen schon. Das Ergebnis kann nicht mehr geändert werden.</p>' : ''}
        ${g.status === 'pending' && !K.isReady(g) ? '<p class="note">Die Teams stehen noch nicht fest.</p>' : ''}
        ${g.status === 'pending' && K.isReady(g) && !playable ? '<p class="note warn">Ein Team spielt gerade oder ist als „nicht da“ markiert.</p>' : ''}
        ${playable ? free.map((t) => `<button class="btn primary block" data-act="start" data-id="${g.id}" data-table="${t}">An Tisch ${t} starten</button>`).join('') : ''}
        ${playable && !free.length ? '<p class="small muted">Beide Tische sind belegt.</p>' : ''}
        ${g.status === 'pending' && K.isReady(g) ? `<button class="btn block" data-act="skip" data-id="${g.id}">Überspringen</button>` : ''}
        <button class="btn block" data-act="closeSheet">Schließen</button></div>`);
  }

  function renderScoreSheet(md, g) {
    const s = scoreState;
    const goals = md.goals || 5;
    const loseOpts = Array.from({ length: goals }, (_, i) => i);
    sheet(`<div class="row between"><h3>Ergebnis</h3>${roundTag(g)}</div>
      <p class="small muted">Wer hat gewonnen (${goals} Tore)?</p>
      <div class="btn-row">
        ${[1, 2].map((i) => `<button class="btn ${s.winner === i ? 'picked' : ''}" data-act="scoreWinner" data-i="${i}">${teamPlayers(md, i === 1 ? g.t1 : g.t2)}<br><span class="small" style="font-weight:400">${tName(i === 1 ? g.t1 : g.t2)}</span></button>`).join('')}
      </div>
      <p class="small muted" style="margin-top:14px">Tore des Verlierers</p>
      <div class="score-grid" style="grid-template-columns:repeat(${goals},1fr)">${loseOpts.map((n) => `<button class="btn ${s.lose === n ? 'picked' : ''}" data-act="scoreLose" data-n="${n}">${n}</button>`).join('')}</div>
      ${s.winner && s.lose != null ? `<p class="note" style="margin-top:14px">${teamPlayers(md, g.t1)} <b>${s.winner === 1 ? goals : s.lose} : ${s.winner === 2 ? goals : s.lose}</b> ${teamPlayers(md, g.t2)}</p>` : ''}
      <div class="btn-row" style="margin-top:14px">
        <button class="btn" data-act="closeSheet">Abbrechen</button>
        <button class="btn primary" data-act="scoreSave" ${s.winner && s.lose != null ? '' : 'disabled'}>Speichern</button>
      </div>
      ${g.status === 'done' ? `<button class="btn danger block" style="margin-top:10px" data-act="clearResult" data-id="${g.id}">Ergebnis löschen (Spiel wieder offen)</button>` : ''}`);
  }

  function pickGameSheet(table) {
    const md = activeMd();
    const list = K.candidates(md);
    sheet(`<h3>Spiel für Tisch ${table} wählen</h3>
      ${list.length ? `<ul class="list">${list.map((g) => `<li class="clickable" data-act="start" data-id="${g.id}" data-table="${table}"><div class="grow">${teamPlayers(md, g.t1)} – ${teamPlayers(md, g.t2)}<div class="small muted">${tName(g.t1)} – ${tName(g.t2)}</div></div>${g.deferred ? '<span class="badge skip">übersprungen</span>' : ''}</li>`).join('')}</ul>` : '<p class="muted">Gerade ist kein Spiel möglich.</p>'}
      <button class="btn block" style="margin-top:12px" data-act="closeSheet">Schließen</button>`);
  }

  function resultSheet(md) {
    const rows = md.teams.slice().sort((a, b) => md.placements[a.no] - md.placements[b.no]);
    sheet(`<h3>Endstand ${fmtDate(md.date)}</h3>
      <ul class="list place-list">${rows.map((t) => `<li><span class="place">${md.placements[t.no]}.</span><div class="grow">${teamPlayers(md, t.no)}</div><b>${K.points(md.placements[t.no])} P.</b></li>`).join('')}</ul>
      <p class="small muted">Punkte gelten pro Person. Beim Joker-Team bekommt nur die Joker-Person Punkte.</p>
      ${serverMode ? '<p class="note">Gespeichert in der PC-Datenbank.</p>' : '<p class="note">Jetzt den Spieltag als Datei teilen (z. B. per Signal an die Turnierleitung) bzw. selbst sichern.</p>'}
      <div class="btn-row" style="margin-top:12px"><button class="btn" data-act="closeSheet">Schließen</button>
        ${serverMode ? '' : `<button class="btn primary" data-act="shareMd" data-id="${md.id}">Spieltag teilen</button>`}</div>`);
  }

  // ---------- Rangliste ----------
  function scopeMds(scope) {
    const fin = db.matchdays.filter((m) => m.finished);
    return scope === 'all' ? fin : fin.filter((m) => m.seasonId === scope);
  }
  function defaultScope() {
    if (ui.scope && (ui.scope === 'all' || db.seasons.some((s) => s.id === ui.scope))) return ui.scope;
    const s = activeSeason() || db.seasons[db.seasons.length - 1];
    return s ? s.id : 'all';
  }
  function scopeSelect(scope) {
    const seasons = db.seasons.slice().reverse();
    return `<select data-change="scope" aria-label="Zeitraum">${seasons.map((s) => `<option value="${s.id}" ${scope === s.id ? 'selected' : ''}>${esc(s.name)}${s.end ? '' : ' (aktuell)'}</option>`).join('')}<option value="all" ${scope === 'all' ? 'selected' : ''}>Alle Saisons</option></select>`;
  }

  // Punkte der Rangliste:
  //  - eine Saison: Standard alle Spieltage, Schalter „Streichergebnisse (−3)“ → beste N−3
  //  - alle Saisons: immer die Endwertung je Saison (beste N−3) addiert – das ist, was am Saisonende zählt
  // Siege, Quote, Head-to-Head usw. zählen immer komplett (eigene Statistik, unabhängig von den Punkten).
  const dropOn = (scope) => scope === 'all' || !!meta().dropWorst;
  const lbFor = (scope) => K.leaderboard(scopeMds(scope), { dropWorst: dropOn(scope) ? K.DROP_WORST : 0 });

  // Rangliste = Namensleiste (mit Platz) + Übersicht bzw. Spieler-Profil
  function viewRanking() {
    const scope = defaultScope();
    const lb = lbFor(scope);
    const drop = dropOn(scope);
    const rankOf = {};
    lb.forEach((r) => (rankOf[r.player] = r));
    const ranked = lb.filter((r) => player(r.player)).map((r) => player(r.player));
    const rest = db.players.filter((p) => !rankOf[p.id]).sort((a, b) => a.name.localeCompare(b.name, 'de'));
    const controls = `<div class="rank-controls">${scopeSelect(scope)}
      ${scope === 'all' ? '<p class="small muted">Alle Saisons: Punkte = Endwertung je Saison (beste Spieltage − 3) zusammengezählt.</p>'
        : `<div class="seg"><button class="${drop ? '' : 'active'}" data-act="dropMode" data-on="0">Alle Spieltage</button>
          <button class="${drop ? 'active' : ''}" data-act="dropMode" data-on="1">Streichergebnisse (−3)</button></div>`}</div>`;
    const btn = (p) => { const r = rankOf[p.id]; return `<button class="pl-btn ${ui.playerId === p.id ? 'on' : ''}" data-act="openPlayer" data-id="${p.id}">
      <span class="pl-name">${esc(p.name)}</span><span class="pl-rank">${r ? `<small>${r.points} P.</small> <b>${r.rank}.</b>` : '–'}</span></button>`; };
    const content = ui.playerId && player(ui.playerId) ? viewDashboard(ui.playerId, scope, lb) : viewTable(scope, lb);
    return controls + `<div class="pl-layout"><nav class="pl-side" aria-label="Spieler">
      <button class="pl-btn ${!ui.playerId ? 'on' : ''}" data-act="closePlayer"><span class="pl-name">Übersicht</span></button>
      ${ranked.map(btn).join('')}${rest.map(btn).join('')}
    </nav><section class="pl-main">${content}</section></div>`;
  }

  function viewTable(scope, all) {
    const drop = dropOn(scope);
    const rows = all.filter((r) => player(r.player));
    const n = all.totalDays, c = all.countedDays;
    const head = drop ? '<th>Wertung</th><th>Gesamt</th>' : '<th>Punkte</th>';
    const pts = (r) => (drop ? `<td><b>${r.points}</b></td><td class="muted">${r.total}${r.dropped ? ` <span class="small">(−${r.dropped})</span>` : ''}</td>` : `<td><b>${r.points}</b></td>`);
    return `<h2>Rangliste</h2>
      ${drop && scope !== 'all' ? `<div class="note warn" style="margin-bottom:12px"><b>Streichergebnisse aktiv:</b> Es zählen nur die besten ${c} von ${n} Spieltagen je Person (Fehltage und die schlechtesten Spieltage fallen weg).${n <= K.DROP_WORST ? ' Bei bis zu 3 Spieltagen hat deshalb noch niemand Punkte.' : ''}</div>` : ''}
      <div class="card">${rows.length ? `<div class="scroll-x"><table class="tbl"><thead><tr><th>#</th><th>Name</th>${head}<th>Tage</th><th>S/Sp</th><th>Quote</th></tr></thead><tbody>
        ${rows.map((r) => `<tr class="clickable" data-act="openPlayer" data-id="${r.player}"><td>${r.rank}${r.tie ? '*' : ''}</td><td>${esc(pname(r.player))}</td>${pts(r)}<td>${r.days}</td><td>${r.wins}/${r.games}</td><td>${pct(r.wins, r.games)}</td></tr>`).join('')}
        </tbody></table></div>` : '<p class="muted">Noch keine abgeschlossenen Spieltage.</p>'}</div>
      <p class="small muted">${n} Spieltag(e). Punkte: Platz 1 = 10 … Platz 10 = 1.${rows.some((r) => r.tie) ? ' * = Punktgleich, am Saisonende entscheidet ein Einzel.' : ''}</p>`;
  }

  function viewDashboard(pid, scope, lb) {
    const mds = scopeMds(scope);
    const S = K.playerStats(mds);
    const s = S[pid];
    const me = lb.find((r) => r.player === pid);
    const header = `<div class="row between"><h2>${me ? `<span class="rank-big">${me.rank}.</span> ` : ''}${esc(pname(pid))}</h2><button class="link" data-act="renamePlayer" data-id="${pid}">Umbenennen</button></div>
      ${me ? `<p class="small muted" style="margin-top:-6px">Platz ${me.rank} mit ${me.points} Punkten${dropOn(scope) && me.dropped ? ` (gesamt ${me.total}, ${me.dropped} gestrichen)` : ''}</p>` : ''}`;
    if (!s || !s.games) {
      const used = db.matchdays.some((m) => m.teams.some((t) => t.players.includes(pid)));
      return header + `<div class="card" style="margin-top:12px"><p class="muted">Noch keine Spiele in diesem Zeitraum.</p></div>
        ${used ? '' : `<button class="btn danger block" data-act="deletePlayer" data-id="${pid}">Spieler löschen</button>`}`;
    }
    const h2h = Object.entries(s.h2h).map(([o, h]) => Object.assign({ o }, h)).sort((a, b) => b.games - a.games);
    const partners = Object.entries(s.partners).map(([o, h]) => Object.assign({ o }, h)).sort((a, b) => b.games - a.games);
    const mostOpp = h2h[0], mostPartner = partners[0];
    // Punkte mit Abzug = Wertung nach Streichregel (je Saison beste Spieltage − 3)
    const withDrop = K.leaderboard(mds, { dropWorst: K.DROP_WORST }).find((r) => r.player === pid);
    const tile = (val, label, sub) => `<div class="stat"><b>${val}</b><span>${label}</span>${sub ? `<em>${sub}</em>` : ''}</div>`;
    const who = (label, x) => tile(x ? esc(pname(x.o)) : '–', label, x ? `${x.games} Spiele · ${x.wins} Siege · ${pct(x.wins, x.games)}` : '');
    return header + `
      <div class="card" style="margin-top:12px"><div class="stats">
        ${tile(me ? me.rank + '.' : '–', 'Rang')}
        ${tile(s.points, 'Punkte')}
        ${tile(withDrop ? withDrop.points : 0, 'Punkte mit Abzug (−3)')}
        ${tile(s.days, 'Spieltage')}
        ${tile(`${s.gf}:${s.ga}`, 'Tore')}
        ${tile(`${s.wins}–${s.games - s.wins}`, 'Siege–Niederlagen')}
        ${tile(pct(s.wins, s.games), 'Siegquote')}
        ${who('Häufigster Partner', mostPartner)}
        ${who('Häufigster Gegner', mostOpp)}
      </div></div>
      <h3>Head-to-Head</h3>
      <div class="card scroll-x"><table class="tbl"><thead><tr><th></th><th>Gegner</th><th>Sp</th><th>S</th><th>N</th><th>Tore</th><th>Quote</th></tr></thead><tbody>
        ${h2h.map((h) => `<tr class="clickable" data-act="openPlayer" data-id="${h.o}"><td></td><td>${esc(pname(h.o))}</td><td>${h.games}</td><td>${h.wins}</td><td>${h.games - h.wins}</td><td>${h.gf}:${h.ga}</td><td>${pct(h.wins, h.games)}</td></tr>`).join('')}
      </tbody></table></div>`;
  }

  // ---------- Mehr: Saison, Verlauf, Daten ----------
  function viewMore() {
    const s = activeSeason();
    const seasons = db.seasons.slice().reverse();
    const fin = finishedMds();
    const m = meta();
    return `<h2>Mehr</h2>
      <h3>Saison</h3>
      <div class="card stack">
        ${s ? `<p><b>${esc(s.name)}</b> läuft seit ${fmtDate(s.start)} · ${db.matchdays.filter((x) => x.finished && x.seasonId === s.id).length} Spieltag(e)</p>
          <button class="btn block" data-act="endSeason">Saison beenden</button>`
        : `<p class="muted">Keine aktive Saison. Beim nächsten Spieltag wird automatisch eine neue gestartet, oder jetzt selbst:</p>
          <div class="row"><input type="text" id="s-name" placeholder="Name, z. B. Saison ${db.seasons.length + 1}" maxlength="30"><button class="btn soft" data-act="newSeason">Starten</button></div>`}
        ${seasons.filter((x) => x.end).length ? `<p class="small muted">Frühere: ${seasons.filter((x) => x.end).map((x) => `${esc(x.name)} (${fmtDate(x.start)}–${fmtDate(x.end)})`).join(', ')}</p>` : ''}
      </div>
      <h3>Verlauf</h3>
      <div class="card">${fin.length ? `<ul class="list">${fin.map(mdListItem).join('')}</ul>` : '<p class="muted">Noch keine abgeschlossenen Spieltage.</p>'}</div>
      <h3>Daten & Sicherung</h3>
      <div class="card stack">
        ${serverMode
          ? `<p class="small">PC-Betrieb: Alle Daten werden direkt in der <b>Datenbank im Docker-Container</b> auf diesem PC gespeichert${serverDown ? ' <b>(gerade nicht erreichbar!)</b>' : ''}. Handy-Sicherungen hier importieren. Der Export bringt den aktuellen Stand aufs Handy.</p>`
          : '<p class="small">Handy-Betrieb: Alle Daten liegen <b>nur auf diesem Gerät</b>. Nichts wird ins Internet übertragen. Nach jedem Spieltag eine Sicherung exportieren und am PC importieren.</p>'}
        <p class="small muted">Letzte Sicherung: ${m.lastExport ? new Date(m.lastExport).toLocaleString('de-DE') : 'noch nie'}</p>
        <button class="btn primary block" data-act="export">Komplette Sicherung exportieren</button>
        <button class="btn block" data-act="importPick">Datei importieren (Sicherung oder Spieltag)</button>
        <input type="file" id="import-file" accept="application/json,.json" hidden data-change="importFile">
        <p class="small muted">Beim Import fragt die App bei unbekannten Namen nach, wer das ist.</p>
      </div>
      ${backupReminder()}
      <h3>Datenschutz</h3>
      <div class="card"><p class="small">Nur Vornamen eintragen. Keine Nachnamen, Kontakte oder Fotos.</p></div>
      ${serverMode ? '' : '<button class="btn danger block" data-act="wipe">Alle Daten auf diesem Gerät löschen</button>'}
      <p class="small muted" style="text-align:center;margin-top:16px">Kickerliga ${APP_VERSION}</p>`;
  }

  function viewHistory(id) {
    const md = db.matchdays.find((m) => m.id === id);
    if (!md) { ui.historyId = null; return viewMore(); }
    const rows = md.teams.slice().sort((a, b) => (md.placements || {})[a.no] - (md.placements || {})[b.no]);
    const games = md.games.slice().sort((a, b) => a.order - b.order);
    const justDone = ui.justFinished === md.id;
    return `<button class="link" data-act="closeHistory">‹ ${justDone ? 'Zur Übersicht' : 'Zurück'}</button>
      ${justDone ? `<div class="note" style="margin:6px 0 12px"><b>Spieltag abgeschlossen.</b> ${serverMode ? 'Gespeichert in der PC-Datenbank, die Rangliste ist aktualisiert.' : 'Jetzt unten „Spieltag teilen“ und an die Turnierleitung schicken bzw. selbst sichern.'}</div>` : ''}
      <h2>Spieltag ${fmtDate(md.date)}</h2><p class="small muted" style="margin-top:-8px">${formatName(md.format)} · ${md.teams.length} Teams · bis ${md.goals || 5} Tore · ${esc((db.seasons.find((s) => s.id === md.seasonId) || {}).name || '')}</p>
      <h3>Endstand</h3><div class="card"><ul class="list place-list">${rows.map((t) => `<li><span class="place">${md.placements[t.no]}.</span><div class="grow"><b>${teamPlayers(md, t.no)}</b><div class="small muted">${tName(t.no)}</div></div><b>${K.points(md.placements[t.no])} P.</b></li>`).join('')}</ul></div>
      <h3>Spiele</h3><div class="card"><ul class="list">${games.map((g) => `<li><div class="grow">${teamPlayers(md, g.t1)} – ${teamPlayers(md, g.t2)}<div class="small muted">${tName(g.t1)} – ${tName(g.t2)} · ${esc(g.round || g.label)}</div></div><span class="score">${g.g1}:${g.g2}</span></li>`).join('')}</ul></div>
      <div class="stack">
        <button class="btn primary block" data-act="shareMd" data-id="${md.id}">Diesen Spieltag als Datei teilen</button>
        <button class="btn block" data-act="reopenMd" data-id="${md.id}">Wieder öffnen (Ergebnisse/Teams korrigieren)</button>
        <button class="btn danger block" data-act="deleteMd" data-id="${md.id}">Spieltag löschen</button>
      </div>`;
  }

  // ---------- Aktionen ----------
  function addPlayerByName(raw) {
    const name = String(raw || '').trim().replace(/\s+/g, ' ');
    if (!name) { toast('Bitte einen Vornamen eingeben'); return null; }
    if (name.length > 20) { toast('Name zu lang'); return null; }
    if (db.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) { toast(`„${name}“ gibt es schon`); return null; }
    const p = { id: uid(), name, createdAt: Date.now(), updatedAt: Date.now() };
    db.players.push(p); save();
    return p;
  }

  function ensureSeason(date) {
    let s = activeSeason();
    if (!s) {
      s = { id: uid(), name: 'Saison ' + (db.seasons.length + 1), start: date, end: null, updatedAt: Date.now() };
      db.seasons.push(s);
      toast(`${s.name} gestartet`);
    }
    return s;
  }

  const ACT = {
    tab: (d) => { ui.tab = d.tab; ui.playerId = null; ui.historyId = null; toTop(); },
    closeSheet: (d, el, ev) => { if (ev && el.classList.contains('sheet-backdrop') && ev.target !== el) return false; closeSheet(); return false; },

    // Assistent
    wStart: () => { ui.wizard = { step: 1, date: today(), selected: [], teams: [], format: 'A', goals: 5 }; },
    wGoals: (d) => { ui.wizard.goals = +d.n; },
    wCancel: () => { ui.wizard = null; },
    wToggle: (d) => { const s = ui.wizard.selected, i = s.indexOf(d.id); if (i >= 0) s.splice(i, 1); else s.push(d.id); },
    wAdd: () => { const inp = $('#w-new'); const p = addPlayerByName(inp.value); if (p) ui.wizard.selected.push(p.id); },
    wBack: () => { ui.wizard.step--; },
    wNext: () => {
      const w = ui.wizard;
      if (w.step === 1) {
        const n = Math.ceil(w.selected.length / 2);
        if (w.teams.length !== n) w.teams = Array.from({ length: n }, (_, i) => w.teams[i] || { no: i + 1, a: '', b: '', joker: false });
        w.teams.forEach((t) => { if (w.selected.length % 2 === 0) t.joker = false; ['a', 'b'].forEach((k) => { if (t[k] && !w.selected.includes(t[k])) t[k] = ''; }); });
        w.step = 2; return;
      }
      if (w.step === 2) {
        const odd = w.selected.length % 2 === 1;
        if (odd && !w.teams.some((t) => t.joker)) return toast('Bitte ein Joker-Team markieren'), false;
        const all = []; let incomplete = false;
        w.teams.forEach((t) => { if (!t.a || (!t.joker && !t.b)) incomplete = true; all.push(t.a); if (!t.joker) all.push(t.b); });
        if (incomplete) return toast('Alle Teams vollständig eintragen'), false;
        if (new Set(all).size !== all.length) return toast('Eine Person ist doppelt eingetragen'), false;
        if (!K.formatBAllowed(w.teams.length)) w.format = 'A';
        w.step = 3; return;
      }
    },
    wFormat: (d) => { ui.wizard.format = d.f; },
    wJoker: (d) => { ui.wizard.teams.forEach((t) => { t.joker = t.no === +d.team ? !t.joker : false; if (t.joker) t.b = ''; }); },
    wCreate: () => {
      const w = ui.wizard;
      const season = ensureSeason(w.date);
      const teams = w.teams.map((t) => ({ no: t.no, players: t.joker ? [t.a] : [t.a, t.b], joker: !!t.joker }));
      const md = K.createMatchday({ id: uid(), date: w.date, seasonId: season.id, teams, format: w.format, goals: w.goals });
      db.matchdays.push(md); db.activeMatchdayId = md.id; ui.wizard = null; ui.mdView = 'tische';
      save(); toast('Spieltag gestartet');
    },

    // Spieltag
    mdView: (d) => { ui.mdView = d.v; },
    start: (d) => { const md = activeMd(); try { K.startGame(md, d.id, +d.table); save(); closeSheet(); } catch (e) { toast(e.message); } },
    skip: (d) => { const md = activeMd(); K.skipGame(md, d.id); save(); closeSheet(); toast('Übersprungen, kommt später wieder dran'); },
    unskip: () => { K.unskipAll(activeMd()); save(); },
    cancelGame: (d) => { K.cancelGame(activeMd(), d.id); save(); },
    away: (d) => { K.toggleAway(activeMd(), +d.team); save(); },
    openGame: (d) => { openGameSheet(d.id); return false; },
    pickGame: (d) => { pickGameSheet(+d.table); return false; },
    scoreWinner: (d) => { scoreState.winner = +d.i; const md = activeMd(); renderScoreSheet(md, md.games.find((g) => g.id === scoreState.id)); return false; },
    scoreLose: (d) => { scoreState.lose = +d.n; const md = activeMd(); renderScoreSheet(md, md.games.find((g) => g.id === scoreState.id)); return false; },
    scoreSave: () => {
      const md = activeMd(); const s = scoreState; const goals = md.goals || 5;
      const g1 = s.winner === 1 ? goals : s.lose, g2 = s.winner === 2 ? goals : s.lose;
      try {
        const prev = K.previewResult(md, s.id, g1, g2);
        if (prev.length && !confirm(`Durch diese Änderung ändern sich Paarungen.\nFolgende Spiele werden zurückgesetzt (Ergebnis gelöscht):\n\n${prev.map((g) => '• Spiel ' + (g.no || g.label) + (g.round ? ' – ' + g.round : '')).join('\n')}\n\nTrotzdem ändern?`)) return false;
        const resets = K.setResult(md, s.id, g1, g2);
        save(); closeSheet(); toast(resets.length ? `Gespeichert · ${resets.length} Folgespiel(e) zurückgesetzt` : 'Gespeichert');
      } catch (e) { toast(e.message); return false; }
    },
    clearResult: (d) => {
      const md = activeMd();
      const copy = JSON.parse(JSON.stringify(md));
      const n = K.clearResult(copy, d.id).length;
      if (!confirm('Ergebnis löschen? Das Spiel ist danach wieder offen.' + (n ? `\n${n} Folgespiel(e) werden dadurch ebenfalls zurückgesetzt.` : ''))) return false;
      K.clearResult(md, d.id); save(); toast('Ergebnis gelöscht');
    },
    planView: (d) => { ui.planView = d.v; },
    editTeam: (d) => { editTeamSheet(+d.team); return false; },
    saveTeam: (d) => {
      const md = activeMd(); const t = team(md, +d.team);
      const ps = [$('#te-0').value].concat(t.joker ? [] : [$('#te-1').value]);
      try { K.setTeamPlayers(md, +d.team, ps); save(); toast('Team korrigiert'); } catch (e) { toast(e.message); return false; }
    },
    lateSheet: () => { lateSel = []; lateSheet(); return false; },
    lateToggle: (d) => {
      const i = lateSel.indexOf(d.id);
      if (i >= 0) lateSel.splice(i, 1); else { if (lateSel.length >= +d.max) lateSel.shift(); lateSel.push(d.id); }
      lateSheet(); return false;
    },
    lateAdd: (d) => {
      const p = addPlayerByName($('#late-new').value);
      if (p) { if (lateSel.length >= +d.max) lateSel.shift(); lateSel.push(p.id); }
      lateSheet(); return false;
    },
    lateSave: () => {
      const md = activeMd();
      try {
        const r = K.addLate(md, lateSel.slice());
        lateSel = []; save();
        toast(r.type === 'joker' ? `${tName(r.team)} ist jetzt komplett` : `${tName(r.team)} hinzugefügt, Spiele hinten angehängt`);
      } catch (e) { toast(e.message); return false; }
    },
    simulate: () => {
      if (!confirm('TEST: Alle offenen Spiele dieses Spieltags mit Zufallsergebnissen füllen?\nNur zum Ausprobieren! Danach abschließen oder verwerfen.')) return false;
      K.simulateRest(activeMd()); save(); ui.mdView = 'tische'; toast('Zufallsergebnisse eingetragen');
    },
    reopenMd: (d) => {
      if (activeMd()) return toast('Erst den laufenden Spieltag abschließen'), false;
      const md = db.matchdays.find((m) => m.id === d.id);
      if (!confirm('Spieltag wieder öffnen, um Ergebnisse oder Teams zu korrigieren?\nDie Punkte zählen erst wieder, wenn du ihn erneut abschließt.')) return false;
      K.reopen(md); db.activeMatchdayId = md.id; ui.historyId = null; ui.tab = 'spieltag'; ui.mdView = 'gespielt'; save();
    },
    finish: () => {
      const md = activeMd();
      if (!confirm('Spieltag abschließen? Danach sind die Ergebnisse fest und die Punkte gehen in die Rangliste.')) return false;
      K.finish(md); md.finishedAt = Date.now(); db.activeMatchdayId = null; save();
      ui.justFinished = md.id; ui.tab = 'mehr'; ui.historyId = md.id; toTop();
    },
    discardMd: () => {
      if (!confirm('Diesen Spieltag wirklich verwerfen? Alle Ergebnisse dieses Abends gehen verloren.')) return false;
      const md = activeMd(); db.matchdays = db.matchdays.filter((m) => m !== md); db.activeMatchdayId = null; save();
    },

    // Rangliste / Spieler
    scope: (d, el) => { ui.scope = el.value; },
    openPlayer: (d) => { ui.tab = 'rangliste'; ui.playerId = d.id; if (window.innerWidth < 760) toTop(); },
    closePlayer: () => { ui.playerId = null; },
    addPlayer: () => { const inp = $('#p-new'); if (addPlayerByName(inp.value)) toast('Spieler angelegt'); },
    renamePlayer: (d) => {
      const p = player(d.id); const n = prompt('Neuer Name (nur Vorname):', p.name);
      if (n == null) return false;
      const name = n.trim();
      if (!name || name.length > 20) return toast('Ungültiger Name'), false;
      if (db.players.some((x) => x.id !== p.id && x.name.toLowerCase() === name.toLowerCase())) return toast('Name gibt es schon'), false;
      p.name = name; p.updatedAt = Date.now(); save();
    },
    deletePlayer: (d) => { if (!confirm('Spieler löschen?')) return false; db.players = db.players.filter((p) => p.id !== d.id); ui.playerId = null; save(); },

    // Mehr
    endSeason: () => {
      const s = activeSeason();
      if (activeMd()) return toast('Erst den laufenden Spieltag abschließen'), false;
      if (!confirm(`${s.name} beenden? Die Rangliste dieser Saison bleibt erhalten.`)) return false;
      s.end = today(); s.updatedAt = Date.now(); save(); toast(`${s.name} beendet`);
    },
    newSeason: () => {
      const name = ($('#s-name').value || '').trim() || 'Saison ' + (db.seasons.length + 1);
      db.seasons.push({ id: uid(), name, start: today(), end: null, updatedAt: Date.now() }); save(); toast(`${name} gestartet`);
    },
    openHistory: (d) => { ui.tab = 'mehr'; ui.historyId = d.id; ui.justFinished = null; toTop(); },
    closeHistory: () => { if (ui.justFinished) { ui.tab = 'spieltag'; } ui.historyId = null; ui.justFinished = null; },
    deleteMd: (d) => { if (!confirm('Diesen Spieltag endgültig löschen? Die Punkte verschwinden aus der Rangliste.')) return false; db.matchdays = db.matchdays.filter((m) => m.id !== d.id); ui.historyId = null; save(); },
    export: () => { exportData(); return false; },
    shareMd: (d) => { exportMatchday(d.id); return false; },
    dropMode: (d) => { setMeta({ dropWorst: d.on === '1' }); },
    importApply: () => applyImport(),
    importPick: () => { $('#import-file').click(); return false; },
    importFile: (d, el) => { const f = el.files && el.files[0]; if (f) importData(f); return false; },
    wipe: () => {
      if (!confirm('Wirklich ALLE Daten auf diesem Gerät löschen?')) return false;
      if (!confirm('Sicher? Das lässt sich nicht rückgängig machen. Vorher exportiert?')) return false;
      db = emptyDb(); save(); ui.wizard = null; toast('Alle Daten gelöscht');
    },
  };

  // ---------- Export / Import ----------
  // Handy/Tablet: Teilen-Menü (z. B. direkt an Signal). PC: normaler Download in den Download-Ordner.
  const isMobile = () => /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
  async function shareOrDownload(content, name, type, title) {
    const file = new File([content], name, { type });
    if (isMobile() && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title }); return true; }
      catch (e) { if (e && e.name === 'AbortError') return false; /* sonst unten herunterladen */ }
    }
    try {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      return true;
    } catch (e) { toast('Export fehlgeschlagen'); return false; }
  }

  async function exportData() {
    const ok = await shareOrDownload(JSON.stringify(db, null, 1), `kickerliga-sicherung-${today()}.json`, 'application/json', 'Kickerliga Sicherung');
    if (ok) { setMeta({ lastExport: Date.now() }); toast(isMobile() ? 'Sicherung erstellt' : 'Sicherung im Download-Ordner gespeichert'); render(); }
  }

  // Nur einen Spieltag teilen (z. B. die Vertretung schickt ihn per Signal). Enthält nur die Leute dieses Abends.
  async function exportMatchday(id) {
    const md = db.matchdays.find((m) => m.id === id);
    if (!md) return;
    const pids = new Set(md.teams.flatMap((t) => t.players));
    const payload = { version: 1, kind: 'spieltag', players: db.players.filter((p) => pids.has(p.id)), seasons: db.seasons.filter((s) => s.id === md.seasonId), matchdays: [md], activeMatchdayId: null, updatedAt: Date.now() };
    const ok = await shareOrDownload(JSON.stringify(payload), `kickerliga-spieltag-${md.date}.json`, 'application/json', 'Kickerliga Spieltag');
    if (ok) { setMeta({ lastExport: Date.now() }); toast('Spieltag-Datei erstellt'); render(); }
  }

  // ---------- Import mit Prüfung: Wer ist wer? ----------
  let importState = null;
  const norm = (s) => String(s || '').trim().toLowerCase();
  function importData(file) {
    const r = new FileReader();
    r.onload = () => {
      let inc;
      try { inc = JSON.parse(r.result); } catch (e) { return toast('Datei ist keine gültige Kickerliga-Datei'); }
      if (!inc || inc.version !== 1 || !Array.isArray(inc.players) || !Array.isArray(inc.matchdays)) return toast('Datei ist keine Kickerliga-Datei');
      inc.seasons = Array.isArray(inc.seasons) ? inc.seasons : [];
      const map = {};
      inc.players.forEach((p) => {
        if (db.players.some((x) => x.id === p.id)) { map[p.id] = p.id; return; }
        const same = db.players.find((x) => norm(x.name) === norm(p.name));
        map[p.id] = same ? same.id : '__new';
      });
      const needSeason = inc.matchdays.some((m) => !db.seasons.some((s) => s.id === m.seasonId));
      const act = activeSeason();
      const season = !needSeason ? null : db.seasons.length ? (act || db.seasons[db.seasons.length - 1]).id : '__file';
      importState = { inc, map, season };
      importSheet();
    };
    r.readAsText(file);
  }

  function importSheet() {
    const { inc, map, season } = importState;
    const unknown = inc.players.filter((p) => !db.players.some((x) => x.id === p.id));
    const mdNew = inc.matchdays.filter((m) => !db.matchdays.some((x) => x.id === m.id)).length;
    const mdUpd = inc.matchdays.filter((m) => { const x = db.matchdays.find((y) => y.id === m.id); return x && (m.updatedAt || 0) > (x.updatedAt || 0); }).length;
    const sorted = db.players.slice().sort((a, b) => a.name.localeCompare(b.name, 'de'));
    const opts = (pid) => `<option value="__new" ${map[pid] === '__new' ? 'selected' : ''}>Neu anlegen</option>` +
      sorted.map((x) => `<option value="${x.id}" ${map[pid] === x.id ? 'selected' : ''}>ist ${esc(x.name)}</option>`).join('');
    sheet(`<h3>Import prüfen</h3>
      <p class="small">${mdNew} neue${mdUpd ? `, ${mdUpd} geänderte` : ''} Spieltag(e) · ${inc.players.length} Spieler in der Datei</p>
      ${unknown.length ? `<p class="small muted">Diese Namen kommen von einem anderen Gerät. Bitte prüfen, wer das jeweils ist. Vorschläge nach gleichem Vornamen sind schon ausgewählt:</p>
        <ul class="list">${unknown.map((p) => `<li><div class="grow"><b>${esc(p.name)}</b><div class="small muted">${map[p.id] === '__new' ? 'kein Treffer' : 'Vorschlag'}</div></div>
          <select data-change="impMap" data-pid="${p.id}" style="max-width:58%">${opts(p.id)}</select></li>`).join('')}</ul>`
        : '<p class="small muted">Alle Spieler sind schon bekannt.</p>'}
      ${season ? `<p class="small muted" style="margin-top:12px">Neue Spieltage eintragen in:</p>
        <select data-change="impSeason">${db.seasons.slice().reverse().map((s) => `<option value="${s.id}" ${season === s.id ? 'selected' : ''}>${esc(s.name)}${s.end ? '' : ' (aktuell)'}</option>`).join('')}
        <option value="__file" ${season === '__file' ? 'selected' : ''}>Saison aus der Datei übernehmen</option></select>` : ''}
      <div class="btn-row" style="margin-top:14px"><button class="btn" data-act="closeSheet">Abbrechen</button><button class="btn primary" data-act="importApply">Importieren</button></div>`);
  }

  function applyImport() {
    const { inc, map, season } = importState;
    const resolve = (pid) => (map[pid] && map[pid] !== '__new' ? map[pid] : pid);
    for (const m of inc.matchdays) {
      const all = m.teams.flatMap((t) => t.players.map(resolve));
      if (new Set(all).size !== all.length) { toast(`Spieltag ${fmtDate(m.date)}: zwei Namen zeigen auf dieselbe Person`); return false; }
    }
    let nP = 0, nM = 0;
    inc.players.forEach((p) => {
      const own = db.players.find((x) => x.id === p.id);
      if (own) { if ((p.updatedAt || 0) > (own.updatedAt || 0)) { own.name = p.name; own.updatedAt = p.updatedAt; } return; }
      if (map[p.id] !== '__new') return;
      let name = p.name, i = 2;
      while (db.players.some((x) => norm(x.name) === norm(name))) name = `${p.name} (${i++})`;
      db.players.push(Object.assign({}, p, { name })); nP++;
    });
    const hadActive = !!activeSeason();
    if (season === '__file') inc.seasons.forEach((s) => {
      if (db.seasons.some((x) => x.id === s.id)) return;
      const c = Object.assign({}, s);
      if (hadActive && !c.end) c.end = today(); // die eigene laufende Saison bleibt die aktuelle
      db.seasons.push(c);
    });
    const seasonOf = (sid) => (db.seasons.some((s) => s.id === sid) ? sid : season && season !== '__file' ? season : sid);
    inc.matchdays.forEach((m0) => {
      const m = JSON.parse(JSON.stringify(m0));
      m.teams.forEach((t) => (t.players = t.players.map(resolve)));
      m.games.forEach((g) => { if (g.p1) g.p1 = g.p1.map(resolve); if (g.p2) g.p2 = g.p2.map(resolve); }); // Spiel-Besetzung mit umschreiben
      m.seasonId = seasonOf(m.seasonId);
      const i = db.matchdays.findIndex((x) => x.id === m.id);
      if (i < 0) { db.matchdays.push(m); nM++; }
      else if ((m.updatedAt || 0) > (db.matchdays[i].updatedAt || 0)) { db.matchdays[i] = m; nM++; }
    });
    if (!db.activeMatchdayId && inc.activeMatchdayId && db.matchdays.some((m) => m.id === inc.activeMatchdayId && !m.finished)) db.activeMatchdayId = inc.activeMatchdayId;
    const open = db.seasons.filter((s) => !s.end);
    if (open.length > 1) open.slice(1).forEach((s) => (s.end = today()));
    importState = null;
    save();
    toast(`Importiert: ${nM} Spieltag(e), ${nP} neue Spieler`);
  }

  // ---------- Events ----------
  document.addEventListener('click', (ev) => {
    const tabBtn = ev.target.closest('#tabbar button');
    if (tabBtn) { ACT.tab(tabBtn.dataset); render(); return; }
    const el = ev.target.closest('[data-act]');
    if (!el) return;
    const fn = ACT[el.dataset.act];
    if (!fn) return;
    if (el.classList.contains('sheet-backdrop') && ev.target !== el) return;
    const res = fn(el.dataset, el, ev);
    if (res !== false) { closeSheet(); render(); }
  });
  document.addEventListener('change', (ev) => {
    const el = ev.target.closest('[data-change]');
    if (!el) return;
    const k = el.dataset.change;
    if (k === 'wDate') { ui.wizard.date = el.value || today(); return; }
    if (k === 'wTeamSel') { const t = ui.wizard.teams.find((x) => x.no === +el.dataset.team); t[el.dataset.slot] = el.value; render(); return; }
    if (k === 'scope') { ui.scope = el.value; render(); return; }
    if (k === 'importFile') { ACT.importFile(el.dataset, el); el.value = ''; }
    if (k === 'impMap' && importState) importState.map[el.dataset.pid] = el.value;
    if (k === 'impSeason' && importState) importState.season = el.value;
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter') return;
    if (ev.target.id === 'w-new') { ACT.wAdd(); render(); setTimeout(() => $('#w-new') && $('#w-new').focus(), 0); }
    if (ev.target.id === 'p-new') { ACT.addPlayer(); render(); }
  });
  // Reparatur: Spiel-Besetzungen, die auf unbekannte Spieler zeigen (z. B. aus einem älteren Import),
  // werden anhand des Teams an derselben Stelle korrigiert bzw. verworfen (dann zählt die Team-Besetzung).
  function repairSnapshots() {
    const known = new Set(db.players.map((p) => p.id));
    let changed = false;
    db.matchdays.forEach((m) => m.games.forEach((g) => ['p1', 'p2'].forEach((k, i) => {
      const snap = g[k];
      if (!snap || snap.every((p) => known.has(p))) return;
      const t = m.teams.find((x) => x.no === (i === 0 ? g.t1 : g.t2));
      g[k] = t && t.players.length === snap.length ? t.players.slice() : null;
      changed = true;
    })));
    if (changed) db.matchdays.forEach((m) => (m.updatedAt = Date.now()));
    return changed;
  }

  // iPhone-Home-Bildschirm-App: meldet beim Start eine zu kleine Höhe (Leiste sitzt dann zu weit oben).
  // Darum Höhe selbst setzen – auf dem iPhone als App mindestens die echte Bildschirmhöhe – und mehrfach nachmessen.
  function setAppHeight() {
    let h = window.innerHeight;
    const standalone = navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
    if (standalone && /iPhone|iPod/.test(navigator.userAgent)) {
      const portrait = window.matchMedia ? matchMedia('(orientation: portrait)').matches : true;
      h = Math.max(h, portrait ? screen.height : screen.width);
    }
    document.documentElement.style.setProperty('--app-h', h + 'px');
  }
  setAppHeight();
  ['resize', 'orientationchange', 'pageshow', 'load'].forEach((ev) => window.addEventListener(ev, setAppHeight));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) setAppHeight(); });
  [50, 300, 1000, 2500].forEach((ms) => setTimeout(setAppHeight, ms));

  // ---------- Start ----------
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    // Neue Version: sw.js nie aus dem Browser-Cache holen, und sobald die neue Version übernimmt, einmal neu laden
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded || activeMd() && document.querySelector('.sheet')) return; // nicht mitten in einer Eingabe
      reloaded = true; location.reload();
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => r.update()).catch(() => {});
  }
  if (repairSnapshots()) save();
  render();
  detectServer();
})();
