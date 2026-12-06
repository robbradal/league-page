/**
 * Team-by-team history: records, head-to-head, best and worst trades, pickups and drops,
 * single-game highs and lows, franchise scorers, streaks and luck.
 *
 * Runs at build time after buildAssetHistory and buildRankings({keepInternals: true}).
 * Weekly results exist only from Sleeper seasons; earlier seasons contribute season totals
 * (options.standings) and titles (options.champions) from the league's own records.
 *
 * Trade value: each asset is worth what it produced for the team that received it, from the
 * trade until it left that roster. Sleeper seasons count starting-lineup points above a
 * replacement starter at the position, week by week; earlier seasons count that season's points
 * above replacement, prorated by the weeks on the roster. A pick counts the player it was used on,
 * if the receiving team used it; a pick or player flipped on is credited in the later trade instead.
 */

const API = 'https://api.sleeper.app/v1';
const DAY = 86400000;
// NFL kickoff Thursdays; a fantasy week runs from the Tuesday before
const KICKOFF = {2018: '2018-09-06', 2019: '2019-09-05', 2020: '2020-09-10', 2021: '2021-09-09', 2022: '2022-09-08',
    2023: '2023-09-07', 2024: '2024-09-05', 2025: '2025-09-04', 2026: '2026-09-09', 2027: '2027-09-09', 2028: '2028-09-07'};
const nflWeeks = (season) => season <= 2020 ? 17 : 18;
const r1 = (x) => Math.round(x * 10) / 10;
const r2 = (x) => Math.round(x * 100) / 100;

const getJSON = async (fetchFn, path) => {
    const res = await fetchFn(`${API}/${path}`, {compress: true});
    if(!res.ok) throw new Error(`Sleeper request failed: ${path}`);
    return res.json();
};

