<script>
    // Top-down trade-tree chart: asset boxes and trade boxes joined by elbow connectors.
    import { layoutTradeGraph } from '../utils/helperFunctions/assetTree.js';

    export let graph, history, teamName, playerLabel, select, fmtDate;

    const W = 164, H = 62;
    $: back = graph.direction == 'back';
    $: layout = layoutTradeGraph(graph, {w: W, h: H, gapX: 16, gapY: 44, anchor: back ? 'bottom' : 'top'});
    $: byId = new Map(graph.nodes.map(n => [n.id, n]));

    import { tick } from 'svelte';
    let wrapEl;
    // open scrolled so the asset being traced (backwards) or the start (forwards) is in view
    const centreOnFocus = async (lay, sc) => {
        await tick();
        if(!wrapEl) return;
        const focusId = graph.rootId || graph.nodes.find(n => n.role == 'start')?.id;
        const b = lay.boxes.find(x => x.id == focusId);
        if(b) wrapEl.scrollLeft = Math.max(0, (b.x + b.w / 2) * sc - wrapEl.clientWidth / 2);
    };
    $: centreOnFocus(layout, scale);

    let wrapWidth = 0;
    let fit = null; // null = automatic
    $: autoScale = layout.width > wrapWidth && wrapWidth ? wrapWidth / layout.width : 1;
    $: scale = (fit ?? autoScale >= 0.6) ? Math.min(1, autoScale) : 1;

    const ord = (n) => ({1: '1st', 2: '2nd', 3: '3rd'}[n] || `${n}th`);
    const shortMonth = (ts) => new Date(ts).toLocaleDateString(undefined, {month: 'short', year: 'numeric'});

    const title = (n) => {
        if(n.kind == 'trade') {
            const names = n.partners.map(p => teamName(p, n.season));
            return `Traded to ${names.join(' & ')} for…`;
        }
        if(n.kind == 'faab') return `$${n.amount} FAAB`;
        const a = history.assets[n.asset];
        if(!a) return n.asset;
        if(a.kind == 'pick') return `${teamName(a.original, a.season)} ${a.season} ${ord(a.round)}${a.usedOn ? ` (${a.usedOn.pickLabel})` : ''}`;
        return playerLabel(n.asset);
    };
    const detail = (n) => {
        if(n.kind == 'trade') return fmtDate(n.ts) + (n.faabSent ? ` · plus $${n.faabSent} FAAB` : '');
        if(n.kind == 'faab') return n.sent ? 'Sent in the trade' : 'Received in the trade';
        const o = n.outcome || {};
        const pts = n.lineupPts ? `${n.lineupPts.toLocaleString()} lineup pts` : '';
        const parts = [];
        if(back) return backDetail(n, pts);
        if(n.role == 'start') parts.push('Starting asset');
        if(n.role == 'added') parts.push('Added from the roster');
        if(o.type == 'drafted') parts.push(`Used at ${o.ev.pickLabel}`);
        else if(o.type == 'released') parts.push(`Released ${shortMonth(o.ev.ts)}`);
        else if(o.type == 'moved') parts.push(`Left (no record) ${shortMonth(o.ev.ts)}`);
        else if(o.type == 'other') parts.push(`Left ${shortMonth(o.ev.ts)}`);
        else if(o.type == 'kept') parts.push('Still on the roster');
        else if(o.type == 'unused') parts.push('Pick still owned');
        else if(o.type == 'gone') parts.push('No longer on the roster');
        else if(o.type == 'truncated') parts.push('Tree stops here');
        else if(n.start?.type == 'draft' && n.role != 'start') parts.push(`Drafted ${shortMonth(n.start.ts)}`);
        if(pts) parts.push(pts);
        return parts.join(' · ');
    };
    // labels when reading backwards ("how they got him")
    const backDetail = (n, pts) => {
        if(n.role == 'also') return 'Also came back in this trade';
        const g = n.origin || {};
        const e = g.ev;
        const parts = [];
        if(n.role == 'root') parts.push('Today');
        if(g.type == 'own') parts.push('Own pick');
        else if(g.type == 'more') parts.push('Earlier trades not shown');
        else if(g.type == 'waiver') parts.push(`Claimed off waivers${e.bid != null ? ` for $${e.bid}` : ''}, ${shortMonth(e.ts)}`);
        else if(g.type == 'free_agent') parts.push(`Signed as a free agent, ${shortMonth(e.ts)}`);
        else if(g.type == 'import') parts.push('On the roster when the league moved to Sleeper');
        else if(g.type == 'draft') parts.push(`Taken in the ${e.draftName}`);
        else if(g.type == 'drafted') parts.push(`Drafted at ${e.pickLabel}, ${shortMonth(e.ts)}`);
        else if(g.type == 'unrecorded') parts.push('Arrived with no recorded move');
        else if(g.type == 'commissioner') parts.push('Added by the commissioner');
        else if(g.type == 'unknown') parts.push('No record of how they got him');
        if(pts) parts.push(pts);
        return parts.join(' · ');
    };
    const BACK_CLASS = {root: 'kept', origin: 'start', also: 'also', mid: 'mid'};
    const cls = (n) => n.kind == 'trade' ? 'trade'
        : n.kind == 'faab' ? (n.sent ? 'start' : 'kept')
        : back ? (BACK_CLASS[n.role] || 'mid')
        : n.role;
