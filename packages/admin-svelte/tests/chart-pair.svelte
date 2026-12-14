<script lang="ts">
  // Test harness: two MetricCharts in one tree, one render pass — the shape
  // of an admin board carrying two charts. Lives outside src/ so it is
  // never shipped.
  import type { AdminChartSpec } from '@ariada-org/admin-surface';

  import type { AdminGridRow } from '../src/format';
  import MetricChart from '../src/MetricChart.svelte';

  let {
    first,
    second,
    rows,
  }: {
    first: AdminChartSpec;
    second: AdminChartSpec;
    rows: readonly AdminGridRow[];
  } = $props();
</script>

<MetricChart spec={first} {rows} />
<MetricChart spec={second} {rows} />
