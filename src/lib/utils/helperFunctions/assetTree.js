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

/**
 * Trade-tree graph in the style of a dynasty "trade tree" chart: asset boxes and trade boxes,
 * where several assets can flow into one trade (branches merge) and assets the team already had
 * join a trade as "added" inputs. Follows one team's side forward in time.
 *
 * start: {asset, team, event} or {tx, team}. Returns {nodes, edges, summary}.
 * Node kinds: 'asset' (role: start | added | mid | kept | lost), 'trade', 'faab'.
 */
export const buildTradeGraph = (history, start, lineup = null) => {
    const team = start.team;
    const nodes = new Map();
    const edges = [];
    const queue = [];
    let truncated = false;

    const addEdge = (from, to) => { if(!edges.some(e => e.from == from && e.to == to)) edges.push({from, to}); };

    const tradeNode = (txID) => {
        const id = 'tx:' + txID;
        if(nodes.has(id)) return id;
        const t = history.transactions[txID];
        nodes.set(id, {
            id, kind: 'trade', tx: txID, ts: t.ts, season: t.season,
            partners: t.rosters.filter(r => r != team),
            faabSent: t.faab.filter(f => f.from == team).reduce((a, f) => a + f.amount, 0),
        });
        // what came back starts new branches
        for(const m of t.moves.filter(m => m.to == team)) {
            const ev = sortedEvents(history, m.asset).find(e => e.tx == txID && e.to == team);
            const child = assetNode(m.asset, ev || null, 'mid');
            addEdge(id, child);
        }
        const faab = t.faab.filter(f => f.to == team).reduce((a, f) => a + f.amount, 0);
        if(faab) { const fid = id + ':faab'; nodes.set(fid, {id: fid, kind: 'faab', amount: faab, role: 'kept'}); addEdge(id, fid); }
        return id;
    };

    const assetNode = (key, startEv, role) => {
        const id = `a:${key}:${startEv?.id ?? 'origin'}`;
        if(nodes.has(id)) return id;
        if(nodes.size > MAX_NODES) { truncated = true; }
        const node = {id, kind: 'asset', asset: key, start: startEv, role, lineupPts: 0, outcome: {type: 'unknown'}};
        nodes.set(id, node);
        if(!truncated) queue.push(node);
        else node.outcome = {type: 'truncated'};
        return id;
    };

    const expand = (node) => {
        const asset = history.assets[node.asset];
        if(!asset) return;
        const evs = sortedEvents(history, node.asset);
        const startIdx = node.start ? evs.findIndex(e => e.id == node.start.id) : -1;
        let leave = null;
        for(const ev of evs.slice(startIdx + 1)) {
            if(ev.type == 'pick_used' && ev.roster == team) { leave = ev; break; }
            if(ev.type == 'pick_used') continue;
            if(ev.from == team && ev.to != team) { leave = ev; break; }
            if(ev.from == null && ev.to != null && ev.to != team && ev.type != 'waiver' && ev.type != 'free_agent') { leave = ev; break; }
        }
        node.lineupPts = lineupBetween(lineup, team, asset, node.start, leave);
        if(!leave) {
            const kept = asset.kind == 'pick' ? !asset.usedOn : asset.owner == team;
            node.outcome = {type: kept ? (asset.kind == 'pick' ? 'unused' : 'kept') : 'gone'};
            if(node.role == 'mid') node.role = kept ? 'kept' : 'lost';
            return;
        }
        if(leave.type == 'pick_used') {
            node.outcome = {type: 'drafted', ev: leave};
            const draftEv = sortedEvents(history, leave.linked).find(e => e.type == 'draft' && e.linked == node.asset);
            addEdge(node.id, assetNode(leave.linked, draftEv || null, 'mid'));
            return;
        }
        if(leave.type == 'trade' && leave.tx && history.transactions[leave.tx]) {
            node.outcome = {type: 'traded', ev: leave};
            addEdge(node.id, tradeNode(leave.tx));
            return;
        }
        node.outcome = {type: leave.type == 'drop' ? 'released' : leave.type == 'unrecorded' ? 'moved' : 'other', ev: leave, to: leave.to};
        if(node.role == 'mid') node.role = 'lost';
    };

    if(start.tx) {
        tradeNode(start.tx);
    } else {
        assetNode(start.asset, start.event, 'start');
    }
    while(queue.length) expand(queue.shift());

    // pieces the team sent in a trade that didn't come from this tree join it as "added" inputs
    for(const n of [...nodes.values()].filter(n => n.kind == 'trade')) {
        const t = history.transactions[n.tx];
        for(const m of t.moves.filter(m => m.from == team)) {
            const fromTree = edges.some(e => e.to == n.id && nodes.get(e.from)?.asset == m.asset);
            if(fromTree) continue;
            const ev = [...sortedEvents(history, m.asset)].reverse().find(e => e.ts < t.ts && e.to == team) || null;
            const id = `in:${m.asset}:${n.tx}`;
            nodes.set(id, {id, kind: 'asset', asset: m.asset, start: ev, role: 'added', lineupPts: 0, outcome: {type: 'traded', ev: {ts: t.ts, season: t.season}}});
            addEdge(id, n.id);
        }
    }

    const all = [...nodes.values()];
    const summary = {
        lineupPts: Math.round(all.reduce((a, n) => a + (n.lineupPts || 0), 0) * 10) / 10,
        kept: all.filter(n => n.kind == 'asset' && (n.outcome.type == 'kept' || n.outcome.type == 'unused')).map(n => n.asset),
        released: all.filter(n => n.outcome?.type == 'released').length,
        trades: all.filter(n => n.kind == 'trade').length,
        truncated,
    };
    return {nodes: all, edges, summary, team};
};

