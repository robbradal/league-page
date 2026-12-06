<script>
    import { onMount, tick } from 'svelte';
    import { browser } from '$app/environment';
    import TeamName from './TeamName.svelte';
    import TreeNode from './TreeNode.svelte';
    import TradeTreeDiagram from './TradeTreeDiagram.svelte';
    import TeamHistory from './TeamHistory.svelte';
    import LeagueBoard from './LeagueBoard.svelte';
    import { buildTree, buildTradeGraph, buildAcquisitionGraph, acquisitionEvent, holdings } from '../utils/helperFunctions/assetTree.js';

    export let history, players, leagueTeamManagers, initialAsset = null, initialView = 'moves';

    const PAGE_SIZE = 75;

    let view = ['moves', 'rosters', 'picks', 'best', ...(history.teamHistory ? ['teams', 'league'] : [])].includes(initialView) ? initialView : (['teams', 'league'].includes(initialView) ? 'rosters' : 'moves');
    let teamRoster = null;
    const openTeam = (r) => { teamRoster = r; setView('teams'); if(browser) tabsEl?.scrollIntoView({behavior: 'smooth', block: 'start'}); };
    let tabsEl;
    let selected = initialAsset && history.assets[initialAsset] ? initialAsset : null;
    let query = '';
    let seasonFilter = 'all';
    let typeFilter = 'all';
    let teamFilter = 'all';
    let shown = PAGE_SIZE;
    let pickSeason = history.pickSeasons.find(s => s <= history.currentSeason + 1) ?? history.pickSeasons[0];
    let detailEl;
    let showSuggestions = false;

    const typeLabels = {
        trade: 'Trade',
        unrecorded: 'Unrecorded',
        import: 'To Sleeper',
        waiver: 'Waiver',
        free_agent: 'Free Agent',
        drop: 'Drop',
        commissioner: 'Commish',
        draft: 'Draft',
        pick_used: 'Pick Used',
    };
    const typeFilters = [
        ['all', 'All types'],
        ['trade', 'Trades'],
        ['add', 'Waivers & free agents'],
        ['drop', 'Drops'],
        ['draft', 'Draft selections'],
        ['commissioner', 'Commissioner moves'],
        ['import', 'Carried over to Sleeper'],
        ...(history.legacy ? [['hq', 'From the HQ sheet']] : []),
    ];
    const unrecordedNotes = {
        sleeper: 'Sleeper has no transaction record for this trade (it was probably made inside the startup draft room), so the date is approximate.',
        'hq-draft-board': 'The HQ draft board lists this team in the pick’s “via” chain, but the trade ledger has no matching trade, so the date is approximate.',
        'hq-gap': 'The next recorded trade has this team sending it, but no earlier record shows them getting it (often a conditional pick paying out).',
        'hq-roster': 'The HQ sheet last had him somewhere else, so he moved by a waiver claim, free-agent pickup or trade the sheet didn’t record.',
        gap: 'The next recorded move has this team sending it, but no earlier record shows them getting it.',
    };
    // ---------- rankings
    const R = history.rankings;
    const statFirst = R ? Math.min(...R.statSeasons) : null;
    const rookieFirst = R ? Math.min(...[...R.rookieSteals, ...R.rookieBest].map(r => r.season)) : null;
    const pickupFirst = R ? Math.min(...R.pickupSeasons) : null;
    const rankLists = R ? [
        {id: 'steals', label: 'Draft steals', kind: 'value', list: R.rookieSteals,
         blurb: `Rookie picks from ${rookieFirst}–${history.currentSeason - 1} that produced the most beyond what their draft slot usually does.`},
        {id: 'best', label: 'Most valuable picks', kind: 'total', list: R.rookieBest,
         blurb: 'Rookie picks ranked by total points above replacement since they were drafted.'},
        ...(R.startupSteals.length ? [{id: 'startup', label: `${statFirst} startup steals`, kind: 'value', list: R.startupSteals,
         blurb: `The ${statFirst} dynasty startup draft, scored the same way: production per season against what that part of the draft usually returned.`}] : []),
        {id: 'pickups', label: 'Best pickups', kind: 'pickup', list: R.pickups,
         blurb: `Waiver claims and free-agent signings since ${pickupFirst}, ranked by the points they put in that team's starting lineup above a replacement-level starter, from the add until they left the roster.`},
        {id: 'busts', label: 'First-round misses', kind: 'bust', list: R.rookieBusts,
         blurb: `First-round rookie picks from ${rookieFirst}–${history.currentSeason - 2} that fell furthest short of their slot.`},
    ] : [];
    let rankId = 'steals';
    let rankTeam = 'all';
    $: rankList = rankLists.find(l => l.id == rankId);
    $: rankRows = rankList ? rankList.list.filter(r => rankTeam == 'all' || r.roster == rankTeam).slice(0, rankId == 'busts' ? 10 : 25) : [];
    const fmt1 = (x) => (Math.round(x * 10) / 10).toLocaleString(undefined, {minimumFractionDigits: 1, maximumFractionDigits: 1});
    const signed = (x) => (x > 0 ? '+' : '') + fmt1(x);
    const posTag = (key) => playerInfo(history.assets[key]?.playerID)?.pos || '';

    const legacySeasons = history.legacy?.seasons || [];
    const legacyRange = legacySeasons.length ? `${Math.min(...legacySeasons)}–${Math.max(...legacySeasons)}` : '';

    // ---------- naming helpers ----------
    const teamsMap = leagueTeamManagers.teamManagersMap;
    const teamSeason = (season) => {
        if(!season || season > leagueTeamManagers.currentSeason || !teamsMap[season]) return leagueTeamManagers.currentSeason;
        return season;
    };
    const team = (roster, season) => {
        if(roster == null) return null;
        return teamsMap[teamSeason(season)]?.[roster]?.team || teamsMap[leagueTeamManagers.currentSeason]?.[roster]?.team || {name: `Team ${roster}`, avatar: ''};
    };
    const teamName = (roster, season) => team(roster, season)?.name ?? '';
    const currentTeamName = (roster) => teamName(roster, leagueTeamManagers.currentSeason);

    const playerInfo = (id) => players?.[id] || history.playerNames[id] || {fn: '', ln: `Player ${id}`};
    const playerName = (id) => {
        const p = playerInfo(id);
        if(p.pos == 'DEF') return `${p.fn} ${p.ln}`.trim() || `${id} D/ST`;
        return `${p.fn || ''} ${p.ln || ''}`.trim();
    };
    const possessive = (name) => name + (name.endsWith('s') ? '’' : '’s');
    const hideImg = (e) => { e.target.style.display = 'none'; };
    const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');

    const assetLabel = (key) => {
        const a = history.assets[key];
        if(!a) return key;
        if(a.kind == 'player') return playerName(a.playerID);
        if(a.usedOn) return `${a.season} Pick ${a.usedOn.pickLabel}`;
        return `${a.season} ${ordinal(a.round)} Round`;
    };
    const assetSub = (key) => {
        const a = history.assets[key];
        if(!a) return '';
        if(a.kind == 'player') {
            const p = playerInfo(a.playerID);
            return [p.pos, p.t].filter(Boolean).join(' · ');
        }
        return `orig. ${teamName(a.original, a.season)}`;
    };
    const playerImg = (id) => {
        const p = playerInfo(id);
        if(p.pos == 'DEF') return `https://sleepercdn.com/images/team_logos/nfl/${String(id).toLowerCase()}.png`;
        return `https://sleepercdn.com/content/nfl/players/thumb/${id}.jpg`;
    };
    const fmtDate = (ts) => new Date(ts).toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'});

    // ---------- search index ----------
    const searchText = {};
    for(const key in history.assets) {
        const a = history.assets[key];
        if(a.kind == 'player') {
            searchText[key] = playerName(a.playerID).toLowerCase();
        } else {
            const parts = [
                `${a.season}`, `${a.season} round ${a.round}`, `${a.season} ${ordinal(a.round)}`, `round ${a.round}`,
                `${a.season} r${a.round}`, `pick`, teamName(a.original, a.season), currentTeamName(a.original),
            ];
            if(a.usedOn) parts.push(`${a.season} ${a.usedOn.pickLabel}`, playerName(history.assets[a.usedOn.player]?.playerID));
            searchText[key] = parts.join(' | ').toLowerCase();
        }
    }
    const rosterNamesText = {};
    for(const season in teamsMap) {
        for(const roster in teamsMap[season]) {
            rosterNamesText[roster] = ((rosterNamesText[roster] || '') + ' | ' + teamsMap[season][roster].team.name).toLowerCase();
        }
    }

    const matchesQuery = (ev, q) => {
        if(!q) return true;
        if(searchText[ev.asset]?.includes(q)) return true;
        if(ev.from != null && rosterNamesText[ev.from]?.includes(q)) return true;
        if(ev.to != null && rosterNamesText[ev.to]?.includes(q)) return true;
        return false;
    };
    const matchesType = (ev, t) => {
        if(t == 'all') return true;
        if(t == 'trade') return ev.type == 'trade' || ev.type == 'unrecorded';
        if(t == 'add') return ev.type == 'waiver' || ev.type == 'free_agent';
        if(t == 'draft') return ev.type == 'draft';
        if(t == 'hq') return ev.source == 'hq';
        return ev.type == t;
    };

    const allMoves = [...history.events].filter(ev => ev.type != 'pick_used').sort((a, b) => b.ts - a.ts);

    $: q = query.trim().toLowerCase();
    $: filteredMoves = allMoves.filter(ev =>
        (seasonFilter == 'all' || ev.season == seasonFilter) &&
        matchesType(ev, typeFilter) &&
        (teamFilter == 'all' || ev.from == teamFilter || ev.to == teamFilter) &&
        matchesQuery(ev, q)
    );
    $: (q, seasonFilter, typeFilter, teamFilter, shown = PAGE_SIZE);

    // quick asset suggestions while typing
    $: suggestions = q.length < 2 ? [] : Object.keys(searchText)
        .filter(k => searchText[k].includes(q))
        .sort((a, b) => {
            const aa = history.assets[a], bb = history.assets[b];
            // players first, then picks newest first; more history ranks higher
            if(aa.kind != bb.kind) return aa.kind == 'player' ? -1 : 1;
            if(aa.kind == 'pick') return bb.season - aa.season || aa.round - bb.round;
            return bb.events.length - aa.events.length;
        })
        .slice(0, 8);

    // ---------- selection / url ----------
    const syncUrl = () => {
        if(!browser) return;
        const url = new URL(window.location.href);
        url.searchParams.set('view', view);
        if(selected) url.searchParams.set('asset', selected); else url.searchParams.delete('asset');
        try { window.history.replaceState(window.history.state, '', url); } catch(e) { /* sandboxed frames may refuse */ }
    };

    const select = async (key) => {
        if(!history.assets[key]) return;
        showSuggestions = false;
        selected = key;
        syncUrl();
        await tick();
        detailEl?.scrollIntoView({behavior: 'smooth', block: 'start'});
    };
    const clearSelection = () => { selected = null; syncUrl(); };
    const setView = (v) => { view = v; syncUrl(); };

    onMount(() => { if(selected) select(selected); });

    // ---------- detail ----------
    $: selectedAsset = selected ? history.assets[selected] : null;
    $: selectedEvents = selectedAsset ? selectedAsset.events.map(id => history.events[id]) : [];

    // ---------- trade tree ----------
    let detailMode = 'timeline';
    let treeSide = 0;
    let treeTrade = null; // {tx, team} when a tree starts from one side of a trade
    $: (selected, treeSide = 0, treeTrade = null);
    $: assetHoldings = selectedAsset ? holdings(history, selected) : [];
    $: treeHolding = assetHoldings[treeSide] || assetHoldings[0];
    $: tree = detailMode != 'tree' ? null
        : treeTrade ? buildTree(history, {tx: treeTrade.tx, team: treeTrade.team}, history.rankings?.lineup)
        : treeHolding ? buildTree(history, {asset: selected, team: treeHolding.team, event: treeHolding.event}, history.rankings?.lineup)
        : null;
    let treeStyle = 'diagram';
    $: graph = detailMode != 'tree' ? null
        : treeTrade ? buildTradeGraph(history, {tx: treeTrade.tx, team: treeTrade.team}, history.rankings?.lineup)
        : treeHolding ? buildTradeGraph(history, {asset: selected, team: treeHolding.team, event: treeHolding.event}, history.rankings?.lineup)
        : null;
    $: treeSummary = graph?.summary;
    $: treeTeam = treeTrade ? treeTrade.team : treeHolding?.team;

    // "how they got it": trace backwards from a team's holding of the asset
    let treeDir = 'back';
    let backPick = null; // chosen team (roster id); default is the current owner or last holder
    let backDepth = 2;
    $: (selected, backPick = null, backDepth = 2);
    const leavingEvent = (key, team, fromEv) => {
        const evs = [...history.assets[key].events].map(id => history.events[id]).sort((a, b) => a.ts - b.ts || a.id - b.id);
        const i = fromEv ? evs.findIndex(e => e.id == fromEv.id) : -1;
        return evs.slice(i + 1).find(e => (e.from == team && e.to != team) || (e.type == 'pick_used' && e.roster == team)) || null;
    };
    $: backTeams = (() => {
        if(!selectedAsset) return [];
        const latest = new Map();
        for(const h of assetHoldings) latest.set(h.team, h);
        return [...latest.values()].map(h => {
            const leave = leavingEvent(selected, h.team, h.event);
            return {team: h.team, before: leave, current: !leave && (selectedAsset.kind == 'pick' ? !selectedAsset.usedOn && selectedAsset.owner == h.team : selectedAsset.owner == h.team)};
        }).sort((a, b) => (b.current - a.current) || ((b.before?.ts ?? Infinity) - (a.before?.ts ?? Infinity)));
    })();
    $: backTeam = backTeams.find(t => t.team == backPick) || backTeams[0];
    $: backGraph = detailMode == 'tree' && treeDir == 'back' && !treeTrade && backTeam
        ? buildAcquisitionGraph(history, {asset: selected, team: backTeam.team, beforeId: backTeam.before?.id ?? null, maxTrades: backDepth}, history.rankings?.lineup)
        : null;
    const openHowAcquired = (key) => { detailMode = 'tree'; treeDir = 'back'; select(key); };
    $: treeSeason = treeTrade ? history.transactions[treeTrade.tx]?.season : (treeHolding?.event?.season ?? selectedAsset?.season);
    const showTradeTree = (tx, team) => { treeTrade = {tx, team}; treeDir = 'forward'; detailMode = 'tree'; detailEl?.scrollIntoView({behavior: 'smooth', block: 'start'}); };
    const shortDate = (ts) => new Date(ts).toLocaleDateString(undefined, {month: 'short', year: 'numeric'});

    const tradeSides = (txID) => {
        const tx = history.transactions[txID];
        if(!tx) return [];
        return tx.rosters.map(r => ({
            roster: r,
            received: tx.moves.filter(m => m.to == r).map(m => m.asset),
            faab: tx.faab.filter(f => f.to == r).reduce((sum, f) => sum + f.amount, 0),
        }));
    };

    // ---------- pick board ----------
    $: boardPicks = history.rosterIDs.map(r => ({
        roster: r,
        rounds: [...Array(history.rounds).keys()].map(i => history.assets[`pick:${pickSeason}-${i + 1}-${r}`]),
    }));

    const teamsForFilter = history.rosterIDs.map(r => ({roster: r, name: currentTeamName(r)})).sort((a, b) => a.name.localeCompare(b.name));

    // ---------- rosters ----------
    let rosterTeam = teamsForFilter[0]?.roster;
    const POS_ORDER = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF'];
    const howAcquired = (key, team) => {
        const ev = acquisitionEvent(history, key, team);
        const a = history.assets[key];
        if(!ev) return a.kind == 'pick' ? 'Own pick' : 'No record';
        const when = shortDate(ev.ts);
        if(ev.type == 'trade') {
            const t = history.transactions[ev.tx];
            const partners = (t?.rosters || []).filter(r => r != team).map(r => currentTeamName(r)).join(' & ');
            return `Trade with ${partners}, ${when}`;
        }
        if(ev.type == 'draft') return ev.linked ? `Drafted ${ev.season} ${ev.pickLabel}` : `${ev.draftName}, ${ev.pickLabel}`;
        if(ev.type == 'waiver') return `Waivers${ev.bid != null ? ` ($${ev.bid})` : ''}, ${when}`;
        if(ev.type == 'free_agent') return `Free agent, ${when}`;
        if(ev.type == 'import') return 'On the roster at the 2022 move to Sleeper';
        if(ev.type == 'commissioner') return `Commissioner move, ${when}`;
        return `No recorded move, ${when}`;
    };
    $: rosterPlayers = Object.values(history.assets)
        .filter(a => a.kind == 'player' && a.owner == rosterTeam)
        .map(a => ({key: a.key, pos: playerInfo(a.playerID)?.pos || '', name: assetLabel(a.key), how: howAcquired(a.key, rosterTeam)}))
        .sort((x, y) => (POS_ORDER.indexOf(x.pos) + 1 || 99) - (POS_ORDER.indexOf(y.pos) + 1 || 99) || x.name.localeCompare(y.name));
    $: rosterPicks = Object.values(history.assets)
        .filter(a => a.kind == 'pick' && !a.usedOn && a.owner == rosterTeam && a.season >= history.currentSeason)
        .sort((x, y) => x.season - y.season || x.round - y.round)
        .map(a => ({key: a.key, name: `${a.season} ${ordinal(a.round)} Round`, from: a.original == rosterTeam ? 'Own pick' : `From ${currentTeamName(a.original)}`, how: howAcquired(a.key, rosterTeam)}));
