/**
 * Ranks draft picks and free-agent / waiver pickups across league history.
 *
 * Draft picks: points above replacement (PAR) per season since the pick, scored with the league's
 * own settings from Sleeper's season stat totals, compared with what picks around the same slot
 * usually produce. Pickups: points the player scored in that team's starting lineup, above a
 * replacement-level starter at his position, from the add until he left the roster (following him
 * into later seasons), from Sleeper's weekly matchups.
 *
 * Pure apart from fetchFn, so it runs in the browser or in node.
 */

const API = 'https://api.sleeper.app/v1';

// starters a 12-team superflex league uses at each position, roughly: the player ranked here is "replacement"
export const REPLACEMENT_RANK = {QB: 22, RB: 30, WR: 30, TE: 14, K: 12, DEF: 12};

const getJSON = async (fetchFn, path) => {
    const res = await fetchFn(`${API}/${path}`, {compress: true});
    if(!res.ok) throw new Error(`Sleeper request failed: ${path}`);
    return res.json();
};

const scorePoints = (stats, scoring) => {
    let pts = 0;
    for(const k in stats) {
        if(typeof stats[k] == 'number' && scoring[k]) pts += stats[k] * scoring[k];
    }
    return pts;
};

// pool-adjacent-violators: make a sequence non-increasing
const monotoneDown = (values) => {
    const blocks = values.map(v => ({sum: v, n: 1}));
    for(let i = 0; i < blocks.length - 1;) {
        const a = blocks[i], b = blocks[i + 1];
        if(a.sum / a.n < b.sum / b.n) {
            blocks.splice(i, 2, {sum: a.sum + b.sum, n: a.n + b.n});
            if(i > 0) i--;
        } else i++;
    }
    return blocks.flatMap(b => Array(b.n).fill(b.sum / b.n));
};