/**
 * Top-down layered layout: layer = longest path from a start, "added" inputs sit one row above
 * the trade they join, rows are ordered to keep parents over children, boxes never overlap.
 */
export const layoutTradeGraph = (graph, {w = 160, h = 58, gapX = 18, gapY = 46, anchor = 'top'} = {}) => {
    const byId = new Map(graph.nodes.map(n => [n.id, n]));
    const parents = new Map(graph.nodes.map(n => [n.id, []]));
    const children = new Map(graph.nodes.map(n => [n.id, []]));
    for(const e of graph.edges) { parents.get(e.to).push(e.from); children.get(e.from).push(e.to); }

    // longest-path layering over the main flow (inputs placed afterwards)
    const layer = new Map();
    const isInput = (id) => byId.get(id).role == 'added';
    const visit = (id, seen = new Set()) => {
        if(layer.has(id)) return layer.get(id);
        if(seen.has(id)) return 0;
        seen.add(id);
        const ps = parents.get(id).filter(p => !isInput(p));
        const l = ps.length ? Math.max(...ps.map(p => visit(p, seen))) + 1 : 0;
        layer.set(id, l);
        return l;
    };
    graph.nodes.filter(n => !isInput(n.id)).forEach(n => visit(n.id));
    for(const n of graph.nodes.filter(n => isInput(n.id))) {
        const target = children.get(n.id)[0];
        layer.set(n.id, Math.max(0, (layer.get(target) ?? 1) - 1));
    }
    if(anchor == 'bottom') {
        // layer by distance from the sinks instead, so every origin sits as high as its own chain needs
        const depth = new Map();
        const down = (id, seen = new Set()) => {
            if(depth.has(id)) return depth.get(id);
            if(seen.has(id)) return 0;
            seen.add(id);
            const cs = children.get(id);
            const d = cs.length ? Math.max(...cs.map(c => down(c, seen))) + 1 : 0;
            depth.set(id, d);
            return d;
        };
        graph.nodes.forEach(n => down(n.id));
        const maxD = Math.max(...depth.values());
        graph.nodes.forEach(n => layer.set(n.id, maxD - depth.get(n.id)));
        // "also received" boxes sit beside the asset they came with
        for(const n of graph.nodes.filter(n => n.role == 'also')) {
            const p = parents.get(n.id)[0];
            if(p) layer.set(n.id, layer.get(p) + 1);
        }
    }
    // a trade must sit below all of its inputs
    let changed = true;
    while(changed) {
        changed = false;
        for(const e of graph.edges) {
            if(layer.get(e.to) <= layer.get(e.from)) { layer.set(e.to, layer.get(e.from) + 1); changed = true; }
        }
    }

    const rows = [];
    for(const n of graph.nodes) (rows[layer.get(n.id)] ||= []).push(n.id);
    for(let i = 0; i < rows.length; i++) rows[i] ||= [];

    // initial order: depth-first from the starts, then barycenter sweeps
    const order = new Map();
    let k = 0;
    const dfs = (id) => { if(order.has(id)) return; order.set(id, k++); children.get(id).forEach(dfs); };
    graph.nodes.filter(n => !parents.get(n.id).length && !isInput(n.id)).forEach(n => dfs(n.id));
    graph.nodes.forEach(n => dfs(n.id));
    rows.forEach(r => r.sort((a, b) => order.get(a) - order.get(b)));
    const pos = new Map();
    const reindex = () => rows.forEach(r => r.forEach((id, i) => pos.set(id, i)));
    reindex();
    for(let sweep = 0; sweep < 4; sweep++) {
        for(let i = 1; i < rows.length; i++) {
            const bc = (id) => { const ps = parents.get(id); return ps.length ? ps.reduce((a, p) => a + pos.get(p), 0) / ps.length : pos.get(id); };
            rows[i].sort((a, b) => bc(a) - bc(b));
            reindex();
        }
        for(let i = rows.length - 2; i >= 0; i--) {
            const bc = (id) => { const cs = children.get(id); return cs.length ? cs.reduce((a, c) => a + pos.get(c), 0) / cs.length : pos.get(id); };
            rows[i].sort((a, b) => bc(a) - bc(b));
            reindex();
        }
    }

    // x positions: start packed, then alternate pulling nodes toward the centre of their neighbours
    const x = new Map();
    rows.forEach(r => r.forEach((id, i) => x.set(id, i * (w + gapX))));
    const place = (row, want) => {
        // least-squares placement that keeps order and spacing: merge overlapping clusters,
        // each cluster centred on the average of where its members want to be
        const step = w + gapX;
        const clusters = [];
        row.forEach((id, i) => {
            let c = {ids: [id], sum: want(id), n: 1};
            c.x = c.sum / c.n;
            while(clusters.length) {
                const prev = clusters[clusters.length - 1];
                if(prev.x + prev.ids.length * step <= c.x) break;
                clusters.pop();
                const sum = prev.sum + c.ids.reduce((a, cid, j) => a + (want(cid) - (prev.ids.length + j) * step), 0);
                c = {ids: [...prev.ids, ...c.ids], sum, n: prev.n + c.n};
                c.x = c.sum / c.n;
            }
            clusters.push(c);
        });
        for(const c of clusters) c.ids.forEach((id, j) => x.set(id, c.x + j * step));
    };
    const centre = (ids) => ids.reduce((a, id) => a + x.get(id), 0) / ids.length;
    for(let pass = 0; pass < 6; pass++) {
        for(let i = 1; i < rows.length; i++) place(rows[i], id => parents.get(id).length ? centre(parents.get(id)) : x.get(id));
        for(let i = rows.length - 2; i >= 0; i--) place(rows[i], id => children.get(id).length ? centre(children.get(id)) : x.get(id));
    }
    const minX = Math.min(...x.values());
    const boxes = graph.nodes.map(n => ({id: n.id, x: x.get(n.id) - minX, y: layer.get(n.id) * (h + gapY), w, h}));
    const at = new Map(boxes.map(b => [b.id, b]));
    // orthogonal connectors: down from the parent, across, down into the child
    const lines = graph.edges.map(e => {
        const a = at.get(e.from), b = at.get(e.to);
        const x1 = a.x + w / 2, y1 = a.y + h, x2 = b.x + w / 2, y2 = b.y, ym = y2 - gapY / 2;
        return {from: e.from, to: e.to, d: `M${x1},${y1} V${ym} H${x2} V${y2}`};
    });
    return {
        boxes, lines,
        width: Math.max(...boxes.map(b => b.x + w)),
        height: Math.max(...boxes.map(b => b.y + h)),
    };
};

