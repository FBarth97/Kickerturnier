/* Kickerliga PC-Server: liefert die App aus und speichert den Stand in PostgreSQL.
   Läuft im Docker-Container, nur unter 127.0.0.1 erreichbar (siehe docker-compose.yml). */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const PORT = 8080;
const PUB = path.join(__dirname, 'public');
const MAX_BODY = 10 * 1024 * 1024;
const pool = new Pool({ max: 5 }); // PGHOST, PGUSER, PGPASSWORD, PGDATABASE kommen aus der Umgebung

const SCHEMA = `
create table if not exists players (
  id text primary key, name text not null, created_at bigint, updated_at bigint);
create table if not exists seasons (
  id text primary key, name text not null, start_date text, end_date text, updated_at bigint);
create table if not exists matchdays (
  id text primary key, match_date text, season_id text, format text, goals int,
  finished boolean not null default false, data jsonb not null, updated_at bigint);
create table if not exists team_members (
  matchday_id text references matchdays(id) on delete cascade, team_no int, player_id text, joker boolean,
  primary key (matchday_id, team_no, player_id));
create table if not exists games (
  matchday_id text references matchdays(id) on delete cascade, game_id text, phase text, label text,
  team1 int, team2 int, goals1 int, goals2 int, status text, primary key (matchday_id, game_id));
create table if not exists meta (key text primary key, value text);`;

async function initDb() {
  for (let i = 0; i < 30; i++) {
    try { await pool.query(SCHEMA); return; } catch (e) {
      console.log('Warte auf Datenbank …', e.code || e.message);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw new Error('Datenbank nicht erreichbar');
}

async function readState() {
  const [p, s, m, meta] = await Promise.all([
    pool.query('select * from players order by name'),
    pool.query('select * from seasons order by start_date, id'),
    pool.query('select data from matchdays order by match_date, id'),
    pool.query('select key, value from meta'),
  ]);
  const M = Object.fromEntries(meta.rows.map((r) => [r.key, r.value]));
  return {
    version: 1,
    players: p.rows.map((r) => ({ id: r.id, name: r.name, createdAt: Number(r.created_at), updatedAt: Number(r.updated_at) })),
    seasons: s.rows.map((r) => ({ id: r.id, name: r.name, start: r.start_date, end: r.end_date, updatedAt: Number(r.updated_at) })),
    matchdays: m.rows.map((r) => r.data),
    activeMatchdayId: M.activeMatchdayId || null,
    updatedAt: Number(M.updatedAt || 0),
  };
}

function validate(st) {
  if (!st || st.version !== 1) throw new Error('Version fehlt');
  for (const k of ['players', 'seasons', 'matchdays']) if (!Array.isArray(st[k])) throw new Error(k + ' fehlt');
  st.players.forEach((p) => { if (typeof p.id !== 'string' || typeof p.name !== 'string' || p.name.length > 40) throw new Error('Spieler ungültig'); });
  st.matchdays.forEach((m) => { if (typeof m.id !== 'string' || !Array.isArray(m.games) || !Array.isArray(m.teams)) throw new Error('Spieltag ungültig'); });
}

async function writeState(st) {
  validate(st);
  const c = await pool.connect();
  try {
    await c.query('begin');
    const cur = await c.query('select (select count(*) from players) + (select count(*) from matchdays) as n');
    if (Number(cur.rows[0].n) > 0 && !st.players.length && !st.matchdays.length) throw new Error('Leerer Stand wird nicht übernommen (Schutz vor Datenverlust)');

    const ids = (arr) => arr.map((x) => x.id);
    await c.query('delete from players where not (id = any($1))', [ids(st.players)]);
    for (const p of st.players)
      await c.query(`insert into players (id, name, created_at, updated_at) values ($1,$2,$3,$4)
        on conflict (id) do update set name = excluded.name, updated_at = excluded.updated_at`, [p.id, p.name, p.createdAt || 0, p.updatedAt || 0]);

    await c.query('delete from seasons where not (id = any($1))', [ids(st.seasons)]);
    for (const s of st.seasons)
      await c.query(`insert into seasons (id, name, start_date, end_date, updated_at) values ($1,$2,$3,$4,$5)
        on conflict (id) do update set name = excluded.name, start_date = excluded.start_date, end_date = excluded.end_date, updated_at = excluded.updated_at`,
      [s.id, s.name, s.start || null, s.end || null, s.updatedAt || 0]);

    await c.query('delete from matchdays where not (id = any($1))', [ids(st.matchdays)]);
    const known = Object.fromEntries((await c.query('select id, updated_at from matchdays')).rows.map((r) => [r.id, Number(r.updated_at)]));
    for (const m of st.matchdays) {
      if (known[m.id] === (m.updatedAt || 0)) continue; // unverändert
      await c.query(`insert into matchdays (id, match_date, season_id, format, goals, finished, data, updated_at) values ($1,$2,$3,$4,$5,$6,$7,$8)
        on conflict (id) do update set match_date = excluded.match_date, season_id = excluded.season_id, format = excluded.format,
        goals = excluded.goals, finished = excluded.finished, data = excluded.data, updated_at = excluded.updated_at`,
      [m.id, m.date, m.seasonId, m.format, m.goals || 5, !!m.finished, JSON.stringify(m), m.updatedAt || 0]);
      // Auswertbare Tabellen (für spätere Analysen am PC) neu schreiben
      await c.query('delete from team_members where matchday_id = $1', [m.id]);
      for (const t of m.teams) for (const pid of t.players)
        await c.query('insert into team_members values ($1,$2,$3,$4) on conflict do nothing', [m.id, t.no, pid, !!t.joker]);
      await c.query('delete from games where matchday_id = $1', [m.id]);
      for (const g of m.games)
        await c.query('insert into games values ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [m.id, g.id, g.phase, g.label, g.t1, g.t2, g.g1, g.g2, g.status]);
    }
    for (const [k, v] of [['activeMatchdayId', st.activeMatchdayId || ''], ['updatedAt', String(st.updatedAt || Date.now())]])
      await c.query('insert into meta values ($1,$2) on conflict (key) do update set value = excluded.value', [k, v]);
    await c.query('commit');
  } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.json': 'application/json' };

function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/api/state' && req.method === 'GET') return sendJson(res, 200, await readState());
    if (url.pathname === '/api/state' && req.method === 'PUT') {
      let size = 0; const chunks = [];
      for await (const ch of req) { size += ch.length; if (size > MAX_BODY) return sendJson(res, 413, { error: 'zu groß' }); chunks.push(ch); }
      await writeState(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      return sendJson(res, 200, { ok: true });
    }
    if (url.pathname === '/api/health') return sendJson(res, 200, { ok: true });
    if (url.pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'unbekannt' });

    let file = path.normalize(path.join(PUB, decodeURIComponent(url.pathname)));
    if (!file.startsWith(PUB)) { res.writeHead(403); return res.end(); }
    if (url.pathname.endsWith('/')) file = path.join(file, 'index.html');
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end('Nicht gefunden'); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(data);
    });
  } catch (e) {
    console.error(e.message);
    sendJson(res, 400, { error: e.message });
  }
}).listen(PORT, () => console.log('Kickerliga läuft auf Port ' + PORT));

initDb().then(() => console.log('Datenbank bereit')).catch((e) => { console.error(e.message); process.exit(1); });