export const buildRankings = async (history, startLeagueID, fetchFn = fetch, {positionOf = () => null, listSize = Infinity, keepInternals = false} = {}) => {
    // league chain: scoring settings and matchups per Sleeper season
    const leagues = {};
    let id = startLeagueID;
    while(id && id != 0) {
        const league = await getJSON(fetchFn, `league/${id}`);
        leagues[parseInt(league.season)] = league;
        id = league.previous_league_id;
    }
    const sleeperSeasons = Object.keys(leagues).map(Number).sort((a, b) => a - b);
    const nflState = await getJSON(fetchFn, 'state/nfl');
    const currentSeason = history.currentSeason;
    const completedWeeks = nflState.season == String(currentSeason) && nflState.season_type == 'regular' ? Math.max(0, nflState.week - 1) : 17;
    const currentWeight = Math.min(1, completedWeeks / 17);
    const allSeasons = [...history.seasons].sort((a, b) => a - b);
    const scoringFor = (season) => (leagues[season] || leagues[sleeperSeasons[0]]).scoring_settings;

    // ---------- season production and replacement levels
    const seasonStats = await Promise.all(allSeasons.map(s => getJSON(fetchFn, `stats/nfl/regular/${s}`).catch(() => ({}))));
    const prod = {}; // season -> pid -> {pts, gp, par}
    const replacement = {};
    allSeasons.forEach((season, i) => {
        const scoring = scoringFor(season);
        const rows = [];
        for(const pid in seasonStats[i]) {
            const st = seasonStats[i][pid];
            const gp = st.gp || 0;
            if(!gp) continue;
            const pos = positionOf(pid) || (/^[A-Z]{2,3}$/.test(pid) ? 'DEF' : null);
            if(!pos || !REPLACEMENT_RANK[pos]) continue;
            rows.push({pid, pos, pts: scorePoints(st, scoring), gp});
        }
        replacement[season] = {};
        for(const pos in REPLACEMENT_RANK) {
            const ranked = rows.filter(r => r.pos == pos).sort((a, b) => b.pts - a.pts);
            const r = ranked[Math.min(REPLACEMENT_RANK[pos], ranked.length) - 1];
            replacement[season][pos] = r ? r.pts / r.gp : 0;
        }
        prod[season] = {};
        for(const r of rows) {
            const par = Math.max(0, r.pts - replacement[season][r.pos] * r.gp);
            prod[season][r.pid] = {pts: r.pts, gp: r.gp, par};
        }
    });

    // ---------- draft picks
    const picks = [];
    for(const ev of history.events) {
        if(ev.type != 'draft' || !ev.pickLabel) continue;
        const asset = history.assets[ev.asset];
        if(!asset || asset.kind != 'player') continue;
        const pid = asset.playerID;
        const [round, inRound] = ev.pickLabel.split('.').map(Number);
        const pickNo = (round - 1) * 12 + inRound;
        let par = 0, pts = 0, gp = 0, best = null;
        for(let s = ev.season; s <= currentSeason; s++) {
            const p = prod[s]?.[pid];
            if(!p) continue;
            par += p.par; pts += p.pts; gp += p.gp;
            if(!best || p.pts / p.gp > best.ppg) best = {season: s, ppg: p.pts / p.gp};
        }
        const seasons = (currentSeason - ev.season) + currentWeight;
        picks.push({
            player: ev.asset, pos: positionOf(pid), season: ev.season, pickLabel: ev.pickLabel, pickNo,
            roster: ev.to, draftName: ev.draftName, startup: /Startup/.test(ev.draftName),
            par, parPerSeason: seasons > 0 ? par / seasons : 0, pts, gp, ppg: gp ? pts / gp : 0, best,
            early: ev.season >= currentSeason,
        });
    }
    // expected value by slot: average of picks within a window of the slot, forced to fall as picks get later
    const expectedCurve = (group, window) => {
        const done = group.filter(p => !p.early);
        const maxPick = Math.max(...group.map(p => p.pickNo));
        const raw = [];
        for(let n = 1; n <= maxPick; n++) {
            const near = done.filter(p => Math.abs(p.pickNo - n) <= window);
            raw.push(near.length ? near.reduce((a, p) => a + p.parPerSeason, 0) / near.length : 0);
        }
        return monotoneDown(raw);
    };
    const rookie = picks.filter(p => !p.startup);
    const startup = picks.filter(p => p.startup && p.season == Math.min(...allSeasons));
    for(const [group, window] of [[rookie, 3], [startup, 8]]) {
        if(!group.length) continue;
        const curve = expectedCurve(group, window);
        for(const p of group) {
            p.expected = curve[p.pickNo - 1] ?? 0;
            p.steal = p.parPerSeason - p.expected;
        }
    }
    const round1 = (x) => Math.round(x * 10) / 10;
    const slim = (p) => ({
        player: p.player, pos: p.pos, season: p.season, pickLabel: p.pickLabel, roster: p.roster, draftName: p.draftName,
        parPerSeason: round1(p.parPerSeason), expected: round1(p.expected), steal: round1(p.steal), par: Math.round(p.par),
        ppg: round1(p.ppg), gp: p.gp, bestSeason: p.best ? {season: p.best.season, ppg: round1(p.best.ppg)} : null, early: p.early,
    });
    const ranked = (list, key, dir = -1) => [...list].sort((a, b) => dir * (a[key] - b[key])).slice(0, listSize).map(slim);
    const settled = rookie.filter(p => !p.early);

    // ---------- free-agent and waiver pickups (Sleeper seasons only)
    const weekly = []; // chronological [{season, week, rosters: {rid: {players:Set, starters:Set, points}}}]
    for(const season of sleeperSeasons) {
        const lastWeek = season == currentSeason ? completedWeeks : 17;
        const weeks = await Promise.all([...Array(lastWeek).keys()].map(w =>
            getJSON(fetchFn, `league/${leagues[season].league_id}/matchups/${w + 1}`).catch(() => [])));
        weeks.forEach((m, i) => {
            if(!m.length) return;
            const rosters = {};
            for(const t of m) rosters[t.roster_id] = {players: new Set(t.players || []), starters: new Set(t.starters || []), points: t.players_points || {}, total: t.points ?? 0, matchup: t.matchup_id ?? null};
            weekly.push({season, week: i + 1, rosters});
        });
    }
    // each team's lineup points per player and week: {roster: {pid: [[season, week, pts], ...]}}
    const lineup = {};
    for(const w of weekly) {
        for(const rid in w.rosters) {
            const r = w.rosters[rid];
            for(const pid of r.starters) {
                if(!pid || pid == '0') continue;
                ((lineup[rid] ||= {})[pid] ||= []).push([w.season, w.week, round1(r.points[pid] || 0)]);
            }
        }
    }

    const pickups = [];
    for(const ev of history.events) {
        if((ev.type != 'waiver' && ev.type != 'free_agent') || ev.week == null) continue;
        const asset = history.assets[ev.asset];
        if(!asset || asset.kind != 'player') continue;
        const pid = asset.playerID;
        let start = weekly.findIndex(w => w.season == ev.season && w.week >= Math.max(1, ev.week));
        if(start < 0) continue;
        const pos = positionOf(pid);
        let lineupPts = 0, lineupPar = 0, started = 0, rostered = 0, last = null, seen = false;
        for(let i = start; i < weekly.length; i++) {
            const r = weekly[i].rosters[ev.to];
            const on = r?.players.has(pid);
            if(!on) {
                if(seen || i > start) break;
                continue;
            }
            seen = true; rostered++; last = weekly[i];
            if(r.starters.has(pid)) {
                const pts = r.points[pid] || 0;
                started++; lineupPts += pts;
                lineupPar += pts - (replacement[weekly[i].season]?.[pos] ?? 0);
            }
        }
        if(!seen) continue;
        pickups.push({
            player: ev.asset, pos: positionOf(pid), season: ev.season, week: ev.week, roster: ev.to, type: ev.type,
            bid: ev.bid ?? null, lineupPts: round1(lineupPts), lineupPar: round1(lineupPar), started, rostered,
            ppgStarted: started ? round1(lineupPts / started) : 0,
            through: last ? {season: last.season, week: last.week} : null,
            stillThere: last == weekly[weekly.length - 1],
        });
    }
    const bestPickups = pickups.filter(p => p.lineupPar > 0).sort((a, b) => b.lineupPar - a.lineupPar).slice(0, listSize);

    return {
        replacementRank: REPLACEMENT_RANK,
        replacement: Object.fromEntries(Object.entries(replacement).map(([s, r]) => [s, Object.fromEntries(Object.entries(r).map(([p, v]) => [p, round1(v)]))])),
        statSeasons: allSeasons,
        pickupSeasons: sleeperSeasons,
        completedWeeks,
        rookieSteals: ranked(settled, 'steal'),
        rookieBest: ranked(settled, 'par'),
        rookieBusts: ranked(settled.filter(p => p.pickNo <= 12 && p.season <= currentSeason - 2), 'steal', 1),
        startupSteals: ranked(startup, 'steal'),
        pickups: bestPickups,
        lineup,
        counts: {rookie: settled.length, startup: startup.length, pickups: pickups.length},
        // season production, weekly matchups and every pickup, for builders that need more than the lists
        ...(keepInternals ? {internals: {prod, weekly, leagues, allPickups: pickups}} : {}),
    };
};
