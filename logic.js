/* Kickerliga – Turnier-Logik (ohne Oberfläche, im Browser und in Node testbar).
   Regeln: siehe 00_Projektplan/02_Turnierregeln.md */
(function (root) {
  'use strict';
  const K = {};

  // ---------- Grundregeln ----------
  K.points = (place) => Math.max(0, 11 - place);
  K.GOAL_OPTIONS = [5, 6];
  K.validScore = (a, b, goals = 5) =>
    Number.isInteger(a) && Number.isInteger(b) &&
    ((a === goals && b >= 0 && b < goals) || (b === goals && a >= 0 && a < goals));
  K.FORMAT_B_MIN = 8;
  K.FORMAT_B_MAX = 12;
  K.formatBAllowed = (teamCount) => teamCount >= K.FORMAT_B_MIN && teamCount <= K.FORMAT_B_MAX;

  // ---------- Alle gegen alle: Paarungen + faire Reihenfolge ----------
  K.allPairs = (items) => {
    const out = [];
    for (let i = 0; i < items.length; i++)
      for (let j = i + 1; j < items.length; j++) out.push([items[i], items[j]]);
    return out;
  };

  // Ordnet Spiele so, dass bei 2 Tischen niemand direkt hintereinander ran muss
  // und alle gleichmäßig oft spielen (gierig: größte Pause zuerst, dann wenigste Spiele).
  K.fairOrder = (pairs) => {
    const rem = pairs.map((p, i) => ({ p, i }));
    const out = [], last = {}, played = {};
    while (rem.length) {
      const k = out.length;
      let bestIdx = 0, best = null;
      rem.forEach((r, idx) => {
        const gap = Math.min(...r.p.map((t) => (last[t] === undefined ? 99 : k - last[t])));
        const pl = r.p.reduce((s, t) => s + (played[t] || 0), 0);
        const score = [Math.min(gap, 3), -pl, -r.i];
        if (!best || cmpTuple(score, best) > 0) { best = score; bestIdx = idx; }
      });
      const [chosen] = rem.splice(bestIdx, 1);
      chosen.p.forEach((t) => { last[t] = k; played[t] = (played[t] || 0) + 1; });
      out.push(chosen.p);
    }
    return out;
  };
  function cmpTuple(a, b) {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
    return 0;
  }

  // ---------- Tabelle (Siege → Tordifferenz → direkter Vergleich) ----------
  function statRows(teamNos, games) {
    const rows = {};
    teamNos.forEach((t) => (rows[t] = { team: t, played: 0, wins: 0, losses: 0, gf: 0, ga: 0, diff: 0 }));
    games.forEach((g) => {
      if (g.status !== 'done' || !(g.t1 in rows) || !(g.t2 in rows)) return;
      add(rows[g.t1], g.g1, g.g2);
      add(rows[g.t2], g.g2, g.g1);
    });
    return Object.values(rows);
    function add(r, f, a) {
      r.played++; r.gf += f; r.ga += a; r.diff = r.gf - r.ga;
      if (f > a) r.wins++; else r.losses++;
    }
  }

  K.standings = (teamNos, games) => {
    const rows = statRows(teamNos, games);
    rows.sort((a, b) => b.wins - a.wins || b.diff - a.diff);
    const out = [];
    for (let i = 0; i < rows.length;) {
      let j = i;
      while (j + 1 < rows.length && rows[j + 1].wins === rows[i].wins && rows[j + 1].diff === rows[i].diff) j++;
      const block = rows.slice(i, j + 1);
      if (block.length > 1) {
        const ids = block.map((r) => r.team);
        const mini = {};
        statRows(ids, games).forEach((m) => (mini[m.team] = m));
        block.sort((a, b) =>
          mini[b.team].wins - mini[a.team].wins ||
          mini[b.team].diff - mini[a.team].diff ||
          a.team - b.team);
        // Kennzeichnen, wenn auch der direkte Vergleich nicht entscheidet
        for (let k = 0; k + 1 < block.length; k++) {
          const x = mini[block[k].team], y = mini[block[k + 1].team];
          if (x.wins === y.wins && x.diff === y.diff) { block[k].tie = true; block[k + 1].tie = true; }
        }
      }
      out.push(...block);
      i = j + 1;
    }
    return out;
  };

  // ---------- Doppel-K.-o. (8 Teams), Nummerierung laut Regelwerk ----------
  const KO = [
    { no: 1, round: 'Unteres Bracket · Runde 1', a: 'gB3', b: 'gA4' },
    { no: 2, round: 'Unteres Bracket · Runde 1', a: 'gA3', b: 'gB4' },
    { no: 3, round: 'Oberes Bracket · Runde 1', a: 'gB1', b: 'gA2' },
    { no: 4, round: 'Oberes Bracket · Runde 1', a: 'gA1', b: 'gB2' },
    { no: 5, round: 'Spiel um Platz 7', a: 'L1', b: 'L2', place: [7, 8] },
    { no: 6, round: 'Unteres Bracket · Runde 2', a: 'L3', b: 'W1' },
    { no: 7, round: 'Unteres Bracket · Runde 2', a: 'L4', b: 'W2' },
    { no: 8, round: 'Oberes Bracket · Finale', a: 'W3', b: 'W4' },
    { no: 9, round: 'Spiel um Platz 5', a: 'L6', b: 'L7', place: [5, 6] },
    { no: 10, round: 'Unteres Bracket · Runde 3', a: 'W6', b: 'W7', place: [null, 4] },
    { no: 11, round: 'Unteres Bracket · Finale', a: 'L8', b: 'W10', place: [null, 3] },
    { no: 12, round: 'Großes Finale', a: 'W8', b: 'W11', place: [1, 2] },
  ];
  K.KO = KO;

  // ---------- Spieltag anlegen ----------
  // teams: [{ no, players: [id, id] | [id], joker: bool }]
  K.createMatchday = ({ id, date, seasonId, teams, format, goals = 5 }) => {
    if (!K.GOAL_OPTIONS.includes(goals)) throw new Error('Spiel geht bis 5 oder 6 Tore');
    const nos = teams.map((t) => t.no).sort((a, b) => a - b);
    const md = { id, date, seasonId, format, goals, teams, games: [], unavailable: [], finished: false, placements: null, createdAt: Date.now(), updatedAt: Date.now() };
    let order = 0;
    const mk = (o) => md.games.push(Object.assign({ status: 'pending', table: null, deferred: false, t1: null, t2: null, g1: null, g2: null, order: order++ }, o));

    if (format === 'A') {
      K.fairOrder(K.allPairs(nos)).forEach((p, i) => mk({ id: 'A' + (i + 1), phase: 'A', label: 'Spiel ' + (i + 1), t1: p[0], t2: p[1] }));
      return md;
    }
    if (!K.formatBAllowed(nos.length)) throw new Error('Format B nur mit 8 bis 12 Teams');
    const half = Math.floor(nos.length / 2);
    md.groups = { A: nos.slice(0, half), B: nos.slice(half) }; // Gruppe B bekommt bei ungerader Zahl das Team mehr
    const gPairs = K.allPairs(md.groups.A).concat(K.allPairs(md.groups.B));
    K.fairOrder(gPairs).forEach((p, i) => {
      const grp = md.groups.A.includes(p[0]) ? 'A' : 'B';
      mk({ id: 'G' + (i + 1), phase: 'G', group: grp, label: 'Gruppe ' + grp + ' · Spiel ' + (i + 1), t1: p[0], t2: p[1] });
    });
    // Ausgeschiedene nach der Gruppenphase (Plätze 9 ff.)
    const elim = [];
    ['A', 'B'].forEach((g) => { for (let r = 5; r <= md.groups[g].length; r++) elim.push('g' + g + r); });
    md.elim = elim;
    const pGames = elim.length >= 2 ? K.fairOrder(K.allPairs(elim)) : [];
    KO.forEach((d) => {
      mk({ id: 'K' + d.no, phase: 'K', no: d.no, label: 'Spiel ' + d.no, round: d.round, srcA: d.a, srcB: d.b, place: d.place || null });
      if (d.no === 4) pGames.forEach((p, i) => mk({ id: 'P' + (i + 1), phase: 'P', label: 'Platz 9+ · Spiel ' + (i + 1), round: 'Platzierung 9+', srcA: p[0], srcB: p[1] }));
    });
    K.resolve(md);
    return md;
  };

  K.groupStageDone = (md) => md.format === 'B' && md.games.filter((g) => g.phase === 'G').every((g) => g.status === 'done');
  K.groupTable = (md, grp) => K.standings(md.groups[grp], md.games.filter((g) => g.phase === 'G' && g.group === grp));

  K.winner = (g) => (g.status === 'done' ? (g.g1 > g.g2 ? g.t1 : g.t2) : null);
  K.loser = (g) => (g.status === 'done' ? (g.g1 > g.g2 ? g.t2 : g.t1) : null);

  // Füllt Teams in K.-o.- und Platzierungsspiele, sobald sie feststehen
  K.resolve = (md) => {
    if (md.format !== 'B') return [];
    const gDone = K.groupStageDone(md);
    const tables = gDone ? { A: K.groupTable(md, 'A'), B: K.groupTable(md, 'B') } : null;
    const byNo = {};
    md.games.filter((g) => g.phase === 'K').forEach((g) => (byNo[g.no] = g));
    const src = (s) => {
      if (s[0] === 'g') return tables ? (tables[s[1]][+s.slice(2) - 1] || {}).team ?? null : null;
      const ref = byNo[+s.slice(1)];
      return s[0] === 'W' ? K.winner(ref) : K.loser(ref);
    };
    // K-Spiele hängen nur von kleineren Nummern ab → in Nummernfolge auflösen.
    // Hat sich eine Paarung durch eine Korrektur geändert, wird das Folgespiel zurückgesetzt.
    const resets = [];
    md.games.filter((g) => g.phase === 'K' || g.phase === 'P')
      .sort((a, b) => (a.phase === b.phase ? (a.no || a.order) - (b.no || b.order) : a.phase === 'K' ? -1 : 1))
      .forEach((g) => {
        const a = src(g.srcA), b = src(g.srcB);
        if (g.status !== 'pending' && (g.t1 !== a || g.t2 !== b)) {
          resets.push(g.id);
          g.status = 'pending'; g.g1 = null; g.g2 = null; g.table = null; g.p1 = null; g.p2 = null;
        }
        if (g.status === 'pending') { g.t1 = a; g.t2 = b; }
      });
    return resets;
  };

  // ---------- Warteschlange ----------
  K.busyTeams = (md) => {
    const s = new Set();
    md.games.forEach((g) => { if (g.status === 'running') { s.add(g.t1); s.add(g.t2); } });
    return s;
  };
  K.isReady = (g) => g.status === 'pending' && g.t1 != null && g.t2 != null;
  K.isPlayableNow = (md, g) => {
    if (!K.isReady(g)) return false;
    const busy = K.busyTeams(md);
    const away = new Set(md.unavailable);
    return !busy.has(g.t1) && !busy.has(g.t2) && !away.has(g.t1) && !away.has(g.t2);
  };
  K.candidates = (md) => md.games.filter((g) => K.isPlayableNow(md, g)).sort((a, b) => a.order - b.order);
  K.suggestion = (md) => K.candidates(md).find((g) => !g.deferred) || null;

  K.freeTables = (md) => [1, 2].filter((t) => !md.games.some((g) => g.status === 'running' && g.table === t));

  K.startGame = (md, gameId, table) => {
    const g = md.games.find((x) => x.id === gameId);
    if (!g || !K.isPlayableNow(md, g)) throw new Error('Spiel kann gerade nicht starten');
    if (!K.freeTables(md).includes(table)) throw new Error('Tisch ist belegt');
    g.status = 'running'; g.table = table;
    md.games.forEach((x) => (x.deferred = false)); // übersprungene Spiele kommen wieder in Frage
    touch(md);
  };
  K.skipGame = (md, gameId) => { const g = md.games.find((x) => x.id === gameId); if (g) g.deferred = true; touch(md); };
  K.unskipAll = (md) => { md.games.forEach((x) => (x.deferred = false)); touch(md); };
  K.cancelGame = (md, gameId) => {
    const g = md.games.find((x) => x.id === gameId);
    if (g && g.status === 'running') { g.status = 'pending'; g.table = null; }
    touch(md);
  };
  K.toggleAway = (md, teamNo) => {
    const i = md.unavailable.indexOf(teamNo);
    if (i >= 0) md.unavailable.splice(i, 1); else md.unavailable.push(teamNo);
    touch(md);
  };

  // Ergebnisse dürfen jederzeit korrigiert werden, solange der Spieltag offen ist
  // (abgeschlossene Spieltage vorher mit K.reopen wieder öffnen).
  K.canEdit = (md) => !md.finished;

  // Trägt ein Ergebnis ein bzw. korrigiert es. Rückgabe: IDs der Folgespiele, die wegen
  // geänderter Paarung zurückgesetzt wurden.
  K.setResult = (md, gameId, g1, g2) => {
    const g = md.games.find((x) => x.id === gameId);
    if (!g) throw new Error('Spiel nicht gefunden');
    const goals = md.goals || 5;
    if (!K.validScore(g1, g2, goals)) throw new Error(`Ein Team muss genau ${goals} Tore haben, das andere 0 bis ${goals - 1}`);
    if (!K.canEdit(md, g)) throw new Error('Spieltag ist abgeschlossen');
    g.g1 = g1; g.g2 = g2; g.status = 'done'; g.table = null;
    // Wer hat dieses Spiel wirklich gespielt? (wichtig für Nachzügler im Joker-Team)
    const tp = (no) => (md.teams.find((t) => t.no === no) || { players: [] }).players.slice();
    if (!g.p1) g.p1 = tp(g.t1);
    if (!g.p2) g.p2 = tp(g.t2);
    const resets = K.resolve(md);
    touch(md);
    return resets;
  };

  // Vorschau: Welche Folgespiele würden durch diese Korrektur zurückgesetzt?
  K.previewResult = (md, gameId, g1, g2) => {
    const copy = JSON.parse(JSON.stringify(md));
    return K.setResult(copy, gameId, g1, g2).map((id) => copy.games.find((x) => x.id === id));
  };

  // Ergebnis ganz löschen (Spiel wieder offen)
  K.clearResult = (md, gameId) => {
    const g = md.games.find((x) => x.id === gameId);
    if (!g || md.finished) return [];
    g.status = 'pending'; g.g1 = null; g.g2 = null; g.table = null; g.p1 = null; g.p2 = null;
    const resets = K.resolve(md);
    touch(md);
    return resets;
  };

  // Team-Besetzung korrigieren (falsche Person eingetragen). Steht eine gewählte Person schon in einem
  // anderen Team, wird getauscht: Sie kommt hierher, die verdrängte Person geht in das andere Team.
  // Korrektur = Fehler beheben, gilt also auch rückwirkend für schon gespielte Spiele.
  K.setTeamPlayers = (md, teamNo, players) => {
    const t = md.teams.find((x) => x.no === teamNo);
    if (!t) throw new Error('Team nicht gefunden');
    const need = t.joker ? 1 : 2;
    if (players.length !== need || players.some((p) => !p)) throw new Error('Team unvollständig');
    if (new Set(players).size !== players.length) throw new Error('Eine Person ist doppelt im Team');
    const old = t.players.slice();
    const removed = old.filter((p) => !players.includes(p));
    const map = {}; // alte ID → neue ID (für die gespeicherten Spiel-Besetzungen)
    players.filter((p) => !old.includes(p)).forEach((p) => {
      const u = md.teams.find((x) => x !== t && x.players.includes(p));
      const out = removed.shift();
      if (out) map[out] = p;
      if (u) {
        if (!out) throw new Error('Tausch nicht möglich');
        u.players[u.players.indexOf(p)] = out;
        map[p] = out;
      }
    });
    t.players = players.slice();
    const swap = (arr) => arr && arr.map((x) => (x in map ? map[x] : x));
    md.games.forEach((g) => { g.p1 = swap(g.p1); g.p2 = swap(g.p2); });
    touch(md);
  };

  // Darf noch jemand nachträglich dazukommen?
  K.canAddLate = (md) => {
    if (md.finished) return { ok: false, why: 'Spieltag ist abgeschlossen' };
    if (md.format === 'B' && K.groupStageDone(md)) return { ok: false, why: 'Die Gruppenphase ist schon vorbei' };
    if (md.format === 'B' && !md.teams.some((t) => t.joker) && md.teams.length >= K.FORMAT_B_MAX) return { ok: false, why: 'Format B geht nur bis 12 Teams' };
    return { ok: true };
  };

  // Nachzügler: 1 Person füllt ein vorhandenes Joker-Team (zählt erst ab jetzt) oder wird neues Joker-Team;
  // 2 Personen werden ein neues Team. Neue Teams bekommen ihre Spiele hinten angehängt.
  K.addLate = (md, players) => {
    const can = K.canAddLate(md);
    if (!can.ok) throw new Error(can.why);
    const inMd = md.teams.flatMap((t) => t.players);
    if (!players.length || players.length > 2 || players.some((p) => !p || inMd.includes(p)) || new Set(players).size !== players.length) throw new Error('Ungültige Auswahl');
    const joker = md.teams.find((t) => t.joker);
    if (players.length === 1 && joker) {
      joker.players.push(players[0]);
      joker.joker = false;
      joker.lateJoined = players[0];
      touch(md);
      return { type: 'joker', team: joker.no };
    }
    if (players.length === 2 && joker) throw new Error('Erst das Joker-Team auffüllen (1 Person), dann ggf. weitere');
    const no = Math.max(...md.teams.map((t) => t.no)) + 1;
    md.teams.push({ no, players: players.slice(), joker: players.length === 1, late: true });
    let order = Math.max(...md.games.map((g) => g.order)) + 1;
    const mk = (o) => md.games.push(Object.assign({ status: 'pending', table: null, deferred: false, g1: null, g2: null, order: order++ }, o));
    if (md.format === 'A') {
      const n = md.games.filter((g) => g.phase === 'A').length;
      md.teams.filter((t) => t.no !== no).forEach((t, i) => mk({ id: 'A' + (n + i + 1), phase: 'A', label: 'Spiel ' + (n + i + 1), t1: t.no, t2: no }));
    } else {
      const grp = md.groups.A.length <= md.groups.B.length ? 'A' : 'B'; // kleinere Gruppe, bei Gleichstand A
      const n = md.games.filter((g) => g.phase === 'G').length;
      md.groups[grp].forEach((t, i) => mk({ id: 'G' + (n + i + 1), phase: 'G', group: grp, label: 'Gruppe ' + grp + ' · Spiel ' + (n + i + 1), t1: t, t2: no }));
      md.groups[grp].push(no);
      // Plätze 9+ neu aufbauen (Gruppenphase läuft noch, also ist dort noch nichts gespielt)
      md.games = md.games.filter((g) => g.phase !== 'P');
      md.elim = [];
      ['A', 'B'].forEach((g) => { for (let r = 5; r <= md.groups[g].length; r++) md.elim.push('g' + g + r); });
      if (md.elim.length >= 2) K.fairOrder(K.allPairs(md.elim)).forEach((p, i) => mk({ id: 'P' + (i + 1), phase: 'P', label: 'Platz 9+ · Spiel ' + (i + 1), round: 'Platzierung 9+', srcA: p[0], srcB: p[1], t1: null, t2: null }));
      K.resolve(md);
    }
    K.reorderPending(md, md.format === 'A' ? 'A' : 'G');
    touch(md);
    return { type: 'team', team: no };
  };

  // Offene Spiele einer Phase neu sortieren, damit Teams mit weniger Spielen (z. B. Nachzügler) schnell
  // aufholen – aber nie direkt hintereinander spielen müssen. Gespielte/laufende Spiele bleiben, wie sie sind.
  K.reorderPending = (md, phase) => {
    const pend = md.games.filter((g) => g.phase === phase && g.status === 'pending').sort((a, b) => a.order - b.order);
    if (pend.length < 2) return;
    const slots = pend.map((g) => g.order);
    const played = {}, last = {};
    md.games.forEach((g) => {
      if (g.phase !== phase || g.status === 'pending') return;
      [g.t1, g.t2].forEach((t) => (played[t] = (played[t] || 0) + 1));
    });
    md.games.filter((g) => g.status === 'running').forEach((g) => { last[g.t1] = -1; last[g.t2] = -1; });
    const rem = pend.slice(), out = [];
    while (rem.length) {
      const k = out.length;
      let bestIdx = 0, best = null;
      rem.forEach((g, idx) => {
        const gap = Math.min(...[g.t1, g.t2].map((t) => (last[t] === undefined ? 99 : k - last[t])));
        const need = (played[g.t1] || 0) + (played[g.t2] || 0);
        const score = [Math.min(gap, 2), -need, -g.order];
        if (!best || cmpTuple(score, best) > 0) { best = score; bestIdx = idx; }
      });
      const [g] = rem.splice(bestIdx, 1);
      [g.t1, g.t2].forEach((t) => { last[t] = k; played[t] = (played[t] || 0) + 1; });
      out.push(g);
    }
    out.forEach((g, i) => (g.order = slots[i]));
  };

  // Abgeschlossenen Spieltag wieder öffnen (Punkte werden beim erneuten Abschließen neu berechnet)
  K.reopen = (md) => { md.finished = false; md.placements = null; touch(md); };

  // Nur zum Testen: alle offenen Spiele mit Zufallsergebnissen durchspielen (wie per Hand eingegeben)
  K.simulateRest = (md, rnd = Math.random) => {
    const goals = md.goals || 5;
    for (let guard = 0; guard < 500 && !K.allDone(md); guard++) {
      md.games.filter((g) => g.status === 'running').forEach((g) => K.cancelGame(md, g.id));
      md.unavailable = [];
      const g = md.games.filter(K.isReady).sort((a, b) => a.order - b.order)[0];
      if (!g) break;
      const lose = Math.floor(rnd() * goals);
      if (rnd() < 0.5) K.setResult(md, g.id, goals, lose); else K.setResult(md, g.id, lose, goals);
    }
  };

  K.allDone = (md) => md.games.length > 0 && md.games.every((g) => g.status === 'done');

  // ---------- Endplatzierung ----------
  // Rückgabe: { teamNo: platz } – nur vollständig, wenn alle Spiele gespielt sind
  K.placements = (md) => {
    const res = {};
    if (md.format === 'A') {
      K.standings(md.teams.map((t) => t.no), md.games).forEach((r, i) => (res[r.team] = i + 1));
      return res;
    }
    md.games.filter((g) => g.phase === 'K' && g.place && g.status === 'done').forEach((g) => {
      if (g.place[0]) res[K.winner(g)] = g.place[0];
      if (g.place[1]) res[K.loser(g)] = g.place[1];
    });
    if (K.groupStageDone(md) && md.elim.length) {
      const tables = { A: K.groupTable(md, 'A'), B: K.groupTable(md, 'B') };
      const teamOf = (s) => tables[s[1]][+s.slice(2) - 1].team;
      if (md.elim.length === 1) res[teamOf(md.elim[0])] = 9;
      else {
        const pg = md.games.filter((g) => g.phase === 'P');
        if (pg.every((g) => g.status === 'done'))
          K.standings(md.elim.map(teamOf), pg).forEach((r, i) => (res[r.team] = 9 + i));
      }
    }
    return res;
  };

  K.finish = (md) => {
    if (!K.allDone(md)) throw new Error('Es sind noch nicht alle Spiele gespielt');
    md.placements = K.placements(md);
    md.finished = true;
    touch(md);
  };

  // Punkte pro Person für einen abgeschlossenen Spieltag: { playerId: punkte }
  K.matchdayPoints = (md) => {
    const pts = {};
    if (!md.finished || !md.placements) return pts;
    md.teams.forEach((t) => {
      const place = md.placements[t.no];
      if (place == null) return;
      t.players.forEach((p) => (pts[p] = (pts[p] || 0) + K.points(place)));
    });
    return pts;
  };

  // ---------- Statistiken ----------
  // Liefert pro Spieler: Spiele, Siege, Tore, Head-to-Head, Partner, Punkte, Teilnahmen
  K.playerStats = (matchdays) => {
    const S = {};
    const get = (p) => (S[p] = S[p] || { games: 0, wins: 0, gf: 0, ga: 0, shutoutWins: 0, close: 0, points: 0, days: 0, h2h: {}, partners: {} });
    matchdays.forEach((md) => {
      if (!md.finished) return;
      const team = {};
      md.teams.forEach((t) => (team[t.no] = t));
      md.teams.forEach((t) => t.players.forEach((p) => get(p).days++));
      Object.entries(K.matchdayPoints(md)).forEach(([p, v]) => (get(p).points += v));
      md.games.forEach((g) => {
        if (g.status !== 'done' || !team[g.t1] || !team[g.t2]) return;
        // Gespeicherte Besetzung des Spiels nutzen (Nachzügler zählen erst ab ihrem ersten Spiel)
        const p1 = g.p1 || team[g.t1].players, p2 = g.p2 || team[g.t2].players;
        side(p1, p2, g.g1, g.g2);
        side(p2, p1, g.g2, g.g1);
      });
    });
    return S;
    function side(mine, theirs, f, a) {
      const me = { players: mine }, opp = { players: theirs };
      const won = f > a;
      me.players.forEach((p) => {
        const s = get(p);
        s.games++; s.gf += f; s.ga += a;
        if (won) s.wins++;
        if (won && a === 0) s.shutoutWins++;
        if (Math.abs(f - a) === 1) s.close++;
        opp.players.forEach((o) => {
          const h = (s.h2h[o] = s.h2h[o] || { games: 0, wins: 0, gf: 0, ga: 0 });
          h.games++; h.gf += f; h.ga += a; if (won) h.wins++;
        });
        me.players.forEach((q) => {
          if (q === p) return;
          const pt = (s.partners[q] = s.partners[q] || { games: 0, wins: 0 });
          pt.games++; if (won) pt.wins++;
        });
      });
    }
  };

  // Streichregel (per Schalter in der Rangliste, meist erst am Saisonende): Von N Spieltagen einer Saison
  // zählen nur die besten N − 3 Ergebnisse je Person. Fehltage zählen 0 und fallen zuerst weg.
  // Bei N ≤ 3 zählt dann nichts (bewusst so, der Schalter ist fürs Saisonende gedacht).
  K.DROP_WORST = 3;
  K.countedDays = (n, drop) => Math.max(n - drop, 0);

  // Rangliste: [{ player, points (= Wertung), total, dropped, ... , rank, tie }]
  K.leaderboard = (matchdays, opts = {}) => {
    const fin = matchdays.filter((m) => m.finished);
    const S = K.playerStats(fin);
    const drop = opts.dropWorst || 0;
    // Streichen gilt immer je Saison (bei „Alle Saisons“ wird jede Saison für sich gewertet und dann addiert)
    const bySeason = {};
    fin.forEach((md) => (bySeason[md.seasonId] = bySeason[md.seasonId] || []).push(md));
    const score = {};
    let counted = 0;
    Object.values(bySeason).forEach((mds) => {
      const c = K.countedDays(mds.length, drop);
      counted += c;
      const per = {};
      mds.forEach((md) => Object.entries(K.matchdayPoints(md)).forEach(([p, v]) => (per[p] = per[p] || []).push(v)));
      Object.entries(per).forEach(([p, list]) => {
        score[p] = (score[p] || 0) + list.sort((a, b) => b - a).slice(0, c).reduce((a, b) => a + b, 0);
      });
    });
    const rows = Object.entries(S).map(([player, s]) => {
      const sc = score[player] || 0;
      return Object.assign({ player }, s, { total: s.points, points: sc, dropped: s.points - sc });
    });
    rows.countedDays = counted; rows.totalDays = fin.length;
    rows.sort((a, b) => b.points - a.points || (b.wins / (b.games || 1)) - (a.wins / (a.games || 1)));
    rows.forEach((r, i) => {
      r.rank = i > 0 && rows[i - 1].points === r.points ? rows[i - 1].rank : i + 1;
    });
    rows.forEach((r) => (r.tie = rows.filter((x) => x.points === r.points).length > 1));
    return rows;
  };

  function touch(md) { md.updatedAt = Date.now(); }

  if (typeof module !== 'undefined' && module.exports) module.exports = K;
  else root.KickerLogic = K;
})(typeof window !== 'undefined' ? window : globalThis);
