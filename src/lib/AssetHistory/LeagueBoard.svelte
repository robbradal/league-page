<script>
    // League view: every franchise side by side, plus league-wide leaderboards (history.teamHistory.league).
    export let data, rosterIDs, teamName, currentTeamName, avatarOf, assetLabel, posTag, select, openTeam;

    const T = data.teams;
    const L = data.league;
    const first = data.firstSleeper;
    const allFrom = Math.min(...Object.values(T).flatMap(t => t.seasons.map(s => s.season)));
    const nm = (r) => currentTeamName(r).trim();
    const then = (r, season) => {
        const a = teamName(r, season).trim(), b = nm(r);
        return a == b ? {name: a, now: ''} : {name: a, now: b};
    };

    const fmt1 = (x) => (Math.round(x * 10) / 10).toLocaleString(undefined, {minimumFractionDigits: 1, maximumFractionDigits: 1});
    const fmt2 = (x) => x.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2});
    const signed = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + fmt1(Math.abs(x));
    const pctTxt = (p) => p.toFixed(3).replace(/^0/, '');
    const rec = (r) => `${r.w}–${r.l}${r.t ? `–${r.t}` : ''}`;
    const shortDate = (ts) => new Date(ts).toLocaleDateString(undefined, {month: 'short', year: 'numeric'});
    const when = (g) => `${g.season} ${g.playoff ? (g.round || 'playoffs') : `wk ${g.week}`}`;
    const hideImg = (e) => { e.target.style.display = 'none'; };
    // initials for the grid's column heads
    const abbr = (r) => {
        const words = nm(r).replace(/[^A-Za-z0-9 &]/g, ' ').split(/\s+/).filter(w => w && !/^(the|of|a|&)$/i.test(w));
        return (words.length > 1 ? words.slice(0, 3).map(w => w[0]).join('') : (words[0] || '').slice(0, 3)).toUpperCase();
    };

    // ---------- all-time table
    const rows = rosterIDs.map(r => {
        const t = T[r];
        const gp = t.total.w + t.total.l + t.total.t;
        return {
            roster: r, ...t.total, gp, pct: gp ? (t.total.w + t.total.t / 2) / gp : 0, ppg: gp ? t.total.pf / gp : 0, diff: t.total.pf - t.total.pa,
            titles: t.titles.length, dynastyTitles: t.titles.filter(c => c.season >= allFrom).length,
            apps: t.playoffs.apps, pw: t.playoffs.w, pl: t.playoffs.l,
            trades: t.trades.count, tradeNet: t.trades.balance,
            pickupValue: t.pickups.pickupValue, dropCost: t.pickups.dropCost,
            luck: t.allPlay.luck, tops: t.weeklyTops,
        };
    });
    const columns = [
        {key: 'pct', label: 'Win %', fmt: (r) => pctTxt(r.pct), sub: (r) => rec(r)},
        {key: 'ppg', label: 'Pts / game', fmt: (r) => fmt1(r.ppg)},
        {key: 'diff', label: 'Point diff', fmt: (r) => signed(r.diff)},
        {key: 'titles', label: 'Titles', fmt: (r) => r.titles, sub: (r) => r.titles != r.dynastyTitles ? `${r.dynastyTitles} since ${allFrom}` : ''},
        {key: 'apps', label: `Playoffs since ${first}`, fmt: (r) => r.apps, sub: (r) => `${r.pw}–${r.pl}`},
        {key: 'trades', label: 'Trades', fmt: (r) => r.trades},
        {key: 'tradeNet', label: 'Trade net', fmt: (r) => signed(r.tradeNet)},
        {key: 'pickupValue', label: 'Pickup value', fmt: (r) => fmt1(r.pickupValue)},
        {key: 'dropCost', label: 'Drop cost', fmt: (r) => fmt1(r.dropCost), low: true},
        {key: 'luck', label: 'Luck (wins)', fmt: (r) => signed(r.luck)},
        {key: 'tops', label: 'Weekly top score', fmt: (r) => r.tops},
    ];
    let sortKey = 'pct', sortDir = -1;
    const sortBy = (k) => { if(sortKey == k) sortDir = -sortDir; else { sortKey = k; sortDir = -1; } };
    $: sorted = [...rows].sort((a, b) => sortDir * (a[sortKey] - b[sortKey]) || b.pct - a.pct);
    // leader and trailer of each column, for highlighting
    const extremes = Object.fromEntries(columns.map(c => {
        const v = rows.map(r => r[c.key]);
        return [c.key, {max: Math.max(...v), min: Math.min(...v)}];
    }));
    const tone = (c, r) => {
        const e = extremes[c.key];
        if(e.max == e.min) return '';
        if(r[c.key] == e.max) return c.low ? 'worst' : 'best';
        if(r[c.key] == e.min) return c.low ? 'best' : 'worst';
        return '';
    };

    // ---------- superlatives
    const lead = (f, dir = 1) => [...rows].sort((a, b) => dir * (f(b) - f(a)))[0];
    const supers = [
        {label: 'Most titles', r: lead(r => r.titles * 100 + r.dynastyTitles), val: (r) => `${r.titles} titles`},
        {label: 'Best all-time record', r: lead(r => r.pct), val: (r) => `${rec(r)} (${pctTxt(r.pct)})`},
        {label: 'Shrewdest trader', r: lead(r => r.tradeNet), val: (r) => `${signed(r.tradeNet)} net in trades`},
        {label: 'Most fleeced', r: lead(r => -r.tradeNet), val: (r) => `${signed(r.tradeNet)} net in trades`},
        {label: 'Waiver king', r: lead(r => r.pickupValue), val: (r) => `${fmt1(r.pickupValue)} from pickups`},
        {label: 'Busiest dealer', r: lead(r => r.trades), val: (r) => `${r.trades} trades`},
        {label: 'Luckiest', r: lead(r => r.luck), val: (r) => `${signed(r.luck)} wins vs expected`},
        {label: 'Unluckiest', r: lead(r => -r.luck), val: (r) => `${signed(r.luck)} wins vs expected`},
    ];

    // ---------- head-to-head grid
    const cell = (r, o) => T[r].h2h[o];
    const cellTone = (h) => {
        if(!h || !h.games) return '';
        const p = (h.w + h.t / 2) / h.games;
        return p >= 0.7 ? 'g2' : p > 0.5 ? 'g1' : p <= 0.3 ? 'r2' : p < 0.5 ? 'r1' : 'even';
    };
    let gridOrder = [...rows].sort((a, b) => b.pct - a.pct).map(r => r.roster);

    // ---------- leaderboards
    const groups = [
        {id: 'trades', label: 'Trades', boards: [
            {id: 'lopsided', label: 'Most lopsided trades', kind: 'trade', list: L.lopsided, blurb: 'The winning side’s edge: half the gap between the two sides’ net value, in points above replacement.'},
            {id: 'blockbusters', label: 'Biggest blockbusters', kind: 'trade', list: L.blockbusters, blurb: 'Trades that moved the most total value, both sides combined.'},
        ]},
        {id: 'wire', label: 'Waiver wire', boards: [
            {id: 'pickups', label: 'Best adds', kind: 'pickup', list: L.pickups, blurb: `Lineup points above replacement from the add until he left the roster, since ${first}.`},
            {id: 'drops', label: 'Costliest drops', kind: 'drop', list: L.drops, blurb: 'Lineup points above replacement he put up for other teams, through the end of the following season.'},
        ]},
        {id: 'games', label: 'Games', boards: [
            {id: 'high', label: 'Highest scores', kind: 'score', list: L.highScores},
            {id: 'low', label: 'Lowest scores', kind: 'score', list: L.lowScores},
            {id: 'blowouts', label: 'Biggest blowouts', kind: 'game', list: L.blowouts},
            {id: 'closest', label: 'Closest games', kind: 'game', list: L.closest},
            {id: 'tough', label: 'Toughest losses', kind: 'score', list: L.toughLosses, blurb: 'The highest scores that still lost.'},
            {id: 'ugly', label: 'Ugliest wins', kind: 'score', list: L.uglyWins, blurb: 'The lowest scores that still won.'},
        ]},
        {id: 'seasons', label: 'Seasons', boards: [
            {id: 'best', label: 'Best records', kind: 'season', list: L.bestSeasons},
            {id: 'worst', label: 'Worst records', kind: 'season', list: L.worstSeasons},
            {id: 'ppg', label: 'Most points per game', kind: 'season', list: L.ppgSeasons},
        ]},
        {id: 'streaks', label: 'Streaks', boards: [
            {id: 'win', label: 'Win streaks', kind: 'streak', list: L.winStreaks},
            {id: 'loss', label: 'Losing streaks', kind: 'streak', list: L.lossStreaks},
        ]},
        {id: 'players', label: 'Players', boards: [
            {id: 'weeks', label: 'Best single games', kind: 'pweek', list: L.playerWeeks, blurb: `Points in a team’s starting lineup, since ${first}.`},
            {id: 'pseasons', label: 'Best seasons for one team', kind: 'pseason', list: L.playerSeasons, blurb: `Lineup points for one team in one season, since ${first}.`},
        ]},
    ];
    let active = Object.fromEntries(groups.map(g => [g.id, g.boards[0].id]));
    const SHOW = 10;
    const assetList = (got) => got.map(m => m.asset);