</script>

<div class="legend" aria-hidden="true">
    {#if back}
        <span><i class="sw start"></i>Where it started</span>
        <span><i class="sw kept"></i>The player or pick you chose</span>
        <span><i class="sw also"></i>Also came back in that trade</span>
        <span><i class="sw trade"></i>Trade</span>
    {:else}
        <span><i class="sw start"></i>Starting or added asset</span>
        <span><i class="sw kept"></i>Still with the team</span>
        <span><i class="sw lost"></i>Released or gone</span>
        <span><i class="sw trade"></i>Trade</span>
    {/if}
    {#if layout.width > wrapWidth && wrapWidth}
        <button class="zoom" on:click={() => fit = !(fit ?? autoScale >= 0.6)}>{scale < 1 ? 'Actual size' : 'Fit to screen'}</button>
    {/if}
</div>
<div class="wrap" bind:clientWidth={wrapWidth} bind:this={wrapEl}>
    <div class="canvas" style="width: {layout.width * scale}px; height: {layout.height * scale}px;">
        <div class="inner" style="width: {layout.width}px; height: {layout.height}px; transform: scale({scale});">
            <svg width={layout.width} height={layout.height} aria-hidden="true">
                <defs>
                    <marker id="tt-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                        <path d="M0,0 L8,4 L0,8 z" class="arrowHead" />
                    </marker>
                </defs>
                {#each layout.lines as l}
                    <path d={l.d} class="edge" marker-end="url(#tt-arrow)" />
                {/each}
            </svg>
            {#each layout.boxes as b (b.id)}
                {@const n = byId.get(b.id)}
                <div class="box {cls(n)}" style="left: {b.x}px; top: {b.y}px; width: {b.w}px; height: {b.h}px;">
                    {#if n.kind == 'asset'}
                        <button class="title link" on:click={() => select(n.asset)}>{title(n)}</button>
                    {:else}
                        <div class="title">{title(n)}</div>
                    {/if}
                    <div class="detail">{detail(n)}</div>
                </div>
            {/each}
        </div>
    </div>
</div>

<style>
    .legend {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.4em 1em;
        font-size: 0.78em;
        color: var(--g555, #555);
        margin-top: 0.8em;
    }
    .legend span { display: inline-flex; align-items: center; gap: 0.35em; }
    .sw {
        display: inline-block;
        width: 14px;
        height: 10px;
        border-radius: 3px;
        border: 1px solid var(--aaa);
    }
    .sw.start, .box.start, .box.added { background: var(--tt-start, #e6f4dc); }
    .sw.kept, .box.kept { background: var(--tt-kept, #a8d88a); }
    .sw.lost, .box.lost { background: var(--tt-lost, #dcdcdc); }
    .sw.trade, .box.trade, .box.mid { background: var(--fff); }
    .sw.also, .box.also { background: var(--fff); border-style: dashed; }
    .box.also { opacity: 0.8; color: var(--g111, #14181d); }
    .zoom {
        margin-left: auto;
        font: inherit;
        padding: 0.2em 0.7em;
        border-radius: 999px;
        border: 1px solid var(--blueTwo);
        background: none;
        color: var(--blueTwo);
        cursor: pointer;
    }
    .wrap { overflow-x: auto; margin-top: 0.6em; padding-bottom: 0.4em; }
    .canvas { position: relative; }
    .inner { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
    svg { position: absolute; left: 0; top: 0; overflow: visible; }
    .edge { fill: none; stroke: var(--g555, #555); stroke-width: 1.4; }
    .arrowHead { fill: var(--g555, #555); }
    .box {
        position: absolute;
        box-sizing: border-box;
        border: 1px solid var(--g555, #555);
        border-radius: 3px;
        padding: 4px 6px;
        text-align: center;
        display: flex;
        flex-direction: column;
        justify-content: center;
        gap: 2px;
        overflow: hidden;
        color: var(--tt-ink, #14181d);
    }
    .box.mid, .box.trade { color: var(--g111, #14181d); }
    .box.trade { border-style: solid; }
    .title {
        font-size: 11.5px;
        font-weight: 600;
        line-height: 1.2;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
    }
    .detail {
        font-size: 10px;
        line-height: 1.2;
        opacity: 0.8;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
    }
    .link {
        border: none;
        background: none;
        padding: 0;
        font: inherit;
        font-size: 11.5px;
        font-weight: 600;
        color: inherit;
        cursor: pointer;
        text-decoration: underline;
        text-decoration-color: var(--aaa);
        text-underline-offset: 2px;
    }
</style>
