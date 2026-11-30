<script>
    // Team pages: records, rivalries, best and worst moves and single-game highs and lows for one franchise.
    // Data comes from teamHistory.js (history.teamHistory), built with the page.
    export let data, rosterIDs, teamsMap, teamName, currentTeamName, avatarOf, assetLabel, posTag, select, roster = null;

    const T = data.teams;
    const nameOf = currentTeamName;
    currentTeamName = (r) => nameOf(r).trim();
    const first = data.firstSleeper;
    const legacy = data.legacySeasons || [];
    const allFrom = Math.min(...Object.values(T).flatMap(t => t.seasons.map(s => s.season)));

    const teams = rosterIDs.map(r => ({roster: r, name: currentTeamName(r)})).sort((a, b) => a.name.localeCompare(b.name));
    if(roster == null || !T[roster]) roster = teams[0]?.roster;
    $: t = T[roster];

    const fmt1 = (x) => (Math.round(x * 10) / 10).toLocaleString(undefined, {minimumFractionDigits: 1, maximumFractionDigits: 1});
    const fmt2 = (x) => x.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2});
    const signed = (x) => (x > 0 ? '+' : x < 0 ? '−' : '') + fmt1(Math.abs(x));
    const pct = (w, l, tt = 0) => (w + l + tt) ? ((w + tt / 2) / (w + l + tt)).toFixed(3).replace(/^0/, '') : '—';
    const rec = (r) => `${r.w}–${r.l}${r.t ? `–${r.t}` : ''}`;
    const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
    const when = (g) => `${g.season} ${g.playoff ? (g.round || 'playoffs') : `week ${g.week}`}`;
    const shortDate = (ts) => new Date(ts).toLocaleDateString(undefined, {month: 'short', year: 'numeric'});
    const hideImg = (e) => { e.target.style.display = 'none'; };

    // every name this franchise has gone by, oldest first
    $: aliases = (() => {
        const seen = [];
        for(const s of Object.keys(teamsMap).map(Number).sort((a, b) => a - b)) {
            const n = teamsMap[s]?.[roster]?.team?.name?.trim();
            if(n && !seen.some(x => x.name.toLowerCase() == n.toLowerCase())) seen.push({name: n, season: s});
        }
        return seen.filter(x => x.name != currentTeamName(roster).trim());
    })();

    $: h2hRows = Object.entries(t.h2h).map(([opp, h]) => ({opp: parseInt(opp), ...h, p: (h.w + h.t / 2) / (h.games || 1)}))
        .sort((a, b) => b.p - a.p || (b.pf - b.pa) - (a.pf - a.pa));
    $: favorite = h2hRows.filter(h => h.games >= 3)[0];
    $: nemesis = [...h2hRows].filter(h => h.games >= 3).sort((a, b) => a.p - b.p || (a.pf - a.pa) - (b.pf - b.pa))[0];
    $: titleYears = t.titles.map(c => c.season);
    $: champSeasons = new Set(titleYears);
    $: legacyRec = t.seasons.filter(s => s.source == 'hq').reduce((a, s) => ({w: a.w + s.w, l: a.l + s.l, t: a.t + s.t}), {w: 0, l: 0, t: 0});
    $: bestSeason = [...t.seasons].filter(s => !s.inProgress).sort((a, b) => (b.w / (b.w + b.l + b.t)) - (a.w / (a.w + a.l + a.t)) || b.pf - a.pf)[0];
    $: worstSeason = [...t.seasons].filter(s => !s.inProgress).sort((a, b) => (a.w / (a.w + a.l + a.t)) - (b.w / (b.w + b.l + b.t)) || a.pf - b.pf)[0];

    const moveNote = (m) => m.note == 'became' && m.became ? `became ${assetLabel(m.became)}` : m.note;
</script>

