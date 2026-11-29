<script>
    // One box of a trade tree, with its branches drawn beside it (wide screens) or under it (phones).
    export let node, label, sub, teamName, select, fmtDate, isRoot = false;

    const startText = (n, root) => {
        if(n.trade) return null;
        if(!n.start) return root ? 'Original owner' : null;
        const t = n.start.type;
        const verb = t == 'draft' ? 'Drafted' : t == 'import' ? 'Carried over' : t == 'waiver' ? 'Claimed' : t == 'free_agent' ? 'Signed' : 'Acquired';
        return `${verb} ${fmtDate(n.start.ts)}`;
    };
    $: o = node.outcome || {};
    $: started = startText(node, isRoot);
</script>

<li class="tn">
    <div class="card {o.type}" class:root={isRoot}>
        {#if node.trade}
            <div class="title">Trade, {fmtDate(node.tradeTs)}</div>
            <div class="line">Sent {#each node.sent as k, i}{i ? ', ' : ''}<button class="link" on:click={() => select(k)}>{label(k)}</button>{/each}{#if node.faabSent}{node.sent.length ? ', ' : ''}${node.faabSent} FAAB{/if}</div>
        {:else if node.faab}
            <div class="title">${node.faab} FAAB</div>
        {:else}
            <div class="title">
                <button class="link" on:click={() => select(node.asset)}>{label(node.asset)}</button>
                {#if sub(node.asset)}<span class="sub">{sub(node.asset)}</span>{/if}
            </div>
            {#if started}<div class="line muted">{started}</div>{/if}
            {#if node.lineupPts}<div class="line"><span class="pts">{node.lineupPts.toLocaleString()} lineup pts</span></div>{/if}
            <div class="line outcome">
                {#if o.type == 'traded'}
                    Traded {fmtDate(o.ev.ts)} to {teamName(o.to, o.ev.season)}{#if o.alsoSent.length || o.faabSent}, with {#each o.alsoSent as k, i}{i ? ', ' : ''}<button class="link" on:click={() => select(k)}>{label(k)}</button>{/each}{#if o.faabSent}{o.alsoSent.length ? ', ' : ''}${o.faabSent} FAAB{/if}{/if}
                {:else if o.type == 'drafted'}
                    Used at {o.ev.pickLabel}
                {:else if o.type == 'released'}
                    Released {fmtDate(o.ev.ts)}
                {:else if o.type == 'moved'}
                    Went to {teamName(o.to, o.ev.season)} with no recorded move
                {:else if o.type == 'other'}
                    Left the team {fmtDate(o.ev.ts)}
                {:else if o.type == 'kept'}
                    <span class="keep">Still on the roster</span>
                {:else if o.type == 'unused'}
                    <span class="keep">Pick still owned</span>
                {:else if o.type == 'gone'}
                    No longer on the roster
                {:else if o.type == 'truncated'}
                    Tree stops here (too large to show)
                {/if}
            </div>
        {/if}
    </div>
    {#if node.children.length}
        <ul class="kids">
            {#each node.children as child}
                <svelte:self node={child} {label} {sub} {teamName} {select} {fmtDate} />
            {/each}
        </ul>
    {/if}
</li>

<style>
    .tn {
        position: relative;
        list-style: none;
    }
    .card {
        display: inline-block;
        vertical-align: top;
        min-width: 160px;
        max-width: 260px;
        background: var(--fff);
        border: 1px solid var(--ddd);
        border-radius: 8px;
        padding: 0.45em 0.65em;
        font-size: 0.86em;
        line-height: 1.35;
        box-sizing: border-box;
    }
    .card.root { border-color: var(--blueOne); border-width: 2px; }
    .card.kept, .card.unused { border-left: 4px solid var(--keep-edge, #2e9e5b); }
    .card.released, .card.gone, .card.moved, .card.other { opacity: 0.85; }
    .title { font-weight: 600; }
    .sub { font-weight: normal; color: var(--g999, #999); font-size: 0.85em; margin-left: 0.3em; }
    .line { margin-top: 0.15em; }
    .muted { color: var(--g999, #999); font-size: 0.9em; }
    .pts {
        display: inline-block;
        font-size: 0.85em;
        font-weight: 600;
        padding: 0 0.45em;
        border-radius: 8px;
        background: var(--badge-trade-bg, #d8eafc);
        color: var(--badge-trade-fg, #0b3a6f);
    }
    .keep { color: var(--keep-fg, #1b6a3b); font-weight: 600; }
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

    /* branches: a trunk line with a short stub to each child */
    .kids {
        position: relative;
        margin: 0;
        padding: 0.35em 0 0 1.2em;
        margin-left: 0.7em;
    }
    .kids > .tn { padding: 0.3em 0; }
    .kids > .tn::before {
        content: '';
        position: absolute;
        left: -0.6em;
        top: 1.45em;
        width: 0.6em;
        border-top: 2px solid var(--aaa);
    }
    .kids > .tn::after {
        content: '';
        position: absolute;
        left: -0.6em;
        top: 0;
        bottom: 0;
        border-left: 2px solid var(--aaa);
    }
    .kids > .tn:last-child::after { bottom: auto; height: 1.45em; }

    @media (min-width: 760px) {
        .tn { display: flex; align-items: flex-start; }
        .card { flex-shrink: 0; }
        .kids { padding: 0 0 0 1.6em; margin-left: 0; }
        .kids::before {
            content: '';
            position: absolute;
            left: 0;
            top: 1.75em;
            width: 0.8em;
            border-top: 2px solid var(--aaa);
        }
        .kids > .tn::before { left: -0.8em; width: 0.8em; top: 1.75em; }
        .kids > .tn::after { left: -0.8em; }
        .kids > .tn:first-child::after { top: 1.75em; }
        .kids > .tn:last-child::after { height: 1.75em; }
        .kids > .tn:first-child:last-child::after { display: none; }
        .kids > .tn:first-child { padding-top: 0.3em; }
    }
</style>
