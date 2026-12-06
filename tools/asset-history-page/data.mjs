// Builds the page's data file from Sleeper (plus optional pre-Sleeper records).
// Usage (repo root):  node tools/asset-history-page/data.mjs <out/league-data.json> [legacy.json]
// In a proxied sandbox, run with NODE_USE_ENV_PROXY=1 (and NODE_EXTRA_CA_CERTS if needed).
import fs from 'fs';
import { buildAssetHistory } from '../../src/lib/utils/helperFunctions/assetHistoryBuilder.js';
import { buildRankings } from '../../src/lib/utils/helperFunctions/assetRankings.js';
import { buildTeamHistory } from '../../src/lib/utils/helperFunctions/teamHistory.js';
import { leagueID } from '../../src/lib/utils/leagueInfo.js';

const [outPath, legacyPath] = process.argv.slice(2);
if(!outPath) { console.error('usage: node data.mjs <out.json> [legacy.json]'); process.exit(1); }
const L = String(leagueID);
const g = async (p) => { const r = await fetch('https://api.sleeper.app/v1/' + p); if(!r.ok) throw new Error(p); return r.json(); };
const legacy = legacyPath ? JSON.parse(fs.readFileSync(legacyPath, 'utf8')) : null;

const history = await buildAssetHistory(L, fetch, legacy ? {legacy} : {});

// team names per season (same rule as the site: team_name, else display name)
const map = {};
let id = L, currentSeason = null;
while(id && id != '0') {
    const [lg, users, rosters] = await Promise.all([g('league/' + id), g(`league/${id}/users`), g(`league/${id}/rosters`)]);
    const y = parseInt(lg.season);
    currentSeason ??= y;
    map[y] = {};
    const u = Object.fromEntries(users.map(x => [x.user_id, x]));
    for(const r of rosters) {
        const x = u[r.owner_id];
        map[y][r.roster_id] = {team: {name: x?.metadata?.team_name || x?.display_name || `Team ${r.roster_id}`, avatar: x?.avatar ? `https://sleepercdn.com/avatars/thumbs/${x.avatar}` : ''}, managers: [r.owner_id]};
    }
    id = lg.previous_league_id;
}
if(legacy) {
    for(const y in legacy.teamNames) {
        map[y] = {};
        for(const r in legacy.teamNames[y]) map[y][r] = {team: {name: legacy.teamNames[y][r], avatar: '', owner: legacy.owners?.[y]?.[r]}, managers: []};
    }
}

const all = await g('players/nfl');
const players = {};
for(const a of Object.values(history.assets)) {
    if(a.kind != 'player') continue;
    const p = all[a.playerID];
    if(p) players[a.playerID] = {fn: p.first_name, ln: p.last_name, pos: p.position, ...(p.team ? {t: p.team} : {})};
}
const positionOf = pid => all[pid]?.position || (/^[A-Z]{2,3}$/.test(pid) ? 'DEF' : null);
history.rankings = await buildRankings(history, L, fetch, {positionOf, keepInternals: true});
history.teamHistory = await buildTeamHistory(history, history.rankings, fetch, {positionOf, standings: legacy?.standings || {}, champions: legacy?.champions || []});
delete history.rankings.internals;
// players the team pages name who never moved in a recorded transaction
const L = history.teamHistory.league;
for(const t of [...Object.values(history.teamHistory.teams), {scorers: [...L.playerWeeks, ...L.playerSeasons, ...L.pickups, ...L.drops], franchisePlayers: []}]) {
    for(const k of [...t.scorers, ...t.franchisePlayers].map(x => x.player).concat(t.bestWeek ? [t.bestWeek.player] : [])) {
        const pid = k.slice(7), p = all[pid];
        if(p && !players[pid]) players[pid] = {fn: p.first_name, ln: p.last_name, pos: p.position, ...(p.team ? {t: p.team} : {})};
    }
}

const out = {history, players, leagueTeamManagers: {currentSeason, teamManagersMap: map, users: {}}, generated: new Date().toISOString()};
fs.mkdirSync(new URL('.', 'file://' + (outPath.startsWith('/') ? outPath : process.cwd() + '/' + outPath)), {recursive: true});
fs.writeFileSync(outPath, JSON.stringify(out));
console.log('wrote', outPath, fs.statSync(outPath).size, 'bytes,', Object.keys(players).length, 'players');