</script>

<div class="assetHistory">
    <h1>Asset History</h1>
    <p class="intro">Every trade, waiver claim, free-agent signing, drop and draft selection across {history.seasons.length} seasons, for every player <em>and</em> every draft pick. Click any player or pick to see how it changed hands over time.</p>
    {#if history.legacy}
        <details class="about">
            <summary>Where the {legacyRange} history comes from</summary>
            <p>Sleeper only goes back to July 2022. The {legacyRange} drafts and trades come from the {history.legacy.source}: its draft boards (every pick, who it originally belonged to and who used it) and its trade ledger, matched to today’s teams using the league’s owner history.</p>
            <p>Waiver and free-agent moves from those years were never tracked, so players can turn up on a new team without a recorded move. Each HQ trade keeps the ledger’s original wording so you can check how it was read. Notes in yellow mark anything that was inferred or couldn’t be pinned down.</p>
            {#if history.legacy.skipped?.length}
                <p>Left out:</p>
                <ul>{#each history.legacy.skipped as sk}<li>{sk.reason}</li>{/each}</ul>
            {/if}
        </details>
    {/if}

    <div class="searchBar">
        <input type="search" placeholder="Search a player, pick (e.g. “2027 round 1”) or team…" bind:value={query} on:input={() => showSuggestions = true} on:focus={() => showSuggestions = true} on:keydown={(e) => { if(e.key == 'Escape') showSuggestions = false; if(e.key == 'Enter' && suggestions.length) select(suggestions[0]); }} aria-label="Search players, picks or teams" />
        {#if showSuggestions && suggestions.length}
            <div class="suggestions">
                {#each suggestions as key}
                    <button class="suggestion" on:click={() => { select(key); }}>
                        <span class="sugName">{assetLabel(key)}</span>
                        <span class="sugSub">{assetSub(key)}</span>
                    </button>
                {/each}
            </div>
        {/if}
    </div>

    {#if selectedAsset}
        <section class="detail" bind:this={detailEl}>
            <div class="detailHeader">
                {#if selectedAsset.kind == 'player'}
                    <div class="headshot" style="background-image: url({playerImg(selectedAsset.playerID)}), url(https://sleepercdn.com/images/v2/icons/player_default.webp)"></div>
                {:else}
                    <div class="pickBadge">R{selectedAsset.round}<span>{selectedAsset.season}</span></div>
                {/if}
                <div class="detailTitle">
                    <h2>{assetLabel(selected)}{#if selectedAsset.kind == 'pick' && selectedAsset.usedOn}<span class="roundNote"> ({ordinal(selectedAsset.round)} Round)</span>{/if}</h2>
                    <div class="detailMeta">
                        {#if selectedAsset.kind == 'player'}
                            {assetSub(selected)}
                            {#if selectedAsset.owner != null}
                                · Currently on <strong>{currentTeamName(selectedAsset.owner)}</strong>
                            {:else}
                                · Not currently rostered
                            {/if}
                        {:else}
                            Originally <TeamName roster={selectedAsset.original} season={selectedAsset.season} {leagueTeamManagers} possessive /> pick
                            {#if selectedAsset.usedOn}
                                · Used by <TeamName roster={selectedAsset.usedOn.roster} season={selectedAsset.season} {leagueTeamManagers} /> on
                                <button class="link" on:click={() => select(selectedAsset.usedOn.player)}>{assetLabel(selectedAsset.usedOn.player)}</button>
                            {:else}
                                · Owned by <strong>{currentTeamName(selectedAsset.owner)}</strong>
                            {/if}
                            · {selectedAsset.trades} {selectedAsset.trades == 1 ? 'trade' : 'trades'}
                        {/if}
                    </div>
                </div>
                <button class="close" on:click={clearSelection} aria-label="Close">✕</button>
            </div>

            <div class="modeTabs" role="group" aria-label="Show">
                <button class:active={detailMode == 'timeline'} aria-pressed={detailMode == 'timeline'} on:click={() => detailMode = 'timeline'}>History</button>
                <button class:active={detailMode == 'tree'} aria-pressed={detailMode == 'tree'} on:click={() => detailMode = 'tree'}>Trade tree</button>
            </div>

            {#if detailMode == 'tree'}
                <div class="modeTabs small" role="group" aria-label="Direction">
                    <button class:active={treeDir == 'back' && !treeTrade} aria-pressed={treeDir == 'back' && !treeTrade} on:click={() => { treeDir = 'back'; treeTrade = null; }}>How they got it</button>
                    <button class:active={treeDir == 'forward' || treeTrade} aria-pressed={treeDir == 'forward' || !!treeTrade} on:click={() => treeDir = 'forward'}>What it became</button>
                </div>
                {#if treeDir == 'back' && !treeTrade}
                    {#if backGraph}
                        {#if backTeams.length > 1}
                            <div class="sideChips" role="group" aria-label="Which team">
                                <span class="small">How this team got it:</span>
                                {#each backTeams as t}
                                    <button class:active={backTeam === t} aria-pressed={backTeam === t} on:click={() => backPick = t.team}>
                                        {currentTeamName(t.team)}
                                        <span class="small">{t.current ? 'now' : t.before ? `until ${shortDate(t.before.ts)}` : ''}</span>
                                    </button>
                                {/each}
                            </div>
                        {/if}
                        <div class="treeSummary">
                            {#if backGraph.summary.trades}
                                <strong>{currentTeamName(backTeam.team)}</strong> got {assetLabel(selected)} through {backGraph.summary.trades} {backGraph.summary.trades == 1 ? 'trade' : 'trades'}{backGraph.summary.hidden ? ' shown here' : ''}. Read it top to bottom: what they gave up, each trade, and what came back.
                            {:else}
                                <strong>{currentTeamName(backTeam.team)}</strong> didn't trade for {assetLabel(selected)}; the box below says how they got it.
                            {/if}
                            {#if backGraph.summary.lineupPts}
                                {selectedAsset.kind == 'player' ? 'He has' : 'It has'} put <strong>{backGraph.summary.lineupPts.toLocaleString()}</strong> points in their starting lineup{#if history.rankings}{' '}(counted from {Math.min(...history.rankings.pickupSeasons)}){/if}.
                            {/if}
                        </div>
                        <TradeTreeDiagram graph={backGraph} {history} teamName={(r) => currentTeamName(r)} playerLabel={assetLabel} {select} {fmtDate} />
                        {#if backGraph.summary.hidden}
                            <button class="more" on:click={() => backDepth += 2}>Show earlier trades</button>
                        {:else if backDepth > 2}
                            <button class="more" on:click={() => backDepth = 2}>Show only the last two trades</button>
                        {/if}
                    {:else}
                        <p class="empty">No team has held this yet.</p>
                    {/if}
                {:else if tree}
                {#if treeTrade}
                    <p class="treeIntro">
                        {possessive(teamName(treeTrade.team, treeSeason))} side of the {fmtDate(history.transactions[treeTrade.tx].ts)} trade, followed forward.
                        <button class="link" on:click={() => treeTrade = null}>Show this {selectedAsset.kind == 'pick' ? 'pick' : 'player'}’s tree instead</button>
                    </p>
                {:else}
                    <div class="sideChips" role="group" aria-label="Whose side">
                        <span class="small">Follow forward for:</span>
                        {#each assetHoldings as h, i}
                            <button class:active={treeHolding === h} aria-pressed={treeHolding === h} on:click={() => treeSide = i}>
                                {teamName(h.team, h.event?.season ?? selectedAsset.season)}
                                <span class="small">{h.event ? shortDate(h.event.ts) : 'original owner'}</span>
                            </button>
                        {/each}
                    </div>
                {/if}
                <div class="treeSummary">
                    {#if treeSummary.kept.length}
                        <strong>{teamName(treeTeam, history.currentSeason)}</strong> still has
                        {#each treeSummary.kept as k, i}{i ? ', ' : ' '}<button class="link" on:click={() => select(k)}>{assetLabel(k)}</button>{/each}
                        from this branch.
                    {:else}
                        Nothing from this branch is still with <strong>{teamName(treeTeam, history.currentSeason)}</strong>.
                    {/if}
                    {#if treeSummary.lineupPts}
                        Along the way it put <strong>{treeSummary.lineupPts.toLocaleString()}</strong> points in their starting lineup{#if history.rankings}{' '}(counted from {Math.min(...history.rankings.pickupSeasons)}){/if}.
                    {/if}
                    {#if treeSummary.released}{treeSummary.released} {treeSummary.released == 1 ? 'player was' : 'players were'} released.{/if}
                </div>
                <div class="modeTabs small" role="group" aria-label="Tree style">
                    <button class:active={treeStyle == 'diagram'} aria-pressed={treeStyle == 'diagram'} on:click={() => treeStyle = 'diagram'}>Diagram</button>
                    <button class:active={treeStyle == 'list'} aria-pressed={treeStyle == 'list'} on:click={() => treeStyle = 'list'}>List</button>
                </div>
                {#if treeStyle == 'diagram'}
                    <TradeTreeDiagram {graph} {history} {teamName} playerLabel={assetLabel} {select} {fmtDate} />
                {:else}
                    <div class="treeWrap">
                        <ul class="treeRoot">
                            <TreeNode node={tree.root} label={assetLabel} sub={assetSub} {teamName} {select} {fmtDate} isRoot />
                        </ul>
                    </div>
                {/if}
                {/if}
            {:else}
            <ol class="timeline">
                {#if selectedAsset.kind == 'pick'}
                    <li class="tl created">
                        <div class="tlDot"></div>
                        <div class="tlBody">
                            <div class="tlTitle">Pick created for <TeamName roster={selectedAsset.original} season={selectedAsset.season} {leagueTeamManagers} /></div>
                        </div>
                    </li>
                {/if}
                {#each selectedEvents as ev (ev.id)}
                    <li class="tl {ev.type}">
                        <div class="tlDot"></div>
                        <div class="tlBody">
                            <div class="tlDate">{fmtDate(ev.ts)} · {ev.season} season</div>
                            <div class="tlTitle">
                                {#if ev.type == 'draft'}
                                    Drafted by <TeamName roster={ev.to} season={ev.season} {leagueTeamManagers} /> at {ev.pickLabel} in the {ev.draftName}
                                    {#if ev.linked}
                                        using <button class="link" on:click={() => select(ev.linked)}>{possessive(teamName(history.assets[ev.linked].original, ev.season))} {ordinal(history.assets[ev.linked].round)}-round pick</button>
                                    {/if}
                                    {#if ev.approxDate}<div class="note">Draft date approximate; the HQ sheet doesn’t record it.</div>{/if}
                                {:else if ev.type == 'import'}
                                    Carried over to Sleeper on <TeamName roster={ev.to} season={ev.season} {leagueTeamManagers} /> when the league moved there
                                {:else if ev.type == 'pick_used'}
                                    <TeamName roster={ev.roster} season={ev.season} {leagueTeamManagers} /> used it at {ev.pickLabel} to select
                                    <button class="link" on:click={() => select(ev.linked)}>{assetLabel(ev.linked)}</button>
                                    {#if ev.approxDate}<div class="note">Draft date approximate; the HQ sheet doesn’t record it.</div>{/if}
                                {:else if ev.type == 'trade'}
                                    Traded from <TeamName roster={ev.from} season={ev.season} {leagueTeamManagers} /> to <TeamName roster={ev.to} season={ev.season} {leagueTeamManagers} />
                                {:else if ev.type == 'unrecorded'}
                                    {#if ev.from != null}
                                        Moved from <TeamName roster={ev.from} season={ev.season} {leagueTeamManagers} /> to <TeamName roster={ev.to} season={ev.season} {leagueTeamManagers} />
                                    {:else}
                                        Joined <TeamName roster={ev.to} season={ev.season} {leagueTeamManagers} />
                                    {/if}
                                    <div class="note">{unrecordedNotes[ev.basis || 'sleeper']}</div>
                                {:else if ev.type == 'waiver'}
                                    Claimed off waivers by <TeamName roster={ev.to} season={ev.season} {leagueTeamManagers} />{#if ev.bid != null} for <span class="faab">${ev.bid} FAAB</span>{/if}
                                {:else if ev.type == 'free_agent'}
                                    Signed as a free agent by <TeamName roster={ev.to} season={ev.season} {leagueTeamManagers} />
                                {:else if ev.type == 'drop'}
                                    Released by <TeamName roster={ev.from} season={ev.season} {leagueTeamManagers} />
                                {:else if ev.type == 'commissioner'}
                                    Commissioner move:
                                    {#if ev.from != null && ev.to != null}
                                        <TeamName roster={ev.from} season={ev.season} {leagueTeamManagers} /> → <TeamName roster={ev.to} season={ev.season} {leagueTeamManagers} />
                                    {:else if ev.to != null}
                                        added to <TeamName roster={ev.to} season={ev.season} {leagueTeamManagers} />
                                    {:else}
                                        removed from <TeamName roster={ev.from} season={ev.season} {leagueTeamManagers} />
                                    {/if}
                                {/if}
                            </div>
                            {#if ev.type == 'trade' && ev.tx && history.transactions[ev.tx]?.source == 'hq'}
                                <div class="hqMeta">
                                    <span class="hqBadge">HQ sheet</span>
                                    {#if history.transactions[ev.tx].note}<span class="small">{history.transactions[ev.tx].note}</span>{/if}
                                </div>
                                {#if history.transactions[ev.tx].conditions}<div class="cond"><strong>Conditions:</strong> {history.transactions[ev.tx].conditions}</div>{/if}
                                {#each [history.transactions[ev.tx].dateNote, ...(history.transactions[ev.tx].flags || [])].filter(Boolean) as flag}<div class="flag">{flag}</div>{/each}
                            {/if}
                            {#if ev.type == 'trade' && ev.tx}
                                <div class="tradeBox">
                                    {#each tradeSides(ev.tx) as side}
                                        <div class="tradeSide">
                                            <div class="tradeTeam">
                                                {#if team(side.roster, ev.season).avatar}<img src={team(side.roster, ev.season).avatar} alt="" class="avatar" on:error={hideImg} />{/if}
                                                <span>{teamName(side.roster, ev.season)} received</span>
                                                <button class="treeBtn" on:click={() => showTradeTree(ev.tx, side.roster)} aria-label="Trade tree for {teamName(side.roster, ev.season)}">Tree</button>
                                            </div>
                                            <ul>
                                                {#each side.received as key}
                                                    <li>
                                                        {#if key == selected}
                                                            <strong>{assetLabel(key)}</strong>
                                                        {:else}
                                                            <button class="link" on:click={() => select(key)}>{assetLabel(key)}</button>
                                                        {/if}
                                                        <span class="small">{assetSub(key)}</span>
                                                    </li>
                                                {/each}
                                                {#if side.faab}<li><span class="faab">${side.faab} FAAB</span></li>{/if}
                                                {#if !side.received.length && !side.faab}<li class="small">nothing</li>{/if}
                                            </ul>
                                        </div>
                                    {/each}
                                </div>
                                {#if history.transactions[ev.tx]?.text}
                                    <details class="raw">
                                        <summary>Original ledger text</summary>
                                        <pre>{history.transactions[ev.tx].text}</pre>
                                    </details>
                                {/if}
                            {/if}
                        </div>
                    </li>
                {/each}
                {#if selectedAsset.kind == 'player' && !selectedEvents.length}
                    <li class="tl"><div class="tlDot"></div><div class="tlBody"><div class="tlTitle">No moves recorded.</div></div></li>
                {/if}
            </ol>
            {/if}
        </section>
    {/if}

    <div class="viewTabs" role="tablist" bind:this={tabsEl}>
        {#if history.teamHistory}<button role="tab" class:active={view == 'league'} aria-selected={view == 'league'} on:click={() => setView('league')}>League</button>{/if}
        {#if history.teamHistory}<button role="tab" class:active={view == 'teams'} aria-selected={view == 'teams'} on:click={() => setView('teams')}>Teams</button>{/if}
        <button role="tab" class:active={view == 'rosters'} aria-selected={view == 'rosters'} on:click={() => setView('rosters')}>Rosters</button>
        <button role="tab" class:active={view == 'moves'} aria-selected={view == 'moves'} on:click={() => setView('moves')}>All moves</button>
        <button role="tab" class:active={view == 'picks'} aria-selected={view == 'picks'} on:click={() => setView('picks')}>Draft pick board</button>
        {#if R}<button role="tab" class:active={view == 'best'} aria-selected={view == 'best'} on:click={() => setView('best')}>Best picks</button>{/if}
    </div>

    {#if view == 'league' && history.teamHistory}
        <LeagueBoard data={history.teamHistory} rosterIDs={history.rosterIDs} {teamName} {currentTeamName}
            avatarOf={(r) => team(r, leagueTeamManagers.currentSeason)?.avatar} {assetLabel} {posTag} {select} {openTeam} />
    {:else if view == 'teams' && history.teamHistory}
        <TeamHistory bind:roster={teamRoster} data={history.teamHistory} rosterIDs={history.rosterIDs} {teamsMap}
            {teamName} {currentTeamName} avatarOf={(r) => team(r, leagueTeamManagers.currentSeason)?.avatar} {assetLabel} {posTag} {select} />
    {:else if view == 'moves'}
        <div class="filters">
            <select bind:value={seasonFilter} aria-label="Season">
                <option value="all">All seasons</option>
                {#each history.seasons as s}<option value={s}>{s}</option>{/each}
            </select>
            <select bind:value={typeFilter} aria-label="Move type">
                {#each typeFilters as [v, l]}<option value={v}>{l}</option>{/each}
            </select>
            <select bind:value={teamFilter} aria-label="Team">
                <option value="all">All teams</option>
                {#each teamsForFilter as t}<option value={t.roster}>{t.name}</option>{/each}
            </select>
            <span class="count">{filteredMoves.length.toLocaleString()} moves</span>
        </div>

        <div class="tableWrap">
            <table class="moves">
                <thead>
                    <tr><th>Date</th><th>Type</th><th>Asset</th><th>From</th><th>To</th><th>Details</th></tr>
                </thead>
                <tbody>
                    {#each filteredMoves.slice(0, shown) as ev (ev.id)}
                        <tr>
                            <td class="date">{fmtDate(ev.ts)}</td>
                            <td><span class="badge {ev.type}">{typeLabels[ev.type]}</span></td>
                            <td class="asset">
                                <button class="link" on:click={() => select(ev.asset)}>{assetLabel(ev.asset)}</button>
                                <span class="small">{assetSub(ev.asset)}</span>
                            </td>
                            <td>{ev.from != null ? teamName(ev.from, ev.season) : '—'}</td>
                            <td>{ev.to != null ? teamName(ev.to, ev.season) : '—'}</td>
                            <td class="small">
                                {#if ev.type == 'waiver' && ev.bid != null}${ev.bid} FAAB{/if}
                                {#if ev.type == 'draft'}{ev.draftName} · {ev.pickLabel}{/if}
                                {#if ev.type == 'trade' && ev.tx}{history.transactions[ev.tx]?.moves.length} assets moved{/if}
                                {#if ev.type == 'unrecorded'}{ev.basis?.startsWith('hq') ? 'not in HQ ledger' : 'not in Sleeper log'}{/if}
                                {#if ev.type == 'import'}2022 roster carryover{/if}
                                {#if ev.source == 'hq'}<span class="hqBadge">HQ sheet</span>{/if}
                            </td>
                        </tr>
                    {/each}
                </tbody>
            </table>
        </div>
        {#if filteredMoves.length > shown}
            <button class="more" on:click={() => shown += PAGE_SIZE}>Show more ({(filteredMoves.length - shown).toLocaleString()} remaining)</button>
        {/if}
        {#if !filteredMoves.length}
            <p class="empty">No moves match those filters.</p>
        {/if}
    {:else if view == 'rosters'}
        <div class="filters">
            <select bind:value={rosterTeam} aria-label="Team">
                {#each teamsForFilter as t}<option value={t.roster}>{t.name}</option>{/each}
            </select>
            <span class="count">Tap a player or pick to see the trades that brought it here.</span>
        </div>
        <div class="tableWrap">
            <table class="rosterTable">
                <thead><tr><th>Player</th><th>Pos</th><th>How they got him</th></tr></thead>
                <tbody>
                    {#each rosterPlayers as r (r.key)}
                        <tr>
                            <td class="asset"><button class="link" on:click={() => openHowAcquired(r.key)}>{r.name}</button></td>
                            <td><span class="small">{r.pos}</span></td>
                            <td class="how">{r.how}</td>
                        </tr>
                    {/each}
                </tbody>
            </table>
        </div>
        {#if rosterPicks.length}
            <h3 class="subhead">Draft picks owned</h3>
            <div class="tableWrap">
                <table class="rosterTable">
                    <thead><tr><th>Pick</th><th>Originally</th><th>How they got it</th></tr></thead>
                    <tbody>
                        {#each rosterPicks as r (r.key)}
                            <tr>
                                <td class="asset"><button class="link" on:click={() => openHowAcquired(r.key)}>{r.name}</button></td>
                                <td><span class="small">{r.from}</span></td>
                                <td class="how">{r.how}</td>
                            </tr>
                        {/each}
                    </tbody>
                </table>
            </div>
        {/if}
    {:else if view == 'picks'}
        <div class="filters">
            <select bind:value={pickSeason} aria-label="Draft season">
                {#each history.pickSeasons as s}<option value={s}>{s} draft{s > history.currentSeason || !history.assets[`pick:${s}-1-${history.rosterIDs[0]}`]?.usedOn ? ' (future)' : ''}</option>{/each}
            </select>
            <span class="count">Rows are each pick's original owner. Cells show who owns (or used) it.</span>
        </div>
        <div class="tableWrap">
            <table class="board">
                <thead>
                    <tr>
                        <th>Original owner</th>
                        {#each [...Array(history.rounds).keys()] as i}<th>Round {i + 1}</th>{/each}
                    </tr>
                </thead>
                <tbody>
                    {#each boardPicks as row}
                        <tr>
                            <th class="rowTeam">{teamName(row.roster, pickSeason)}</th>
                            {#each row.rounds as pick}
                                <td>
                                    {#if pick}
                                        <button class="cell" class:moved={(pick.usedOn ? pick.usedOn.roster : pick.owner) != pick.original} on:click={() => select(pick.key)}>
                                            {#if pick.usedOn}
                                                <span class="cellMain">{pick.usedOn.pickLabel} · {assetLabel(pick.usedOn.player)}</span>
                                                <span class="cellSub">by {teamName(pick.usedOn.roster, pick.season)}</span>
                                            {:else}
                                                <span class="cellMain">{currentTeamName(pick.owner)}</span>
                                                <span class="cellSub">{pick.owner == pick.original ? 'still with original owner' : 'current owner'}</span>
                                            {/if}
                                            {#if pick.trades}<span class="trades">{pick.trades}× traded</span>{/if}
                                        </button>
                                    {/if}
                                </td>
                            {/each}
                        </tr>
                    {/each}
                </tbody>
            </table>
        </div>
    {:else if rankList}
        <div class="rankChips" role="group" aria-label="Ranking">
            {#each rankLists as l}
                <button class:active={rankId == l.id} aria-pressed={rankId == l.id} on:click={() => rankId = l.id}>{l.label}</button>
            {/each}
        </div>
        <div class="filters">
            <select bind:value={rankTeam} aria-label="Team">
                <option value="all">All teams</option>
                {#each teamsForFilter as t}<option value={t.roster}>{t.name}</option>{/each}
            </select>
            <span class="count">{rankList.blurb}</span>
        </div>
        <div class="tableWrap">
            <table class="ranks">
                <thead>
                    <tr>
                        <th class="num">#</th>
                        <th>Player</th>
                        {#if rankList.kind == 'pickup'}
                            <th class="num">Lineup pts above repl.</th><th>Added</th>{#if rankTeam == 'all'}<th>Team</th>{/if}<th class="num">Lineup pts</th><th class="num">Starts</th><th>Stayed through</th>
                        {:else if rankList.kind == 'total'}
                            <th class="num">Pts above repl. (total)</th><th>Pick</th>{#if rankTeam == 'all'}<th>Drafted by</th>{/if}<th class="num">PPG</th><th class="num">Games</th>
                        {:else}
                            <th class="num">{rankList.kind == 'bust' ? 'Short by' : 'Steal'}</th><th>Pick</th>{#if rankTeam == 'all'}<th>Drafted by</th>{/if}<th class="num">Pts above repl. per season</th><th class="num">Slot usually gives</th>
                        {/if}
                    </tr>
                </thead>
                <tbody>
                    {#each rankRows as r (r.player + r.season + (r.week ?? r.pickLabel))}
                        <tr>
                            <td class="num rankNo">{rankList.list.indexOf(r) + 1}</td>
                            <td class="asset">
                                <button class="link" on:click={() => select(r.player)}>{assetLabel(r.player)}</button>
                                <span class="small">{posTag(r.player)}</span>
                            </td>
                            {#if rankList.kind == 'pickup'}
                                <td class="num strong">{signed(r.lineupPar)}</td>
                                <td class="date">{r.season} wk {r.week}{#if r.bid != null}<span class="small">${r.bid}</span>{/if}</td>
                                {#if rankTeam == 'all'}<td class="teamCell">{teamName(r.roster, r.season)}</td>{/if}
                                <td class="num">{fmt1(r.lineupPts)}</td>
                                <td class="num">{r.started}</td>
                                <td class="date">{r.stillThere ? 'still rostered' : `${r.through.season} wk ${r.through.week}`}</td>
                            {:else if rankList.kind == 'total'}
                                <td class="num strong">{Math.round(r.par).toLocaleString()}</td>
                                <td class="date">{r.season} {r.pickLabel}</td>
                                {#if rankTeam == 'all'}<td class="teamCell">{teamName(r.roster, r.season)}</td>{/if}
                                <td class="num">{fmt1(r.ppg)}</td>
                                <td class="num">{r.gp}</td>
                            {:else}
                                <td class="num strong" class:neg={rankList.kind == 'bust'}>{rankList.kind == 'bust' ? fmt1(-r.steal) : signed(r.steal)}</td>
                                <td class="date">{r.season} {r.pickLabel}</td>
                                {#if rankTeam == 'all'}<td class="teamCell">{teamName(r.roster, r.season)}</td>{/if}
                                <td class="num">{fmt1(r.parPerSeason)}</td>
                                <td class="num">{fmt1(r.expected)}</td>
                            {/if}
                        </tr>
                    {/each}
                </tbody>
            </table>
        </div>
        {#if !rankRows.length}<p class="empty">No players from this team on this list.</p>{/if}
        <details class="about method">
            <summary>How these are scored</summary>
            <p><strong>Points above replacement</strong> is what a player scored beyond a replacement-level starter at his position, using this league's scoring. Replacement is the player ranked {R.replacementRank.QB}th at QB, {R.replacementRank.RB}th at RB, {R.replacementRank.WR}th at WR and {R.replacementRank.TE}th at TE each season, roughly the last starter in a 12-team superflex league. A season below replacement counts as zero.</p>
            <p><strong>Draft picks</strong> are judged on points above replacement per season since the pick (this season counts as {R.completedWeeks} of 17 weeks), against the average for picks within three slots, smoothed so earlier slots never expect less than later ones. Season stats come from Sleeper back to {statFirst}; {legacyRange ? `Seasons ${legacyRange} are scored with the league's ${pickupFirst} Sleeper settings, because the earlier platform's settings aren't recorded.` : ''} {history.currentSeason} rookies are left out until they've played a full season.</p>
            <p><strong>Pickups</strong> count only weeks the player was in that team's starting lineup, from the week he was added until he left the roster, including later seasons. Waiver and free-agent moves are only recorded from {pickupFirst}.</p>
        </details>
    {/if}
</div>

<style>
    .assetHistory {
        color: var(--g111, inherit);
    }
    h1 {
        text-align: center;
        margin: 0.2em 0;
    }
    .about {
        max-width: 640px;
        margin: -0.6em auto 1.2em;
        font-size: 0.9em;
        line-height: 1.45;
        color: var(--g555, #555);
    }
    .about summary { cursor: pointer; text-align: center; color: var(--blueTwo); }
    .about ul { margin: 0; }
    .hqMeta { display: flex; gap: 0.5em; align-items: center; margin-top: 0.35em; }
    .hqBadge {
        display: inline-block;
        font-size: 0.7em;
        padding: 0.05em 0.5em;
        border-radius: 8px;
        border: 1px solid var(--aaa);
        color: var(--g555, #555);
        white-space: nowrap;
    }
    .cond { font-size: 0.85em; margin-top: 0.35em; line-height: 1.4; }
    .flag {
        font-size: 0.82em;
        margin-top: 0.35em;
        padding: 0.3em 0.55em;
        border-left: 3px solid var(--flag-edge, #d4a017);
        background: var(--flag-bg, #fff8e1);
        line-height: 1.4;
    }
    .raw { margin-top: 0.45em; font-size: 0.82em; }
    .raw summary { cursor: pointer; color: var(--g999, #999); }
    .raw pre {
        white-space: pre-wrap;
        font-family: inherit;
        background: var(--eee);
        border-radius: 6px;
        padding: 0.5em 0.7em;
        margin: 0.3em 0 0;
    }
    .intro {
        text-align: center;
        color: var(--g555, #555);
        max-width: 640px;
        margin: 0 auto 1.2em;
        line-height: 1.4;
    }
    .searchBar {
        position: relative;
        max-width: 640px;
        margin: 0 auto 1.2em;
    }
    input[type=search] {
        width: 100%;
        box-sizing: border-box;
        font-size: 1em;
        padding: 0.7em 1em;
        border: 2px solid var(--blueOne);
        border-radius: 8px;
        background: var(--fff);
        color: inherit;
    }
    .suggestions {
        position: absolute;
        z-index: 5;
        left: 0;
        right: 0;
        top: 100%;
        background: var(--fff);
        border: 1px solid var(--ddd);
        border-radius: 0 0 8px 8px;
        box-shadow: 0 6px 16px rgba(0,0,0,0.15);
        overflow: hidden;
    }
    .suggestion {
        display: flex;
        width: 100%;
        justify-content: space-between;
        gap: 1em;
        padding: 0.55em 1em;
        border: none;
        border-bottom: 1px solid var(--eee);
        background: none;
        color: inherit;
        font: inherit;
        text-align: left;
        cursor: pointer;
    }
    .suggestion:hover, .suggestion:focus {
        background: var(--headerPrimary);
    }
    .sugSub, .small {
        color: var(--g999, #999);
        font-size: 0.8em;
    }
    .small { margin-left: 0.3em; }

    /* detail */
    .detail {
        background: var(--fff);
        border: 1px solid var(--ddd);
        border-top: 4px solid var(--blueOne);
        border-radius: 8px;
        padding: 1em 1.2em;
        margin-bottom: 1.5em;
        scroll-margin-top: 80px;
    }
    .detailHeader {
        display: flex;
        align-items: center;
        gap: 1em;
    }
    .headshot {
        width: 64px;
        height: 64px;
        flex-shrink: 0;
        border-radius: 50%;
        background-size: cover;
        background-position: center;
        background-color: var(--eee);
        border: 2px solid var(--aaa);
    }
    .pickBadge {
        width: 64px;
        height: 64px;
        flex-shrink: 0;
        border-radius: 50%;
        background: var(--PICKSfade, #73b647);
        color: #fff;
        font-weight: bold;
        font-size: 1.3em;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        line-height: 1;
    }
    .pickBadge span {
        font-size: 0.55em;
        font-weight: normal;
        margin-top: 2px;
    }
    .detailTitle {
        flex-grow: 1;
        min-width: 0;
    }
    .detailTitle h2 {
        margin: 0 0 0.2em;
        font-size: 1.4em;
    }
    .roundNote {
        font-size: 0.65em;
        color: var(--g999, #999);
        font-weight: normal;
    }
    .detailMeta {
        font-size: 0.9em;
        line-height: 1.5;
    }
    .modeTabs, .sideChips {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.4em;
        margin-top: 0.9em;
    }
    .modeTabs button, .sideChips button {
        font: inherit;
        font-size: 0.86em;
        padding: 0.3em 0.8em;
        border-radius: 999px;
        border: 1px solid var(--ddd);
        background: var(--fff);
        color: inherit;
        cursor: pointer;
    }
    .modeTabs button.active, .sideChips button.active {
        border-color: var(--blueOne);
        background: var(--headerPrimary);
        font-weight: 600;
    }
    .sideChips .small { margin-left: 0.35em; font-weight: normal; }
    .treeIntro { font-size: 0.9em; margin: 0.9em 0 0; }
    .treeSummary {
        margin-top: 0.8em;
        padding: 0.6em 0.8em;
        background: var(--transactHeader);
        border: 1px solid var(--ddd);
        border-radius: 8px;
        font-size: 0.9em;
        line-height: 1.5;
    }
    .treeWrap { overflow-x: auto; margin-top: 0.8em; padding-bottom: 0.4em; }
    .treeRoot { padding: 0; margin: 0; }
    .treeBtn {
        margin-left: auto;
        font: inherit;
        font-size: 0.75em;
        font-weight: normal;
        padding: 0.1em 0.6em;
        border-radius: 999px;
        border: 1px solid var(--blueTwo);
        background: none;
        color: var(--blueTwo);
        cursor: pointer;
    }
    .close {
        align-self: flex-start;
        border: none;
        background: none;
        color: inherit;
        font-size: 1.2em;
        cursor: pointer;
        padding: 0.2em 0.4em;
    }

    .timeline {
        list-style: none;
        padding: 0;
        margin: 1.2em 0 0;
    }
    .tl {
        position: relative;
        display: flex;
        gap: 0.9em;
        padding-bottom: 1.1em;
    }
    .tl:not(:last-child)::before {
        content: '';
        position: absolute;
        left: 6px;
        top: 16px;
        bottom: 0;
        width: 2px;
        background: var(--ddd);
    }
    .tlDot {
        width: 14px;
        height: 14px;
        border-radius: 50%;
        flex-shrink: 0;
        margin-top: 3px;
        background: var(--aaa);
    }
    .tl.trade .tlDot, .tl.unrecorded .tlDot { background: var(--blueTwo); }
    .tl.waiver .tlDot, .tl.free_agent .tlDot { background: #2e9e5b; }
    .tl.drop .tlDot { background: #d64545; }
    .tl.draft .tlDot, .tl.pick_used .tlDot, .tl.created .tlDot { background: var(--PICKSfade, #73b647); }
    .tl.commissioner .tlDot { background: #b07b00; }
    .tl.import .tlDot { background: var(--blueOne); }
    .tlBody {
        flex-grow: 1;
        min-width: 0;
    }
    .tlDate {
        font-size: 0.75em;
        color: var(--g999, #999);
    }
    .tlTitle {
        line-height: 1.4;
    }
    .note {
        font-size: 0.8em;
        color: var(--g999, #999);
        font-style: italic;
    }
    .tradeBox {
        display: flex;
        flex-wrap: wrap;
        gap: 0.6em;
        margin-top: 0.5em;
    }
    .tradeSide {
        flex: 1 1 200px;
        background: var(--transactHeader);
        border: 1px solid var(--ddd);
        border-radius: 6px;
        padding: 0.5em 0.7em;
        font-size: 0.9em;
    }
    .tradeTeam {
        font-weight: bold;
        display: flex;
        align-items: center;
        gap: 0.4em;
        margin-bottom: 0.3em;
    }
    .avatar {
        width: 22px;
        height: 22px;
        border-radius: 50%;
    }
    .tradeSide ul {
        margin: 0;
        padding-left: 1.2em;
    }
    .faab {
        color: var(--Budget, #7947d4);
        font-weight: bold;
    }

    .link {
        border: none;
        background: none;
        padding: 0;
        font: inherit;
        color: var(--blueTwo);
        cursor: pointer;
        text-align: left;
    }
    .link:hover { text-decoration: underline; }

    /* tabs + filters */
    .viewTabs {
        display: flex;
        gap: 0.5em;
        overflow-x: auto;
        border-bottom: 2px solid var(--blueOne);
        margin-bottom: 0.8em;
    }
    .viewTabs button {
        white-space: nowrap;
        border: none;
        background: none;
        color: inherit;
        font: inherit;
        padding: 0.6em 1em;
        cursor: pointer;
        border-radius: 6px 6px 0 0;
    }
    .viewTabs button.active {
        background: var(--blueOne);
        color: #fff;
    }
    .filters {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.5em;
        margin-bottom: 0.8em;
    }
    .filters select {
        font: inherit;
        padding: 0.4em 0.5em;
        border: 1px solid var(--ddd);
        border-radius: 6px;
        background: var(--fff);
        color: inherit;
    }
    .count {
        font-size: 0.85em;
        color: var(--g999, #999);
    }

    .tableWrap {
        overflow-x: auto;
        background: var(--fff);
        border: 1px solid var(--ddd);
        border-radius: 8px;
    }
    table {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.9em;
    }
    th, td {
        padding: 0.5em 0.6em;
        text-align: left;
        border-bottom: 1px solid var(--eee);
        vertical-align: top;
    }
    thead th {
        background: var(--headerPrimary);
        white-space: nowrap;
    }
    .date { white-space: nowrap; }
    .asset { min-width: 150px; }
    .badge {
        display: inline-block;
        font-size: 0.75em;
        padding: 0.15em 0.5em;
        border-radius: 10px;
        white-space: nowrap;
        background: var(--eee);
        color: #333;
    }
    .badge.trade, .badge.unrecorded { background: #d6ebff; color: #00316b; }
    .badge.waiver, .badge.free_agent { background: var(--waiverAdd, #e9fff1); color: #1d6b3d; }
    .badge.drop { background: var(--waiverDrop, #ffe9e9); color: #9a2323; }
    .badge.draft { background: #e7f4dc; color: #3f6b1f; }
    .badge.commissioner { background: #fff1cc; color: #7a5600; }
    .more {
        display: block;
        margin: 1em auto;
        font: inherit;
        padding: 0.5em 1.2em;
        border: 1px solid var(--blueOne);
        border-radius: 6px;
        background: var(--fff);
        color: inherit;
        cursor: pointer;
    }
    .empty {
        text-align: center;
        color: var(--g999, #999);
    }

    .rankChips {
        display: flex;
        flex-wrap: wrap;
        gap: 0.4em;
        margin-bottom: 0.7em;
    }
    .rankChips button {
        font: inherit;
        font-size: 0.88em;
        padding: 0.35em 0.8em;
        border-radius: 999px;
        border: 1px solid var(--ddd);
        background: var(--fff);
        color: inherit;
        cursor: pointer;
    }
    .rankChips button.active {
        border-color: var(--blueOne);
        background: var(--headerPrimary);
        font-weight: 600;
    }
    .rosterTable .how { color: var(--g555, #555); font-size: 0.9em; }
    .subhead { font-size: 1em; margin: 1.2em 0 0.5em; }
    .ranks .num { text-align: right; white-space: nowrap; }
    .ranks .strong { font-weight: 700; }
    .ranks .neg { color: var(--badge-drop-fg, #9a2323); }
    .ranks .rankNo { color: var(--g999, #999); }
    .ranks .teamCell { white-space: nowrap; }
    .ranks .asset { min-width: 130px; }
    .method { margin-top: 1.2em; }
    .board td {
        padding: 0.3em;
        min-width: 140px;
    }
    .rowTeam {
        white-space: nowrap;
        font-weight: bold;
        vertical-align: middle;
    }
    .cell {
        width: 100%;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 2px;
        text-align: left;
        border: 1px solid var(--ddd);
        border-radius: 6px;
        background: var(--fff);
        color: inherit;
        font: inherit;
        padding: 0.4em 0.5em;
        cursor: pointer;
    }
    .cell:hover { border-color: var(--blueTwo); }
    .cell.moved {
        background: var(--draftSwapped);
        border-left: 4px solid var(--blueTwo);
    }
    .cellMain { font-weight: bold; }
    .cellSub { font-size: 0.78em; color: var(--g999, #999); }
    .trades {
        font-size: 0.72em;
        background: #d6ebff;
        color: #00316b;
        border-radius: 8px;
        padding: 0 0.45em;
    }

    @media (max-width: 600px) {
        .detail { padding: 0.8em; }
        .detailHeader { flex-wrap: wrap; align-items: flex-start; }
        .detailTitle { flex-basis: 100%; order: 3; }
        .headshot, .pickBadge { width: 48px; height: 48px; }
        .detailTitle h2 { font-size: 1.15em; }
        table { font-size: 0.8em; }
    }
</style>