export const buildTeamHistory = async (history, rankings, fetchFn = fetch, {positionOf = () => null, standings = {}, champions = []} = {}) => {
    const {prod, weekly, leagues, allPickups} = rankings.internals;
    const replacement = rankings.replacement;
    const lineup = rankings.lineup;
    const sleeperSeasons = Object.keys(leagues).map(Number).sort((a, b) => a - b);
    const firstSleeper = sleeperSeasons[0];
    const currentSeason = history.currentSeason;
    const rosterIDs = history.rosterIDs;
    const events = history.events;
    const assets = history.assets;

    // ---------- time: every event as (season, week); week 1 = the first week a move could count
    const weekStart = (s) => Date.parse(KICKOFF[s] || `${s}-09-08`) - 2 * DAY;
    const fromTs = (ts) => {
        const y = new Date(ts).getUTCFullYear();
        for(const s of [y - 1, y]) {
            const w = Math.floor((ts - weekStart(s)) / (7 * DAY)) + 1;
            if(w >= 1 && w <= 18) return {s, w};
        }
        return ts < weekStart(y) ? {s: y, w: 1} : {s: y + 1, w: 1};
    };
    const sw = (ev) => {
        if(ev.source != 'hq' && ev.week != null && ev.season >= firstSleeper) return {s: ev.season, w: Math.max(1, ev.week)};
        if(ev.type == 'draft' || ev.type == 'pick_used' || ev.type == 'import') return {s: ev.season, w: 1};
        return fromTs(ev.ts);
    };
    const before = (a, b) => a.s < b.s || (a.s == b.s && a.w < b.w);

    // weekly lineup points by roster / player for quick lookups
    const weeklyIndex = {}; // season -> week -> rosters
    for(const wk of weekly) (weeklyIndex[wk.season] ||= {})[wk.week] = wk.rosters;

    const posOf = (pid) => positionOf(pid);
    // value a player produced for `roster` in [from, to)
    const produced = (pid, roster, from, to) => {
        let v = 0;
        const pos = posOf(pid);
        for(let s = from.s; s <= Math.min(to.s, currentSeason); s++) {
            const ws = s == from.s ? from.w : 1;
            const we = s == to.s ? to.w : 99;
            if(we <= ws) continue;
            if(s >= firstSleeper) {
                const weeks = weeklyIndex[s] || {};
                for(const w in weeks) {
                    if(w < ws || w >= we) continue;
                    const r = weeks[w][roster];
                    if(r && r.starters.has(pid)) v += (r.points[pid] || 0) - (replacement[s]?.[pos] ?? 0);
                }
            } else {
                const p = prod[s]?.[pid];
                if(!p) continue;
                const n = nflWeeks(s);
                const covered = Math.max(0, Math.min(we, n + 1) - Math.max(ws, 1));
                v += p.par * covered / n;
            }
        }
        return v;
    };
    const NOW = {s: currentSeason, w: 99};
    const sortedEvents = (key) => assets[key].events.map(id => events[id]);
    // the event (after `startEv`) that takes the asset away from `roster`
    const leaving = (key, roster, startEv) => {
        const evs = sortedEvents(key);
        const i = evs.findIndex(e => e.id == startEv.id);
        return evs.slice(i + 1).find(e => e.type != 'pick_used' && e.from == roster && e.to != roster) || null;
    };
    const stintValue = (key, roster, startEv) => {
        const a = assets[key];
        const leave = leaving(key, roster, startEv);
        const end = leave ? sw(leave) : NOW;
        return {value: produced(a.playerID, roster, sw(startEv), end), left: leave};
    };
    // an asset flipped in a later trade is worth its equal share of everything that trade brought back
    const flipMemo = {};
    const flipShare = (left, roster) => {
        if(!left || left.type != 'trade' || !left.tx) return 0;
        const tx = history.transactions[left.tx];
        if(!tx) return 0;
        const memoKey = tx.id + '|' + roster;
        if(!(memoKey in flipMemo)) {
            flipMemo[memoKey] = 0; // guards against loops in odd data
            let got = 0;
            for(const m of tx.moves) {
                if(m.to != roster) continue;
                const ev = events.find(e => e.tx == tx.id && e.asset == m.asset && e.to == roster);
                if(ev) got += assetValue(m.asset, roster, ev).value;
            }
            flipMemo[memoKey] = got;
        }
        const sent = tx.moves.filter(m => m.from == roster).length || 1;
        return flipMemo[memoKey] / sent;
    };
    // what an asset delivered to the roster that received it in `ev`
    const assetValue = (key, roster, ev) => {
        const a = assets[key];
        if(!a) return {value: 0, note: ''};
        if(a.kind == 'player') {
            const {value, left} = stintValue(key, roster, ev);
            if(left && left.type == 'trade') return {value: value + flipShare(left, roster), note: 'traded on'};
            return {value, note: left ? (left.type == 'unrecorded' ? 'traded on' : left.type == 'drop' ? 'dropped' : '') : (a.owner == roster ? 'still there' : '')};
        }
        const left = leaving(key, roster, ev);
        if(left && !(a.usedOn && a.usedOn.roster == roster && left.ts > (a.usedOn.draftStart || 0))) return {value: flipShare(left, roster), note: 'traded on'};
        if(!a.usedOn) return {value: 0, note: a.season >= currentSeason ? 'not used yet' : ''};
        if(a.usedOn.roster != roster) return {value: 0, note: 'traded on'};
        const draftEv = sortedEvents(a.usedOn.player).find(e => e.type == 'draft' && e.linked == key);
        if(!draftEv) return {value: 0, note: ''};
        const {value, left: gone} = stintValue(a.usedOn.player, roster, draftEv);
        return {value: value + (gone?.type == 'trade' ? flipShare(gone, roster) : 0), note: 'became', became: a.usedOn.player};
    };

    // ---------- trades
    const trades = {}; // roster -> [{...}]
    for(const tx of Object.values(history.transactions)) {
        if(tx.type != 'trade') continue;
        const evByAsset = {};
        for(const ev of events) if(ev.tx == tx.id) evByAsset[ev.asset + '>' + ev.to] = ev;
        const valued = tx.moves.map(m => {
            const ev = evByAsset[m.asset + '>' + m.to];
            const v = ev ? assetValue(m.asset, m.to, ev) : {value: 0, note: ''};
            return {asset: m.asset, from: m.from, to: m.to, value: r1(v.value), note: v.note, ...(v.became ? {became: v.became} : {})};
        });
        for(const r of tx.rosters) {
            const got = valued.filter(m => m.to == r);
            const gave = valued.filter(m => m.from == r);
            const gotV = got.reduce((s, m) => s + m.value, 0);
            const gaveV = gave.reduce((s, m) => s + m.value, 0);
            (trades[r] ||= []).push({
                tx: tx.id, ts: tx.ts, season: tx.season, partners: tx.rosters.filter(x => x != r),
                got, gave, gotValue: r1(gotV), gaveValue: r1(gaveV), net: r1(gotV - gaveV), source: tx.source || 'sleeper',
                faabIn: (tx.faab || []).filter(f => f.to == r).reduce((s, f) => s + f.amount, 0),
                faabOut: (tx.faab || []).filter(f => f.from == r).reduce((s, f) => s + f.amount, 0),
            });
        }
    }

    // ---------- drops that came back to bite: lineup points above replacement for other teams
    // from the drop through the end of the following season (stops if the team takes him back)
    const drops = {};
    for(const ev of events) {
        if(ev.type != 'drop' || ev.from == null || ev.season < firstSleeper) continue;
        const a = assets[ev.asset];
        if(!a || a.kind != 'player') continue;
        const pid = a.playerID, pos = posOf(pid);
        const start = sw(ev);
        let value = 0, starts = 0, by = {};
        for(const wk of weekly) {
            if(before({s: wk.season, w: wk.week}, start) || wk.season > start.s + 1) continue;
            if(wk.rosters[ev.from]?.players.has(pid)) break;
            for(const rid in wk.rosters) {
                const r = wk.rosters[rid];
                if(r.starters.has(pid)) {
                    const pts = (r.points[pid] || 0) - (replacement[wk.season]?.[pos] ?? 0);
                    value += pts; starts++; by[rid] = (by[rid] || 0) + pts;
                }
            }
        }
        const mainBy = Object.entries(by).sort((x, y) => y[1] - x[1])[0]?.[0];
        (drops[ev.from] ||= []).push({player: ev.asset, season: ev.season, week: ev.week, value: r1(value), starts, by: mainBy ? parseInt(mainBy) : null});
    }

    // ---------- games
    const games = []; // {season, week, roster, opp, pf, pa, playoff, round}
    const brackets = {};
    for(const season of sleeperSeasons) {
        const lg = leagues[season];
        const pws = lg.settings.playoff_week_start || 15;
        brackets[season] = await getJSON(fetchFn, `league/${lg.league_id}/winners_bracket`).catch(() => []);
        const weeks = weeklyIndex[season] || {};
        for(const w in weeks) {
            const week = parseInt(w);
            if(week >= pws) continue;
            const byMatch = {};
            for(const rid in weeks[w]) {
                const r = weeks[w][rid];
                if(r.matchup != null) (byMatch[r.matchup] ||= []).push([parseInt(rid), r.total]);
            }
            for(const m of Object.values(byMatch)) {
                if(m.length != 2) continue;
                const [[a, pa], [b, pb]] = m;
                if(!pa && !pb) continue; // unplayed
                games.push({season, week, roster: a, opp: b, pf: pa, pa: pb, playoff: false});
                games.push({season, week, roster: b, opp: a, pf: pb, pa: pa, playoff: false});
            }
        }
        for(const g of brackets[season]) {
            if(g.p && g.p != 1) continue; // placement games other than the final
            if(g.t1 == null || g.t2 == null) continue;
            const week = pws + g.r - 1;
            const rs = weeks[week];
            if(!rs || g.w == null) continue;
            const pa = rs[g.t1]?.total ?? 0, pb = rs[g.t2]?.total ?? 0;
            const round = g.p == 1 ? 'Final' : g.r == 1 ? 'Quarterfinal' : 'Semifinal';
            games.push({season, week, roster: g.t1, opp: g.t2, pf: pa, pa: pb, playoff: true, round, won: g.w == g.t1});
            games.push({season, week, roster: g.t2, opp: g.t1, pf: pb, pa: pa, playoff: true, round, won: g.w == g.t2});
        }
    }
    const result = (g) => g.playoff ? (g.won ? 'W' : 'L') : g.pf > g.pa ? 'W' : g.pf < g.pa ? 'L' : 'T';
    // weekly ranks (regular season)
    const weekScores = {};
    for(const g of games) if(!g.playoff) ((weekScores[g.season] ||= {})[g.week] ||= []).push(g.pf);

    // playoff finish per season
    const finishes = {}; // season -> roster -> text
    for(const season of sleeperSeasons) {
        const b = brackets[season] || [];
        if(!b.length) continue;
        const f = finishes[season] = {};
        for(const g of b) {
            for(const t of [g.t1, g.t2]) if(t != null && !f[t]) f[t] = 'Playoffs';
        }
        for(const g of b) {
            if(g.p && g.p != 1) continue;
            if(g.w == null) continue;
            if(g.p == 1) { f[g.w] = 'Champion'; f[g.l] = 'Runner-up'; }
            else if(g.r == 1) f[g.l] = 'Lost quarterfinal';
            else f[g.l] = 'Lost semifinal';
        }
        const final = b.find(g => g.p == 1);
        if(!final || final.w == null) delete finishes[season]; // bracket still projected or in progress
    }

    // ---------- per team
    const out = {};
    const champsBy = {};
    for(const c of champions) (champsBy[c.roster] ||= []).push(c);
    const seasonRank = {}; // season -> roster -> rank by wins then PF
    const seasonRows = {}; // season -> roster -> {w,l,t,pf,pa}
    for(const s in standings) seasonRows[s] = standings[s];
    for(const g of games) {
        if(g.playoff) continue;
        const row = ((seasonRows[g.season] ||= {})[g.roster] ||= {w: 0, l: 0, t: 0, pf: 0, pa: 0});
        const res = result(g);
        row[res == 'W' ? 'w' : res == 'L' ? 'l' : 't']++;
        row.pf += g.pf; row.pa += g.pa;
    }
    for(const s in seasonRows) {
        const ranked = Object.entries(seasonRows[s]).sort(([, a], [, b]) => (b.w + b.t / 2) - (a.w + a.t / 2) || b.pf - a.pf);
        seasonRank[s] = Object.fromEntries(ranked.map(([r], i) => [r, i + 1]));
    }

    for(const R of rosterIDs) {
        const mine = games.filter(g => g.roster == R).sort((a, b) => a.season - b.season || a.week - b.week);
        const reg = mine.filter(g => !g.playoff);
        const po = mine.filter(g => g.playoff);

        // seasons
        const seasons = Object.keys(seasonRows).map(Number).sort((a, b) => a - b).filter(s => seasonRows[s][R]).map(s => {
            const row = seasonRows[s][R];
            const champ = champions.find(c => c.season == s);
            let finish = finishes[s]?.[R] || null;
            if(!finish && champ) finish = champ.roster == R ? 'Champion' : null;
            if(!finish && s >= firstSleeper && finishes[s]) finish = 'Missed playoffs';
            return {season: s, w: row.w, l: row.l, t: row.t, pf: r2(row.pf), pa: r2(row.pa), rank: seasonRank[s][R], finish, source: s < firstSleeper ? 'hq' : 'sleeper',
                ...(s == currentSeason ? {inProgress: true} : {})};
        });
        const total = seasons.reduce((a, s) => ({w: a.w + s.w, l: a.l + s.l, t: a.t + s.t, pf: a.pf + s.pf, pa: a.pa + s.pa}), {w: 0, l: 0, t: 0, pf: 0, pa: 0});
        const poRec = {w: po.filter(g => g.won).length, l: po.filter(g => !g.won).length};

        // head to head
        const h2h = {};
        for(const g of mine) {
            const h = (h2h[g.opp] ||= {w: 0, l: 0, t: 0, pf: 0, pa: 0, pw: 0, pl: 0, games: 0, last: null, bigWin: null, bigLoss: null});
            const res = result(g);
            h[res == 'W' ? 'w' : res == 'L' ? 'l' : 't']++;
            if(g.playoff) h[res == 'W' ? 'pw' : 'pl']++;
            h.pf += g.pf; h.pa += g.pa; h.games++;
            h.last = {season: g.season, week: g.week, pf: g.pf, pa: g.pa, res, playoff: g.playoff};
            const m = g.pf - g.pa;
            if(m > 0 && (!h.bigWin || m > h.bigWin.margin)) h.bigWin = {season: g.season, week: g.week, margin: r2(m)};
            if(m < 0 && (!h.bigLoss || -m > h.bigLoss.margin)) h.bigLoss = {season: g.season, week: g.week, margin: r2(-m)};
        }
        for(const o in h2h) { h2h[o].pf = r2(h2h[o].pf); h2h[o].pa = r2(h2h[o].pa); }

        const gameOut = (g) => g && ({season: g.season, week: g.week, opp: g.opp, pf: r2(g.pf), pa: r2(g.pa), playoff: g.playoff, ...(g.round ? {round: g.round} : {}),
            ...(weekScores[g.season]?.[g.week] ? {beat: weekScores[g.season][g.week].filter(x => x < g.pf).length, of: weekScores[g.season][g.week].length - 1} : {})});
        const pickBy = (list, f) => list.reduce((best, g) => !best || f(g) > f(best) ? g : best, null);
        const losses = mine.filter(g => result(g) == 'L');
        const wins = mine.filter(g => result(g) == 'W');
        const beatCount = (g) => (weekScores[g.season]?.[g.week] || []).filter(x => x < g.pf).length;

        // streaks (regular season, across seasons)
        let best = {W: null, L: null}, cur = null;
        for(const g of reg) {
            const res = result(g);
            if(cur && cur.res == res) { cur.n++; cur.end = {season: g.season, week: g.week}; }
            else cur = {res, n: 1, start: {season: g.season, week: g.week}, end: {season: g.season, week: g.week}};
            if((res == 'W' || res == 'L') && (!best[res] || cur.n > best[res].n)) best[res] = {...cur};
        }

        // all-play and weekly highs
        let apW = 0, apL = 0, tops = 0, bottoms = 0;
        for(const g of reg) {
            const ws = weekScores[g.season][g.week];
            const beat = ws.filter(x => x < g.pf).length, lost = ws.filter(x => x > g.pf).length;
            apW += beat; apL += lost;
            if(lost == 0) tops++;
            if(beat == 0) bottoms++;
        }
        const regW = reg.filter(g => result(g) == 'W').length;
        const expected = apW + apL ? (apW / (apW + apL)) * reg.length : 0;

        // players
        const byPlayer = Object.entries(lineup[R] || {}).map(([pid, rows]) => ({pid, pts: rows.reduce((a, x) => a + x[2], 0), starts: rows.length}))
            .sort((a, b) => b.pts - a.pts);
        let bestWeek = null;
        for(const pid in lineup[R] || {}) for(const [s, w, p] of lineup[R][pid]) if(!bestWeek || p > bestWeek.pts) bestWeek = {player: 'player:' + pid, season: s, week: w, pts: p};
        // pre-Sleeper and Sleeper seasons alike: points above replacement while on this roster
        // (lineup-based from Sleeper's first season)
        const tenure = {};
        for(const key in assets) {
            const a = assets[key];
            if(a.kind != 'player') continue;
            for(const ev of sortedEvents(key)) {
                if(ev.to != R || ev.type == 'pick_used' || ev.type == 'import') continue;
                const prev = sortedEvents(key).filter(e => e.ts < ev.ts && e.type != 'pick_used').pop();
                if(prev && prev.to == R) continue; // already here
                const leave = leaving(key, R, ev);
                const from = sw(ev), to = leave ? sw(leave) : NOW;
                const v = produced(a.playerID, R, from, to);
                const t = (tenure[key] ||= {player: key, value: 0, from: from.s, to: leave ? to.s : null});
                t.value += v; t.from = Math.min(t.from, from.s); if(!leave) t.to = null; else if(t.to != null) t.to = Math.max(t.to, to.s);
            }
        }
        const franchisePlayers = Object.values(tenure).sort((a, b) => b.value - a.value).slice(0, 5).map(t => ({...t, value: r1(t.value)}));

        // moves
        const myTrades = (trades[R] || []).sort((a, b) => b.net - a.net);
        const partnerCount = {};
        for(const t of myTrades) for(const p of t.partners) partnerCount[p] = (partnerCount[p] || 0) + 1;
        const topPartner = Object.entries(partnerCount).sort((a, b) => b[1] - a[1])[0];
        const adds = events.filter(e => e.to == R && (e.type == 'waiver' || e.type == 'free_agent'));
        const faab = adds.reduce((s, e) => s + (e.bid || 0), 0);
        const bigBid = adds.filter(e => e.bid).sort((a, b) => b.bid - a.bid)[0];
        const myPickups = allPickups.filter(p => p.roster == R).sort((a, b) => b.lineupPar - a.lineupPar);
        const myDrops = (drops[R] || []).sort((a, b) => b.value - a.value);

        // draft
        const draftsBy = (list) => list.filter(p => p.roster == R);
        const bestPick = draftsBy(rankings.rookieBest)[0] || null;
        const steal = draftsBy(rankings.rookieSteals)[0] || null;
        const bust = draftsBy(rankings.rookieBusts)[0] || null;

        // longest-tenured current players
        const current = Object.values(assets).filter(a => a.kind == 'player' && a.owner == R).map(a => {
            const evs = sortedEvents(a.key).filter(e => e.type != 'pick_used');
            let since = null;
            for(const e of evs) {
                if(e.from == R && e.to != R) since = null;
                else if(e.to == R && since == null) since = e;
            }
            return since ? {player: a.key, ts: since.ts, how: since.type} : null;
        }).filter(Boolean).sort((a, b) => a.ts - b.ts).slice(0, 3);

        out[R] = {
            seasons, total: {...total, pf: r2(total.pf), pa: r2(total.pa)},
            playoffs: {...poRec, apps: Object.values(finishes).filter(f => f[R]).length, seasons: Object.keys(finishes).length},
            titles: champsBy[R] || [],
            h2h,
            highGame: gameOut(pickBy(mine, g => g.pf)),
            lowGame: gameOut(pickBy(mine, g => -g.pf)),
            toughestLoss: gameOut(pickBy(losses, g => beatCount(g) * 1000 - (g.pa - g.pf))),
            luckiestWin: gameOut(pickBy(wins, g => -beatCount(g) * 1000 - g.pf)),
            biggestWin: gameOut(pickBy(wins, g => g.pf - g.pa)),
            worstLoss: gameOut(pickBy(losses, g => g.pa - g.pf)),
            closestLoss: gameOut(pickBy(losses, g => g.pf - g.pa)),
            streaks: {win: best.W, loss: best.L, current: cur},
            allPlay: {w: apW, l: apL, expected: r1(expected), actual: regW, luck: r1(regW - expected)},
            weeklyTops: tops, weeklyBottoms: bottoms, gamesPlayed: reg.length,
            scorers: byPlayer.slice(0, 5).map(p => ({player: 'player:' + p.pid, pts: r1(p.pts), starts: p.starts})),
            bestWeek, franchisePlayers,
            trades: {count: myTrades.length, best: myTrades.slice(0, 3), worst: myTrades.slice(-3).reverse().filter(t => t.net < 0),
                balance: r1(myTrades.reduce((s, t) => s + t.net, 0)), topPartner: topPartner ? {roster: parseInt(topPartner[0]), n: topPartner[1]} : null},
            pickups: {waivers: adds.filter(e => e.type == 'waiver').length, freeAgents: adds.filter(e => e.type == 'free_agent').length, faab,
                biggestBid: bigBid ? {player: bigBid.asset, bid: bigBid.bid, season: bigBid.season} : null,
                best: myPickups.slice(0, 3), worstDrops: myDrops.slice(0, 3).filter(d => d.value > 0),
                pickupValue: r1(myPickups.reduce((a, p) => a + Math.max(0, p.lineupPar), 0)), dropCost: r1(myDrops.reduce((a, d) => a + Math.max(0, d.value), 0))},
            draft: {bestPick, steal, bust},
            longestTenured: current,
        };
    }
    // ---------- league-wide leaderboards
    const TOP = 15;
    const top = (list, f, n = TOP) => [...list].sort((a, b) => f(b) - f(a)).slice(0, n);
    // trades: one row per trade, from the winning side
    const byTx = {};
    for(const r in trades) for(const t of trades[r]) (byTx[t.tx] ||= []).push({roster: parseInt(r), ...t});
    const tradeRows = Object.values(byTx).map(sides => {
        const s0 = [...sides].sort((a, b) => b.net - a.net);
        const w = s0[0], l = s0[s0.length - 1];
        return {tx: w.tx, ts: w.ts, season: w.season, source: w.source, winner: w.roster, loser: l.roster, margin: r1((w.net - l.net) / 2),
            moved: r1(sides.reduce((a, x) => a + Math.abs(x.gotValue), 0)), assets: sides.reduce((a, x) => a + x.got.length, 0),
            sides: sides.map(x => ({roster: x.roster, net: x.net, got: x.got}))};
    });
    // games: one row per game, from the winner's side
    const playedGames = games.filter(g => result(g) != 'L');
    const seen = new Set();
    const gameRows = playedGames.filter(g => {
        const k = `${g.season}-${g.week}-${Math.min(g.roster, g.opp)}-${Math.max(g.roster, g.opp)}`;
        if(seen.has(k)) return false;
        seen.add(k); return true;
    });
    const scoreRows = games.map(g => ({season: g.season, week: g.week, roster: g.roster, opp: g.opp, pf: r2(g.pf), pa: r2(g.pa), playoff: g.playoff, round: g.round || null, res: result(g)}));
    const gRow = (g) => ({season: g.season, week: g.week, roster: g.roster, opp: g.opp, pf: r2(g.pf), pa: r2(g.pa), playoff: g.playoff, round: g.round || null});
    // streaks, league-wide
    const streakRows = [];
    for(const R of rosterIDs) {
        let cur = null;
        const close = () => { if(cur && cur.n >= 3 && cur.res != 'T') streakRows.push(cur); };
        for(const g of games.filter(x => x.roster == R && !x.playoff).sort((a, b) => a.season - b.season || a.week - b.week)) {
            const res = result(g);
            if(cur && cur.res == res) { cur.n++; cur.end = {season: g.season, week: g.week}; }
            else { close(); cur = {roster: R, res, n: 1, start: {season: g.season, week: g.week}, end: {season: g.season, week: g.week}}; }
        }
        if(cur) { cur.active = true; close(); }
    }
    // seasons
    const seasonList = [];
    for(const s in seasonRows) for(const r in seasonRows[s]) {
        const x = seasonRows[s][r], gp = x.w + x.l + x.t;
        if(!gp) continue;
        seasonList.push({season: parseInt(s), roster: parseInt(r), w: x.w, l: x.l, t: x.t, pf: r2(x.pf), pa: r2(x.pa), ppg: r2(x.pf / gp), pct: (x.w + x.t / 2) / gp,
            finish: finishes[s]?.[r] || (champions.find(c => c.season == s)?.roster == r ? 'Champion' : null), inProgress: parseInt(s) == currentSeason});
    }
    const doneSeasons = seasonList.filter(x => !x.inProgress);
    // players: best single games and best seasons for one team
    const playerWeeks = [], playerSeasons = [];
    for(const R in lineup) for(const pid in lineup[R]) {
        const bySeason = {};
        for(const [s, w, p] of lineup[R][pid]) {
            playerWeeks.push({player: 'player:' + pid, roster: parseInt(R), season: s, week: w, pts: p});
            (bySeason[s] ||= {pts: 0, starts: 0}); bySeason[s].pts += p; bySeason[s].starts++;
        }
        for(const s in bySeason) playerSeasons.push({player: 'player:' + pid, roster: parseInt(R), season: parseInt(s), pts: r1(bySeason[s].pts), starts: bySeason[s].starts});
    }
    const allDrops = Object.entries(drops).flatMap(([r, list]) => list.map(d => ({...d, roster: parseInt(r)})));
    const league = {
        lopsided: top(tradeRows, t => t.margin),
        blockbusters: top(tradeRows, t => t.moved, 10),
        pickups: top(allPickups, p => p.lineupPar).map(p => ({player: p.player, roster: p.roster, season: p.season, week: p.week, type: p.type, bid: p.bid, lineupPar: p.lineupPar, started: p.started})),
        drops: top(allDrops, d => d.value),
        highScores: top(scoreRows, g => g.pf),
        lowScores: top(scoreRows, g => -g.pf),
        blowouts: top(gameRows, g => g.pf - g.pa).map(gRow),
        closest: top(gameRows.filter(g => g.pf != g.pa), g => -(g.pf - g.pa)).map(gRow),
        toughLosses: top(scoreRows.filter(g => g.res == 'L'), g => g.pf),
        uglyWins: top(scoreRows.filter(g => g.res == 'W'), g => -g.pf),
        bestSeasons: top(doneSeasons, x => x.pct * 1e4 + x.ppg),
        worstSeasons: top(doneSeasons, x => -x.pct * 1e4 - x.ppg),
        ppgSeasons: top(doneSeasons, x => x.ppg),
        winStreaks: top(streakRows.filter(x => x.res == 'W'), x => x.n, 10),
        lossStreaks: top(streakRows.filter(x => x.res == 'L'), x => x.n, 10),
        playerWeeks: top(playerWeeks, x => x.pts),
        playerSeasons: top(playerSeasons, x => x.pts),
    };

    return {teams: out, league, firstSleeper, legacySeasons: Object.keys(standings).map(Number), weeksPlayed: rankings.completedWeeks,
        regularSeasonWeeks: Object.fromEntries(sleeperSeasons.map(s => [s, (leagues[s].settings.playoff_week_start || 15) - 1]))};
};
