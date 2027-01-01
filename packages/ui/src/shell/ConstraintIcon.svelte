<script lang="ts">
  import { symbols } from '../tools/constraintSymbols'
  let { name, size = 17 }: { name: keyof typeof symbols; size?: number } = $props()
</script>

<svg
  aria-hidden="true"
  data-constraint-icon={name}
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="1.85"
  stroke-linecap="round"
  stroke-linejoin="round"><path d={symbols[name]} /></svg
>

<style>
  svg {
    flex: none;
    vertical-align: middle;
  }
</style>