/**
 * How did a team come to hold an asset? Returns the event that brought it to the team (before
 * `beforeId`, or its current stint), skipping a 2022 roster carryover when the earlier records
 * already had the player on that team. null means a pick the team owned from the start.
 */
export const acquisitionEvent = (history, key, team, beforeId = null) => {
    const evs = sortedEvents(history, key);
    let end = beforeId == null ? evs.length : evs.findIndex(e => e.id == beforeId);
    if(end < 0) end = evs.length;
    const leaves = (e) => (e.from == team && e.to != team) || (e.type == 'pick_used' && e.roster == team);
    for(let i = end - 1; i >= 0; i--) {
        const ev = evs[i];
        if(ev.type == 'pick_used' || ev.to != team) continue;
        if(ev.type == 'import') {
            // the team already had him if an earlier arrival isn't followed by a departure
            for(let j = i - 1; j >= 0; j--) {
                if(leaves(evs[j])) break;
                if(evs[j].to == team && evs[j].type != 'pick_used') return evs[j];
            }
        }
        return ev;
    }
    return null;
};

/**
 * "How they got him": a graph that runs from the team's original assets down to the asset,
 * through every trade and draft that led there. Edges point forward in time (gave up -> trade ->
 * received), so the chart reads top-down to the asset at the bottom.
 */