</script>

<div class="leagueBoard">
    <section>
        <h2>League leaders</h2>
        <div class="supers">
            {#each supers as s}
                <button class="super" on:click={() => openTeam(s.r.roster)}>
                    <span class="label">{s.label}</span>
                    <span class="who">{#if avatarOf(s.r.roster)}<img src={avatarOf(s.r.roster)} alt="" on:error={hideImg} />{/if}{nm(s.r.roster)}</span>
                    <span class="sub">{s.val(s.r)}</span>
                </button>
            {/each}
        </div>
    </section>

    <section>
        <h3>All-time table</h3>
        <p class="note">Tap a column to sort, or a team to open its page. Records are regular season since {allFrom}; playoffs, luck and weekly scores since {first}. Green marks the league best in each column, red the worst.</p>
        <div class="tableWrap">
            <table class="allTime">
                <thead>
                    <tr>
                        <th class="rank">#</th>
                        <th class="teamCol">Team</th>
                        {#each columns as c}
                            <th class="num" aria-sort={sortKey == c.key ? (sortDir < 0 ? 'descending' : 'ascending') : 'none'}>
                                <button class="sort" class:on={sortKey == c.key} on:click={() => sortBy(c.key)}>{c.label}{#if sortKey == c.key}<span aria-hidden="true">{sortDir < 0 ? ' ↓' : ' ↑'}</span>{/if}</button>
                            </th>
                        {/each}
                    </tr>
                </thead>
                <tbody>
                    {#each sorted as r, i (r.roster)}
                        <tr>
                            <td class="rank">{i + 1}</td>
                            <td class="teamCol"><button class="link team" on:click={() => openTeam(r.roster)}>{#if avatarOf(r.roster)}<img src={avatarOf(r.roster)} alt="" on:error={hideImg} />{/if}{nm(r.roster)}</button></td>
                            {#each columns as c}
                                <td class="num {tone(c, r)}" class:sorted={sortKey == c.key}>{c.fmt(r)}{#if c.sub && c.sub(r)}<span class="cellSub">{c.sub(r)}</span>{/if}</td>
                            {/each}
                        </tr>
                    {/each}
                </tbody>
            </table>
        </div>
        <details class="method">
            <summary>What the columns mean</summary>
            <p><strong>Trade net</strong> adds up every trade’s value for the team: what came in minus what went out, in points above replacement (the same scoring as the team pages). <strong>Pickup value</strong> is the lineup points above replacement from every waiver claim and free-agent signing. <strong>Drop cost</strong> is what dropped players then scored for other teams. <strong>Luck</strong> is actual wins minus the wins you’d expect from playing every team every week.</p>
        </details>
    </section>

    <section>
        <h3>Head to head</h3>
        <p class="note">Each row’s record against each column’s team, every game since {first}. Rows and columns run from the best all-time record down.</p>
        <div class="tableWrap">
            <table class="grid">
                <thead>
                    <tr>
                        <th class="teamCol"></th>
                        {#each gridOrder as o}<th class="gh" title={nm(o)}>{abbr(o)}</th>{/each}
                    </tr>
                </thead>
                <tbody>
                    {#each gridOrder as r}
                        <tr>
                            <th class="teamCol rowHead"><button class="link team" on:click={() => openTeam(r)}>{nm(r)}</button></th>
                            {#each gridOrder as o}
                                {@const h = cell(r, o)}
                                <td class="gc {cellTone(h)}" title={h ? `${nm(r)} vs ${nm(o)}: ${rec(h)}` : ''}>{r == o ? '' : h ? rec(h) : '—'}</td>
                            {/each}
                        </tr>
                    {/each}
                </tbody>
            </table>
        </div>
    </section>

    {#each groups as g}
        {@const b = g.boards.find(x => x.id == active[g.id])}
        <section>
            <h3>{g.label}</h3>
            {#if g.boards.length > 1}
                <div class="chips" role="group" aria-label="{g.label} leaderboard">
                    {#each g.boards as x}<button class:on={active[g.id] == x.id} aria-pressed={active[g.id] == x.id} on:click={() => active[g.id] = x.id}>{x.label}</button>{/each}
                </div>
            {/if}
            {#if b.blurb}<p class="note">{b.blurb}</p>{/if}
            <div class="tableWrap">
                <table class="board">
                    {#if b.kind == 'trade'}
                        <thead><tr><th class="rank">#</th><th class="num">{b.id == 'lopsided' ? 'Edge' : 'Value moved'}</th><th>Winner got</th><th>Loser got</th><th>When</th></tr></thead>
                        <tbody>
                            {#each b.list.slice(0, SHOW) as t, i (t.tx)}
                                {@const w = t.sides.find(s => s.roster == t.winner)}
                                {@const lo = t.sides.filter(s => s.roster != t.winner)}
                                <tr>
                                    <td class="rank">{i + 1}</td>
                                    <td class="num strong">{b.id == 'lopsided' ? signed(t.margin) : fmt1(t.moved)}</td>
                                    <td class="assets"><span class="tm">{nm(t.winner)}</span>
                                        {#each assetList(w.got) as a, j}{j ? ', ' : ''}<button class="link" on:click={() => select(a)}>{assetLabel(a)}</button>{/each}</td>
                                    <td class="assets">{#each lo as s}<span class="tm">{nm(s.roster)}</span>{#each assetList(s.got) as a, j}{j ? ', ' : ''}<button class="link" on:click={() => select(a)}>{assetLabel(a)}</button>{/each}{#if !s.got.length}<span class="muted">FAAB only</span>{/if}{/each}</td>
                                    <td class="date">{shortDate(t.ts)}{#if t.source == 'hq'}<span class="cellSub">HQ ledger</span>{/if}</td>
                                </tr>
                            {/each}
                        </tbody>
                    {:else if b.kind == 'pickup'}
                        <thead><tr><th class="rank">#</th><th class="num">Value</th><th>Player</th><th>Team</th><th>Added</th><th class="num">Starts</th></tr></thead>
                        <tbody>
                            {#each b.list.slice(0, SHOW) as p, i}
                                <tr><td class="rank">{i + 1}</td><td class="num strong">{signed(p.lineupPar)}</td>
                                    <td><button class="link" on:click={() => select(p.player)}>{assetLabel(p.player)}</button> <span class="pos">{posTag(p.player)}</span></td>
                                    <td>{then(p.roster, p.season).name}{#if then(p.roster, p.season).now}<span class="cellSub">now {then(p.roster, p.season).now}</span>{/if}</td>
                                    <td class="date">{p.season} wk {p.week}{p.type == 'waiver' && p.bid != null ? ` · $${p.bid}` : p.type == 'free_agent' ? ' · FA' : ''}</td>
                                    <td class="num">{p.started}</td></tr>
                            {/each}
                        </tbody>
                    {:else if b.kind == 'drop'}
                        <thead><tr><th class="rank">#</th><th class="num">Cost</th><th>Player</th><th>Dropped by</th><th>Mostly for</th><th>When</th></tr></thead>
                        <tbody>
                            {#each b.list.slice(0, SHOW) as d, i}
                                <tr><td class="rank">{i + 1}</td><td class="num strong neg">{signed(-d.value)}</td>
                                    <td><button class="link" on:click={() => select(d.player)}>{assetLabel(d.player)}</button> <span class="pos">{posTag(d.player)}</span></td>
                                    <td>{then(d.roster, d.season).name}{#if then(d.roster, d.season).now}<span class="cellSub">now {then(d.roster, d.season).now}</span>{/if}</td><td>{d.by ? nm(d.by) : '—'}</td>
                                    <td class="date">{d.season} wk {d.week}</td></tr>
                            {/each}
                        </tbody>
                    {:else if b.kind == 'score'}
                        <thead><tr><th class="rank">#</th><th class="num">Score</th><th>Team</th><th>Opponent</th><th class="num">Result</th><th>When</th></tr></thead>
                        <tbody>
                            {#each b.list.slice(0, SHOW) as s, i}
                                <tr><td class="rank">{i + 1}</td><td class="num strong">{fmt2(s.pf)}</td>
                                    <td>{then(s.roster, s.season).name}{#if then(s.roster, s.season).now}<span class="cellSub">now {then(s.roster, s.season).now}</span>{/if}</td><td>{then(s.opp, s.season).name}{#if then(s.opp, s.season).now}<span class="cellSub">now {then(s.opp, s.season).now}</span>{/if}</td>
                                    <td class="num"><span class="res {s.res}">{s.res}</span> {fmt2(s.pf)}–{fmt2(s.pa)}</td>
                                    <td class="date">{when(s)}</td></tr>
                            {/each}
                        </tbody>
                    {:else if b.kind == 'game'}
                        <thead><tr><th class="rank">#</th><th class="num">Margin</th><th>Winner</th><th>Loser</th><th class="num">Score</th><th>When</th></tr></thead>
                        <tbody>
                            {#each b.list.slice(0, SHOW) as s, i}
                                <tr><td class="rank">{i + 1}</td><td class="num strong">{fmt2(s.pf - s.pa)}</td>
                                    <td>{then(s.roster, s.season).name}{#if then(s.roster, s.season).now}<span class="cellSub">now {then(s.roster, s.season).now}</span>{/if}</td><td>{then(s.opp, s.season).name}{#if then(s.opp, s.season).now}<span class="cellSub">now {then(s.opp, s.season).now}</span>{/if}</td>
                                    <td class="num">{fmt2(s.pf)}–{fmt2(s.pa)}</td><td class="date">{when(s)}</td></tr>
                            {/each}
                        </tbody>
                    {:else if b.kind == 'season'}
                        <thead><tr><th class="rank">#</th><th class="num">Record</th><th>Team</th><th class="num">Pts / game</th><th class="num">PF</th><th>Finish</th></tr></thead>
                        <tbody>
                            {#each b.list.slice(0, SHOW) as s, i}
                                <tr><td class="rank">{i + 1}</td><td class="num strong">{rec(s)}</td>
                                    <td>{then(s.roster, s.season).name}{#if then(s.roster, s.season).now}<span class="cellSub">now {then(s.roster, s.season).now}</span>{/if} <span class="muted">{s.season}</span></td>
                                    <td class="num">{fmt1(s.ppg)}</td><td class="num">{fmt2(s.pf)}</td>
                                    <td>{#if s.finish == 'Champion'}<span class="pill gold">Champion</span>{:else if s.finish && s.finish != 'Playoffs'}{s.finish}{:else}<span class="muted">{s.season < first && !s.finish ? '—' : 'Missed playoffs'}</span>{/if}</td></tr>
                            {/each}
                        </tbody>
                    {:else if b.kind == 'streak'}
                        <thead><tr><th class="rank">#</th><th class="num">Games</th><th>Team</th><th>From</th><th>To</th></tr></thead>
                        <tbody>
                            {#each b.list.slice(0, SHOW) as s, i}
                                <tr><td class="rank">{i + 1}</td><td class="num strong">{s.n}</td><td>{then(s.roster, s.end.season).name}{#if then(s.roster, s.end.season).now}<span class="cellSub">now {then(s.roster, s.end.season).now}</span>{/if}</td>
                                    <td class="date">{s.start.season} wk {s.start.week}</td>
                                    <td class="date">{#if s.active}<span class="pill live">Active</span>{:else}{s.end.season} wk {s.end.week}{/if}</td></tr>
                            {/each}
                        </tbody>
                    {:else if b.kind == 'pweek'}
                        <thead><tr><th class="rank">#</th><th class="num">Points</th><th>Player</th><th>Team</th><th>When</th></tr></thead>
                        <tbody>
                            {#each b.list.slice(0, SHOW) as p, i}
                                <tr><td class="rank">{i + 1}</td><td class="num strong">{fmt1(p.pts)}</td>
                                    <td><button class="link" on:click={() => select(p.player)}>{assetLabel(p.player)}</button> <span class="pos">{posTag(p.player)}</span></td>
                                    <td>{then(p.roster, p.season).name}{#if then(p.roster, p.season).now}<span class="cellSub">now {then(p.roster, p.season).now}</span>{/if}</td><td class="date">{p.season} wk {p.week}</td></tr>
                            {/each}
                        </tbody>
                    {:else if b.kind == 'pseason'}
                        <thead><tr><th class="rank">#</th><th class="num">Points</th><th>Player</th><th>Team</th><th class="num">Starts</th></tr></thead>
                        <tbody>
                            {#each b.list.slice(0, SHOW) as p, i}
                                <tr><td class="rank">{i + 1}</td><td class="num strong">{fmt1(p.pts)}</td>
                                    <td><button class="link" on:click={() => select(p.player)}>{assetLabel(p.player)}</button> <span class="pos">{posTag(p.player)}</span></td>
                                    <td>{then(p.roster, p.season).name}{#if then(p.roster, p.season).now}<span class="cellSub">now {then(p.roster, p.season).now}</span>{/if} <span class="muted">{p.season}</span></td><td class="num">{p.starts}</td></tr>
                            {/each}
                        </tbody>
                    {/if}
                </table>
            </div>
        </section>
    {/each}
    <p class="note">Game, streak and player boards cover {first} on, when Sleeper’s weekly results begin; playoff games count, consolation games don’t. Season boards include {allFrom}–{first - 1} from the HQ sheet.</p>
</div>

<style>
    .leagueBoard { display: grid; gap: 1.8em; }
    section { display: grid; gap: 0.6em; min-width: 0; }
    h2 { margin: 0; font-size: clamp(1.3rem, 4vw, 1.7rem); }
    h3 { margin: 0; font-family: var(--font-display, inherit); font-size: 1.15rem; border-bottom: 2px solid var(--blueOne); padding-bottom: 0.25em; }
    .label { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.07em; color: var(--g999); font-weight: 600; }
    .note { margin: 0; font-size: 0.82em; color: var(--g999); }
    .muted { color: var(--g999); }
    .supers { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 0.6em; }
    .super {
        display: grid; gap: 0.2em; text-align: left; font: inherit; color: inherit; cursor: pointer;
        background: var(--fff); border: 1px solid var(--ddd); border-radius: 8px; padding: 0.7em 0.85em;
    }
    .super:hover { border-color: var(--blueTwo); }
    .who { display: flex; align-items: center; gap: 0.4em; font-weight: 700; font-family: var(--font-display, inherit); font-size: 1.02rem; }
    .who img, .team img { width: 22px; height: 22px; border-radius: 50%; flex: none; }
    .sub, .cellSub { font-size: 0.82em; color: var(--g555); }
    .cellSub { display: block; font-size: 0.78em; color: var(--g999); }
    .tableWrap { overflow-x: auto; background: var(--fff); border: 1px solid var(--ddd); border-radius: 8px; }
    table { width: 100%; border-collapse: collapse; font-size: 0.88em; font-variant-numeric: tabular-nums; }
    th, td { padding: 0.45em 0.55em; text-align: left; border-bottom: 1px solid var(--eee); white-space: nowrap; vertical-align: top; }
    thead th { background: var(--headerPrimary); }
    .num { text-align: right; }
    .rank { color: var(--g999); width: 1.5em; text-align: right; }
    .strong { font-weight: 700; }
    .neg { color: var(--badge-drop-fg); }
    .teamCol { min-width: 11em; }
    .team { display: inline-flex; align-items: center; gap: 0.4em; font-weight: 600; }
    .sort { font: inherit; font-weight: 600; background: none; border: none; color: inherit; cursor: pointer; padding: 0; white-space: nowrap; }
    .sort.on { color: var(--blueTwo); }
    td.sorted { background: var(--transactHeader); }
    td.best { color: var(--keep-fg); font-weight: 700; }
    td.worst { color: var(--badge-drop-fg); font-weight: 700; }
    .grid th.gh { text-align: center; font-size: 0.8em; letter-spacing: 0.04em; cursor: help; }
    .grid .rowHead { background: var(--fff); font-weight: normal; }
    .gc { text-align: center; font-size: 0.92em; min-width: 3.4em; }
    .gc.g2 { background: color-mix(in srgb, var(--keep-edge) 35%, transparent); }
    .gc.g1 { background: color-mix(in srgb, var(--keep-edge) 15%, transparent); }
    .gc.r1 { background: color-mix(in srgb, var(--badge-drop-fg) 13%, transparent); }
    .gc.r2 { background: color-mix(in srgb, var(--badge-drop-fg) 30%, transparent); }
    .gc.even { background: var(--eee); }
    .chips { display: flex; flex-wrap: wrap; gap: 0.4em; }
    .chips button { font: inherit; font-size: 0.86em; padding: 0.32em 0.8em; border-radius: 999px; border: 1px solid var(--ddd); background: var(--fff); color: inherit; cursor: pointer; }
    .chips button.on { background: var(--blueOne); border-color: var(--blueOne); color: var(--fff); }
    .board .assets { white-space: normal; min-width: 14em; max-width: 26em; }
    .tm { display: block; font-weight: 600; font-size: 0.92em; }
    .pos { font-size: 0.8em; color: var(--g999); }
    .date { white-space: nowrap; }
    .res { display: inline-block; width: 1.4em; text-align: center; border-radius: 4px; font-weight: 700; font-size: 0.85em; }
    .res.W { background: var(--waiverAdd); color: var(--badge-add-fg); }
    .res.L { background: var(--waiverDrop); color: var(--badge-drop-fg); }
    .pill { display: inline-block; font-size: 0.78em; padding: 0.12em 0.55em; border-radius: 999px; }
    .pill.gold { background: var(--flag-edge); color: var(--fff); font-weight: 700; }
    .pill.live { background: var(--waiverAdd); color: var(--badge-add-fg); }
    .method summary { cursor: pointer; color: var(--g555); font-size: 0.88em; }
    .method p { font-size: 0.88em; color: var(--g555); max-width: 75ch; }
    .link { border: none; background: none; padding: 0; font: inherit; color: var(--blueTwo); cursor: pointer; text-align: left; }
    .link:hover { text-decoration: underline; }
</style>
