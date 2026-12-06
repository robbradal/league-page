// Bundles the Asset History component as a standalone page (see README.md).
import AssetHistory from '../../src/lib/AssetHistory/AssetHistory.svelte';

export function mount(target, data) {
    return new AssetHistory({ target, props: { ...data, initialAsset: null, initialView: data.history.teamHistory ? 'league' : 'rosters' } });
}