export const buildAcquisitionGraph = (history, {asset: rootKey, team, beforeId = null, maxTrades = Infinity}, lineup = null) => {
    const nodes = new Map();
    const edges = [];
    let truncated = false;
    let hidden = 0; // branches cut off by maxTrades
    let deepest = 0;
    const addEdge = (from, to) => { if(!edges.some(e => e.from == from && e.to == to)) edges.push({from, to}); };

    // node for "the team held `key` from acquisition `acq` until `leave`", expanded backwards
    const holding = (key, leave, role, depth = 0) => {
        const acq = acquisitionEvent(history, key, team, leave?.id ?? beforeId);
        const id = `h:${key}:${acq?.id ?? 'origin'}`;
        if(nodes.has(id)) return id;
        const asset = history.assets[key];
        const node = {id, kind: 'asset', asset: key, start: acq, role, lineupPts: lineupBetween(lineup, team, asset || {}, acq, leave), origin: null};
        nodes.set(id, node);
        if(nodes.size > MAX_NODES) { truncated = true; node.origin = {type: 'truncated'}; return id; }
        if(!acq) {
            node.origin = {type: asset?.kind == 'pick' ? 'own' : 'unknown'};
            if(role != 'root') node.role = 'origin';
            return id;
        }
        if((acq.type == 'trade' || (acq.type == 'draft' && acq.linked)) && depth >= maxTrades) {
            node.origin = {type: 'more', ev: acq};
            if(role != 'root') node.role = 'origin';
            hidden++;
            return id;
        }
        if(acq.type == 'trade' && acq.tx && history.transactions[acq.tx]) {
            const t = history.transactions[acq.tx];
            deepest = Math.max(deepest, depth + 1);
            const tid = 'tx:' + acq.tx;
            if(!nodes.has(tid)) {
                nodes.set(tid, {id: tid, kind: 'trade', tx: acq.tx, ts: t.ts, season: t.season, partners: t.rosters.filter(r => r != team), direction: 'in',
                    faabSent: t.faab.filter(f => f.from == team).reduce((a, f) => a + f.amount, 0)});
                // what the team gave up, each traced back
                for(const m of t.moves.filter(m => m.from == team)) {
                    const leaveEv = sortedEvents(history, m.asset).find(e => e.tx == acq.tx && e.from == team) || null;
                    addEdge(holding(m.asset, leaveEv, 'mid', depth + 1), tid);
                }
                const faabOut = t.faab.filter(f => f.from == team).reduce((a, f) => a + f.amount, 0);
                if(faabOut) { const fid = tid + ':faabout'; nodes.set(fid, {id: fid, kind: 'faab', amount: faabOut, role: 'origin', sent: true}); addEdge(fid, tid); }
                // the other pieces that came back in the same deal
                for(const m of t.moves.filter(m => m.to == team && m.asset != key)) {
                    const aid = `also:${m.asset}:${acq.tx}`;
                    if(!nodes.has(aid)) nodes.set(aid, {id: aid, kind: 'asset', asset: m.asset, role: 'also', start: null, lineupPts: 0});
                    addEdge(tid, aid);
                }
            }
            node.origin = {type: 'trade'};
            addEdge(tid, id);
            return id;
        }
        if(acq.type == 'draft' && acq.linked) {
            node.origin = {type: 'drafted', ev: acq};
            const usedEv = sortedEvents(history, acq.linked).find(e => e.type == 'pick_used' && e.linked == key) || null;
            addEdge(holding(acq.linked, usedEv, 'mid', depth), id);
            return id;
        }
        // a leaf: how it first arrived
        node.origin = {type: acq.type, ev: acq};
        if(role != 'root') node.role = 'origin';
        return id;
    };

    const rootId = holding(rootKey, null, 'root');
    const all = [...nodes.values()];
    const summary = {
        trades: all.filter(n => n.kind == 'trade').length,
        origins: all.filter(n => n.role == 'origin').length,
        lineupPts: nodes.get(rootId)?.lineupPts || 0,
        truncated, hidden, deepest,
    };
    return {nodes: all, edges, summary, team, rootId, direction: 'back'};
};
