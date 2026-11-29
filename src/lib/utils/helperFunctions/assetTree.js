/**
 * Trade trees: follow one team's side forward from an asset (or a trade) and record everything
 * it turned into. A pick carries on as the player drafted with it; a branch ends when the team
 * releases the player, loses him in a move nobody recorded, or still holds him today.
 *
 * Works on the history object from buildAssetHistory, plus optional lineup data from buildRankings
 * ({roster: {pid: [[season, week, pts], ...]}}) to total what each branch produced for the team.
 */

const MAX_NODES = 250;

const sortedEvents = (history, assetKey) =>
    [...(history.assets[assetKey]?.events || [])]
        .map(id => history.events[id])
        .sort((a, b) => a.ts - b.ts || a.id - b.id);

const weekKey = (ev) => (ev ? ev.season * 100 + (ev.week ?? 0) : Infinity);

// lineup points the team got from this player between two events (inclusive weeks)
const lineupBetween = (lineup, team, asset, startEv, endEv) => {
    if(!lineup || asset.kind != 'player') return 0;
    const rows = lineup[team]?.[asset.playerID];
    if(!rows) return 0;
    const lo = startEv ? weekKey(startEv) : 0;
    const hi = endEv ? weekKey(endEv) : Infinity;
    let pts = 0;
    for(const [season, week, p] of rows) {
        const k = season * 100 + week;
        if(k >= lo && k <= hi) pts += p;
    }
    return Math.round(pts * 10) / 10;
};

// the events a team acquired an asset with, oldest first (a pick's creation counts as event null)
export const holdings = (history, assetKey) => {
    const asset = history.assets[assetKey];
    if(!asset) return [];
    const out = [];
    if(asset.kind == 'pick') out.push({team: asset.original, event: null});
    for(const ev of sortedEvents(history, assetKey)) {
        if(ev.to != null && ev.type != 'pick_used') out.push({team: ev.to, event: ev});
    }
    return out;
};

export const buildTree = (history, {asset: assetKey, team, event = null, tx = null}, lineup = null) => {
    let count = 0;
    const seen = new Set();

    const fromHolding = (key, holder, startEv) => {
        const asset = history.assets[key];
        const node = {asset: key, team: holder, start: startEv, lineupPts: 0, outcome: null, children: []};
        if(!asset) { node.outcome = {type: 'unknown'}; return node; }
        const mark = `${key}|${startEv?.id ?? 'origin'}|${holder}`;
        if(seen.has(mark) || ++count > MAX_NODES) { node.outcome = {type: 'truncated'}; return node; }
        seen.add(mark);

        const evs = sortedEvents(history, key);
        const startIdx = startEv ? evs.findIndex(e => e.id == startEv.id) : -1;
        let leave = null;
        for(const ev of evs.slice(startIdx + 1)) {
            if(ev.type == 'pick_used' && ev.roster == holder) { leave = ev; break; }
            if(ev.type == 'pick_used') continue;
            if(ev.from == holder && ev.to != holder) { leave = ev; break; }
            // re-filed onto another team without a recorded "from" (e.g. a roster carryover)
            if(ev.from == null && ev.to != null && ev.to != holder && ev.type != 'waiver' && ev.type != 'free_agent') { leave = ev; break; }
        }
        node.lineupPts = lineupBetween(lineup, holder, asset, startEv, leave);

        if(!leave) {
            node.outcome = asset.kind == 'pick'
                ? {type: asset.usedOn ? 'unknown' : 'unused'}
                : {type: asset.owner == holder ? 'kept' : 'gone'};
            return node;
        }
        if(leave.type == 'pick_used') {
            const draftEv = evs.length && history.assets[leave.linked]
                ? sortedEvents(history, leave.linked).find(e => e.type == 'draft' && e.linked == key)
                : null;
            node.outcome = {type: 'drafted', ev: leave};
            node.children.push(fromHolding(leave.linked, holder, draftEv || null));
            return node;
        }
        if(leave.type == 'trade' && leave.tx && history.transactions[leave.tx]) {
            const t = history.transactions[leave.tx];
            node.outcome = {
                type: 'traded', ev: leave, tx: leave.tx, to: leave.to,
                alsoSent: t.moves.filter(m => m.from == holder && m.asset != key).map(m => m.asset),
                faabSent: t.faab.filter(f => f.from == holder).reduce((a, f) => a + f.amount, 0),
            };
            node.children = received(t, holder);
            return node;
        }
        node.outcome = {type: leave.type == 'drop' ? 'released' : leave.type == 'unrecorded' ? 'moved' : 'other', ev: leave, to: leave.to};
        return node;
    };

    // everything a team received in one trade, each followed forward
    const received = (t, holder) => {
        const kids = [];
        for(const m of t.moves.filter(m => m.to == holder)) {
            const ev = sortedEvents(history, m.asset).find(e => e.tx == t.id && e.to == holder);
            kids.push(fromHolding(m.asset, holder, ev || null));
        }
        const faab = t.faab.filter(f => f.to == holder).reduce((a, f) => a + f.amount, 0);
        if(faab) kids.push({faab, team: holder, children: [], outcome: {type: 'faab'}});
        return kids;
    };

    let root;
    if(tx) {
        const t = history.transactions[tx];
        root = {trade: tx, tradeTs: t.ts, team, outcome: {type: 'tradeRoot'}, sent: t.moves.filter(m => m.from == team).map(m => m.asset),
            faabSent: t.faab.filter(f => f.from == team).reduce((a, f) => a + f.amount, 0), children: received(t, team), lineupPts: 0};
    } else {
        root = fromHolding(assetKey, team, event);
    }

    // scorecard
    const summary = {lineupPts: 0, kept: [], unused: [], released: 0, moved: 0, nodes: 0, truncated: false};
    const walk = (n) => {
        summary.nodes++;
        summary.lineupPts += n.lineupPts || 0;
        if(n.outcome?.type == 'kept') summary.kept.push(n.asset);
        if(n.outcome?.type == 'unused') summary.unused.push(n.asset);
        if(n.outcome?.type == 'released') summary.released++;
        if(n.outcome?.type == 'moved' || n.outcome?.type == 'gone') summary.moved++;
        if(n.outcome?.type == 'truncated') summary.truncated = true;
        n.children.forEach(walk);
    };
    walk(root);
    summary.lineupPts = Math.round(summary.lineupPts * 10) / 10;
    return {root, summary};
};