<div class="teams">
    <div class="picker" role="group" aria-label="Team">
        {#each teams as tm}
            <button class:active={roster == tm.roster} aria-pressed={roster == tm.roster} on:click={() => roster = tm.roster}>
                {#if avatarOf(tm.roster)}<img src={avatarOf(tm.roster)} alt="" on:error={hideImg} />{/if}
                <span>{tm.name}</span>
            </button>
        {/each}
    </div>

    {#key roster}
    <header class="teamHead">
        {#if avatarOf(roster)}<img class="bigAvatar" src={avatarOf(roster)} alt="" on:error={hideImg} />{/if}
        <div>
            <h2>{currentTeamName(roster)}</h2>
            {#if aliases.length}<p class="aka">Also played as {#each aliases as a, i}{i ? (i == aliases.length - 1 ? ' and ' : ', ') : ''}<span>{a.name}</span> <span class="yr">({a.season})</span>{/each}</p>{/if}
        </div>
    </header>

    <div class="tiles">
        <div class="tile">
            <span class="label">All-time record</span>
            <span class="big">{rec(t.total)}</span>
            <span class="sub">{pct(t.total.w, t.total.l, t.total.t)} · regular season since {allFrom}</span>
        </div>
        <div class="tile">
            <span class="label">League titles</span>
            <span class="big">{t.titles.length}</span>
            <span class="sub">{#if titleYears.length}{titleYears.join(', ')}{:else}None yet{/if}</span>
        </div>
        <div class="tile">
            <span class="label">Playoffs since {first}</span>
            <span class="big">{t.playoffs.apps} of {t.playoffs.seasons}</span>
            <span class="sub">{rec(t.playoffs)} in playoff games</span>
        </div>
        <div class="tile">
            <span class="label">Points for / against</span>
            <span class="big">{Math.round(t.total.pf).toLocaleString()}</span>
            <span class="sub">vs {Math.round(t.total.pa).toLocaleString()} allowed ({signed(t.total.pf - t.total.pa)})</span>
        </div>
    </div>

    {#if t.titles.some(c => c.formerOwner)}
        <p class="note">Titles marked † were won by this franchise’s previous owner.</p>
    {/if}

    <!-- seasons -->
    <section>
        <h3>Season by season</h3>
        <div class="tableWrap">
            <table>
                <thead><tr><th>Season</th><th>Team name</th><th class="num">Record</th><th class="num">Finish</th><th class="num">PF</th><th class="num">PA</th><th>Postseason</th></tr></thead>
                <tbody>
                    {#each [...t.seasons].reverse() as s}
                        <tr class:champ={champSeasons.has(s.season)}>
                            <td class="num yrCell">{s.season}</td>
                            <td>{teamName(roster, s.season)}</td>
                            <td class="num">{rec(s)}</td>
                            <td class="num">{ordinal(s.rank)}</td>
                            <td class="num">{fmt2(s.pf)}</td>
                            <td class="num">{fmt2(s.pa)}</td>
                            <td>
                                {#if s.inProgress}<span class="pill live">In progress</span>
                                {:else if s.finish == 'Champion'}<span class="pill gold">Champion{t.titles.find(c => c.season == s.season)?.formerOwner ? ' †' : ''}</span>
                                {:else if s.finish == 'Runner-up'}<span class="pill silver">Runner-up</span>
                                {:else if s.finish && s.finish != 'Missed playoffs'}<span class="pill">{s.finish}</span>
                                {:else if s.finish}<span class="muted">Missed playoffs</span>
                                {:else}<span class="muted">—</span>{/if}
                            </td>
                        </tr>
                    {/each}
                </tbody>
            </table>
        </div>
        <p class="note">
            {#if legacy.length}{Math.min(...legacy)}–{Math.max(...legacy)} records ({rec(legacyRec)}) are season totals from the HQ sheet; playoff results before {first} only show titles. {/if}
            Finish is the regular-season place by record, then points. {#if t.titles.some(c => c.season < allFrom)}Earlier titles: {t.titles.filter(c => c.season < allFrom).map(c => `${c.season} (${c.team}${c.formerOwner ? ' †' : ''})`).join(', ')}.{/if}
        </p>
    </section>

    <!-- rivals -->
    <section>
        <h3>Head to head</h3>
        <div class="callouts">
            {#if favorite}
                <div class="callout good">
                    <span class="label">Favorite opponent</span>
                    <strong>{currentTeamName(favorite.opp)}</strong>
                    <span>{rec(favorite)} ({pct(favorite.w, favorite.l, favorite.t)}), outscored them by {fmt1(favorite.pf - favorite.pa)}</span>
                </div>
            {/if}
            {#if nemesis && nemesis.opp != favorite?.opp}
                <div class="callout bad">
                    <span class="label">Nemesis</span>
                    <strong>{currentTeamName(nemesis.opp)}</strong>
                    <span>{rec(nemesis)} ({pct(nemesis.w, nemesis.l, nemesis.t)}), {nemesis.pf >= nemesis.pa ? 'despite outscoring them' : 'outscored'} by {fmt1(Math.abs(nemesis.pf - nemesis.pa))}</span>
                </div>
            {/if}
        </div>
        <div class="tableWrap">
            <table>
                <thead><tr><th>Opponent</th><th class="num">Record</th><th class="num">Win %</th><th class="num">Avg score</th><th class="num">Playoffs</th><th>Biggest win</th><th>Last meeting</th></tr></thead>
                <tbody>
                    {#each h2hRows as h (h.opp)}
                        <tr>
                            <td>{currentTeamName(h.opp)}</td>
                            <td class="num strong">{rec(h)}</td>
                            <td class="num">{pct(h.w, h.l, h.t)}</td>
                            <td class="num">{fmt1(h.pf / h.games)}–{fmt1(h.pa / h.games)}</td>
                            <td class="num">{h.pw + h.pl ? `${h.pw}–${h.pl}` : '—'}</td>
                            <td class="small">{h.bigWin ? `by ${fmt1(h.bigWin.margin)}, ${h.bigWin.season} wk ${h.bigWin.week}` : '—'}</td>
                            <td class="small"><span class="res {h.last.res}">{h.last.res}</span> {fmt1(h.last.pf)}–{fmt1(h.last.pa)}, {h.last.season}{h.last.playoff ? ' playoffs' : ` wk ${h.last.week}`}</td>
                        </tr>
                    {/each}
                </tbody>
            </table>
        </div>
        <p class="note">Every regular-season and playoff game since Sleeper ({first}); weekly matchups before that weren’t kept.</p>
    </section>

    <!-- trades -->
    <section>
        <h3>Trades</h3>
        <p class="lede">{t.trades.count} trades since {allFrom}{#if t.trades.topPartner}, {t.trades.topPartner.n} of them with {currentTeamName(t.trades.topPartner.roster)}{/if}. Net value across all of them: <strong class:pos={t.trades.balance > 0} class:neg={t.trades.balance < 0}>{signed(t.trades.balance)}</strong> points above replacement.</p>
        <div class="pair">
            {#each [[t.trades.best[0]?.net > 0 ? 'Best trade' : 'Least-bad trade', t.trades.best[0], t.trades.best[0]?.net > 0 ? 'good' : 'plain'], ['Worst trade', t.trades.worst[0], 'bad']] as [label, tr, tone]}
                {#if tr}
                    <article class="card {tone}">
                        <div class="cardHead">
                            <span class="label">{label}</span>
                            <span class="net">{signed(tr.net)}</span>
                        </div>
                        <p class="meta">{shortDate(tr.ts)} with {tr.partners.map(p => currentTeamName(p)).join(' & ')}{tr.source == 'hq' ? ' · HQ ledger' : ''}</p>
                        <div class="sides">
                            <div>
                                <span class="sideLabel">Got</span>
                                <ul>
                                    {#each tr.got as m}<li><button class="link" on:click={() => select(m.asset)}>{assetLabel(m.asset)}</button> <span class="val">{signed(m.value)}</span>{#if moveNote(m)}<span class="why">{moveNote(m)}</span>{/if}</li>{/each}
                                    {#if tr.faabIn}<li>${tr.faabIn} FAAB</li>{/if}
                                </ul>
                            </div>
                            <div>
                                <span class="sideLabel">Gave</span>
                                <ul>
                                    {#each tr.gave as m}<li><button class="link" on:click={() => select(m.asset)}>{assetLabel(m.asset)}</button> <span class="val">{signed(m.value)}</span>{#if moveNote(m)}<span class="why">{moveNote(m)}</span>{/if}</li>{/each}
                                    {#if tr.faabOut}<li>${tr.faabOut} FAAB</li>{/if}
                                </ul>
                            </div>
                        </div>
                    </article>
                {/if}
            {/each}
        </div>
        <details class="method">
            <summary>How trades are scored</summary>
            <p>Each player is worth what he produced for the team that got him, from the trade until he left that roster: starting-lineup points above a replacement-level starter at his position, week by week from {first}. Before {first}, it is his season points above replacement, prorated for the weeks he was on the roster. A pick counts the player it was used on, if the team that got it used it. A player or pick flipped in a later trade also gets an equal share of everything that later trade brought back, so a trade keeps paying off through what it turned into.</p>
        </details>
    </section>

    <!-- waivers -->
    <section>
        <h3>Waiver wire</h3>
        <p class="lede">{t.pickups.waivers} waiver claims and {t.pickups.freeAgents} free-agent signings since {first}, ${t.pickups.faab} FAAB spent{#if t.pickups.biggestBid}. Biggest bid: ${t.pickups.biggestBid.bid} on <button class="link" on:click={() => select(t.pickups.biggestBid.player)}>{assetLabel(t.pickups.biggestBid.player)}</button> ({t.pickups.biggestBid.season}){/if}.</p>
        <div class="pair">
            {#if t.pickups.best[0]}
                {@const p = t.pickups.best[0]}
                <article class="card good">
                    <div class="cardHead"><span class="label">Best pickup</span><span class="net">{signed(p.lineupPar)}</span></div>
                    <p class="headline"><button class="link" on:click={() => select(p.player)}>{assetLabel(p.player)}</button> <span class="pos">{posTag(p.player)}</span></p>
                    <p class="meta">{p.type == 'waiver' ? `Waiver claim${p.bid != null ? ` for $${p.bid}` : ''}` : 'Free agent'}, {p.season} week {p.week}. {p.started} starts, {fmt1(p.lineupPts)} lineup points; {p.stillThere ? 'still on the roster' : `stayed through ${p.through.season} week ${p.through.week}`}.</p>
                    {#if t.pickups.best.length > 1}<p class="also">Also: {#each t.pickups.best.slice(1) as q, i}{i ? ', ' : ''}<button class="link" on:click={() => select(q.player)}>{assetLabel(q.player)}</button> ({signed(q.lineupPar)}){/each}</p>{/if}
                </article>
            {/if}
            {#if t.pickups.worstDrops[0]}
                {@const d = t.pickups.worstDrops[0]}
                <article class="card bad">
                    <div class="cardHead"><span class="label">Drop that hurt most</span><span class="net">{signed(-d.value)}</span></div>
                    <p class="headline"><button class="link" on:click={() => select(d.player)}>{assetLabel(d.player)}</button> <span class="pos">{posTag(d.player)}</span></p>
                    <p class="meta">Dropped {d.season} week {d.week}. Went on to put {fmt1(d.value)} points above replacement into other lineups over {d.starts} starts{#if d.by}, mostly for {currentTeamName(d.by)}{/if}, through the end of the next season.</p>
                    {#if t.pickups.worstDrops.length > 1}<p class="also">Also: {#each t.pickups.worstDrops.slice(1) as q, i}{i ? ', ' : ''}<button class="link" on:click={() => select(q.player)}>{assetLabel(q.player)}</button> ({signed(-q.value)}){/each}</p>{/if}
                </article>
            {/if}
        </div>
    </section>

    <!-- games -->
    <section>
        <h3>Game records</h3>
        <div class="grid">
            {#each [
                ['Highest score', t.highGame, 'W'],
                ['Lowest score', t.lowGame, 'L'],
                ['Toughest loss', t.toughestLoss, 'L'],
                ['Luckiest win', t.luckiestWin, 'W'],
                ['Biggest blowout', t.biggestWin, 'W'],
                ['Worst beating', t.worstLoss, 'L'],
            ] as [label, g]}
                {#if g}
                    <div class="stat">
                        <span class="label">{label}</span>
                        <span class="score">{fmt2(g.pf)}<span class="vs">–{fmt2(g.pa)}</span></span>
                        <span class="sub">vs {currentTeamName(g.opp)}, {when(g)}</span>
                        {#if label == 'Toughest loss' && g.of}<span class="why">Outscored {g.beat} of the other {g.of} teams that week and still lost by {fmt2(g.pa - g.pf)}.</span>
                        {:else if label == 'Luckiest win' && g.of}<span class="why">Beat only {g.beat} of {g.of} teams’ scores that week and still won.</span>
                        {:else if label == 'Biggest blowout' || label == 'Worst beating'}<span class="why">Margin {fmt2(Math.abs(g.pf - g.pa))}.</span>{/if}
                    </div>
                {/if}
            {/each}
        </div>
        <p class="note">Since {first}; the playoffs count, consolation games don’t.</p>
    </section>

    <!-- players -->
    <section>
        <h3>Players</h3>
        <div class="pair">
            <article class="card plain">
                <div class="cardHead"><span class="label">Franchise MVPs</span></div>
                <p class="meta">Points above replacement while on this roster, since {allFrom}.</p>
                <ol class="ranked">
                    {#each t.franchisePlayers as p}
                        <li><button class="link" on:click={() => select(p.player)}>{assetLabel(p.player)}</button> <span class="pos">{posTag(p.player)}</span><span class="val">{fmt1(p.value)}</span><span class="why">{p.from}–{p.to ?? 'now'}</span></li>
                    {/each}
                </ol>
            </article>
            <article class="card plain">
                <div class="cardHead"><span class="label">Most lineup points</span></div>
                <p class="meta">Raw points scored in this team’s starting lineup since {first}.</p>
                <ol class="ranked">
                    {#each t.scorers as p}
                        <li><button class="link" on:click={() => select(p.player)}>{assetLabel(p.player)}</button> <span class="pos">{posTag(p.player)}</span><span class="val">{fmt1(p.pts)}</span><span class="why">{p.starts} starts</span></li>
                    {/each}
                </ol>
                {#if t.bestWeek}<p class="also">Best single game: <button class="link" on:click={() => select(t.bestWeek.player)}>{assetLabel(t.bestWeek.player)}</button>, {fmt1(t.bestWeek.pts)} points in {t.bestWeek.season} week {t.bestWeek.week}.</p>{/if}
            </article>
        </div>
    </section>

    <!-- draft -->
    {#if t.draft.bestPick || t.draft.steal || t.draft.bust}
        <section>
            <h3>Rookie draft</h3>
            <div class="grid">
                {#if t.draft.bestPick}
                    <div class="stat"><span class="label">Most valuable pick</span><span class="headline"><button class="link" on:click={() => select(t.draft.bestPick.player)}>{assetLabel(t.draft.bestPick.player)}</button></span><span class="sub">{t.draft.bestPick.season} pick {t.draft.bestPick.pickLabel} · {Math.round(t.draft.bestPick.par).toLocaleString()} pts above replacement</span></div>
                {/if}
                {#if t.draft.steal && t.draft.steal.steal > 0}
                    <div class="stat"><span class="label">Biggest steal</span><span class="headline"><button class="link" on:click={() => select(t.draft.steal.player)}>{assetLabel(t.draft.steal.player)}</button></span><span class="sub">{t.draft.steal.season} pick {t.draft.steal.pickLabel} · {signed(t.draft.steal.steal)} per season over the slot</span></div>
                {/if}
                {#if t.draft.bust}
                    <div class="stat"><span class="label">First-round miss</span><span class="headline"><button class="link" on:click={() => select(t.draft.bust.player)}>{assetLabel(t.draft.bust.player)}</button></span><span class="sub">{t.draft.bust.season} pick {t.draft.bust.pickLabel} · {fmt1(-t.draft.bust.steal)} per season short of the slot</span></div>
                {/if}
            </div>
        </section>
    {/if}

    <!-- fun -->
    <section>
        <h3>Odds and ends</h3>
        <dl class="facts">
            {#if t.streaks.win}<div><dt>Longest win streak</dt><dd>{t.streaks.win.n} games ({t.streaks.win.start.season} wk {t.streaks.win.start.week} to {t.streaks.win.end.season == t.streaks.win.start.season ? '' : `${t.streaks.win.end.season} `}wk {t.streaks.win.end.week})</dd></div>{/if}
            {#if t.streaks.loss}<div><dt>Longest losing streak</dt><dd>{t.streaks.loss.n} games ({t.streaks.loss.start.season} wk {t.streaks.loss.start.week} to {t.streaks.loss.end.season == t.streaks.loss.start.season ? '' : `${t.streaks.loss.end.season} `}wk {t.streaks.loss.end.week})</dd></div>{/if}
            {#if t.streaks.current}<div><dt>Current streak</dt><dd>{t.streaks.current.res}{t.streaks.current.n}</dd></div>{/if}
            <div><dt>Luck</dt><dd>{t.allPlay.actual} wins vs {fmt1(t.allPlay.expected)} expected from weekly scores ({signed(t.allPlay.luck)}). Against every team every week: {t.allPlay.w}–{t.allPlay.l}.</dd></div>
            <div><dt>Top score of the week</dt><dd>{t.weeklyTops} times in {t.gamesPlayed} weeks (lowest score {t.weeklyBottoms} times)</dd></div>
            {#if bestSeason}<div><dt>Best season</dt><dd>{bestSeason.season}, {rec(bestSeason)}</dd></div>{/if}
            {#if worstSeason}<div><dt>Worst season</dt><dd>{worstSeason.season}, {rec(worstSeason)}</dd></div>{/if}
            {#if t.closestLoss}<div><dt>Closest loss</dt><dd>by {fmt2(t.closestLoss.pa - t.closestLoss.pf)} to {currentTeamName(t.closestLoss.opp)}, {when(t.closestLoss)}</dd></div>{/if}
            {#if t.longestTenured.length}<div><dt>Longest-tenured players</dt><dd>{#each t.longestTenured as p, i}{i ? ', ' : ''}<button class="link" on:click={() => select(p.player)}>{assetLabel(p.player)}</button> (since {new Date(p.ts).getFullYear()}){/each}</dd></div>{/if}
        </dl>
        <p class="note">Streaks, luck and weekly ranks use regular-season games since {first}. Expected wins assume you played every team each week.</p>
    </section>
    {/key}
</div>

<style>
    .teams { display: grid; gap: 1.6em; }
    .picker { display: flex; flex-wrap: wrap; gap: 0.4em; }
    .picker button {
        display: inline-flex; align-items: center; gap: 0.4em;
        font: inherit; font-size: 0.85em; padding: 0.3em 0.75em 0.3em 0.35em;
        border-radius: 999px; border: 1px solid var(--ddd); background: var(--fff); color: inherit; cursor: pointer;
    }
    .picker button img { width: 20px; height: 20px; border-radius: 50%; }
    .picker button.active { background: var(--blueOne); border-color: var(--blueOne); color: var(--fff); }
    .teamHead { display: flex; align-items: center; gap: 0.9em; }
    .teamHead h2 { margin: 0; font-size: clamp(1.4rem, 4.5vw, 2rem); }
    .bigAvatar { width: 56px; height: 56px; border-radius: 50%; flex: none; }
    .aka { margin: 0.25em 0 0; color: var(--g555); font-size: 0.9em; }
    .yr { color: var(--g999); font-size: 0.9em; }
    section { display: grid; gap: 0.7em; min-width: 0; }
    h3 { margin: 0; font-family: var(--font-display, inherit); font-size: 1.15rem; border-bottom: 2px solid var(--blueOne); padding-bottom: 0.25em; }
    .label { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.07em; color: var(--g999); font-weight: 600; }
    .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 0.6em; }
    .tile { display: grid; gap: 0.15em; background: var(--fff); border: 1px solid var(--ddd); border-radius: 8px; padding: 0.75em 0.9em; }
    .big { font-family: var(--font-display, inherit); font-size: 1.7rem; font-weight: 700; font-variant-numeric: tabular-nums; color: var(--blueOne); }
    .sub { font-size: 0.85em; color: var(--g555); }
    .note { margin: 0; font-size: 0.82em; color: var(--g999); }
    .lede { margin: 0; }
    .tableWrap { overflow-x: auto; background: var(--fff); border: 1px solid var(--ddd); border-radius: 8px; }
    table { width: 100%; border-collapse: collapse; font-size: 0.9em; font-variant-numeric: tabular-nums; }
    th, td { padding: 0.5em 0.6em; text-align: left; border-bottom: 1px solid var(--eee); white-space: nowrap; }
    thead th { background: var(--headerPrimary); }
    .num { text-align: right; }
    .strong { font-weight: 700; }
    .small { font-size: 0.88em; color: var(--g555); }
    .muted { color: var(--g999); }
    tr.champ td { background: var(--flag-bg); }
    .yrCell { font-weight: 600; }
    .pill { display: inline-block; font-size: 0.78em; padding: 0.12em 0.55em; border-radius: 999px; background: var(--badge-trade-bg); color: var(--badge-trade-fg); }
    .pill.gold { background: var(--flag-edge); color: var(--fff); font-weight: 700; }
    .pill.silver { background: var(--ddd); color: var(--g111); }
    .pill.live { background: var(--waiverAdd); color: var(--badge-add-fg); }
    .res { display: inline-block; width: 1.4em; text-align: center; border-radius: 4px; font-weight: 700; font-size: 0.85em; }
    .res.W { background: var(--waiverAdd); color: var(--badge-add-fg); }
    .res.L { background: var(--waiverDrop); color: var(--badge-drop-fg); }
    .callouts { display: flex; flex-wrap: wrap; gap: 0.6em; }
    .callout { flex: 1 1 240px; display: grid; gap: 0.1em; padding: 0.6em 0.8em; border-radius: 8px; border: 1px solid var(--ddd); background: var(--fff); }
    .callout.good, .card.good { border-left: 4px solid var(--keep-edge); }
    .callout.bad, .card.bad { border-left: 4px solid var(--badge-drop-fg); }
    .pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 0.7em; }
    .card { display: grid; gap: 0.45em; align-content: start; background: var(--fff); border: 1px solid var(--ddd); border-radius: 8px; padding: 0.8em 0.9em; min-width: 0; }
    .cardHead { display: flex; justify-content: space-between; align-items: baseline; gap: 0.5em; }
    .net { font-family: var(--font-display, inherit); font-weight: 700; font-size: 1.3rem; font-variant-numeric: tabular-nums; }
    .card.good .net, .pos { color: var(--keep-fg); }
    .card.bad .net, .neg { color: var(--badge-drop-fg); }
    .meta { margin: 0; font-size: 0.88em; color: var(--g555); }
    .headline { margin: 0; font-weight: 600; font-size: 1.05em; }
    .also { margin: 0; font-size: 0.85em; color: var(--g555); }
    .sides { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 0.6em; }
    .sides > div { background: var(--transactHeader); border-radius: 6px; padding: 0.45em 0.6em; }
    .sideLabel { font-size: 0.75em; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--g999); }
    .sides ul, .ranked { margin: 0.2em 0 0; padding-left: 1.1em; display: grid; gap: 0.2em; font-size: 0.9em; }
    .val { font-variant-numeric: tabular-nums; font-weight: 600; margin-left: 0.3em; }
    .why { display: block; font-size: 0.82em; color: var(--g999); }
    .pos { font-size: 0.8em; color: var(--g999); }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 0.6em; }
    .stat { display: grid; gap: 0.15em; align-content: start; background: var(--fff); border: 1px solid var(--ddd); border-radius: 8px; padding: 0.7em 0.85em; }
    .score { font-family: var(--font-display, inherit); font-size: 1.45rem; font-weight: 700; font-variant-numeric: tabular-nums; }
    .vs { font-size: 0.65em; color: var(--g999); font-weight: 600; }
    .facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 0.5em 1.2em; margin: 0; }
    .facts div { border-bottom: 1px solid var(--eee); padding-bottom: 0.4em; }
    .facts dt { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.07em; color: var(--g999); font-weight: 600; }
    .facts dd { margin: 0.15em 0 0; }
    .method summary { cursor: pointer; color: var(--g555); font-size: 0.88em; }
    .method p { font-size: 0.88em; color: var(--g555); max-width: 70ch; }
    .link { border: none; background: none; padding: 0; font: inherit; color: var(--blueTwo); cursor: pointer; text-align: left; }
    .link:hover { text-decoration: underline; }
</style>
