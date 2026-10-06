<script lang="ts">
  let { size = 16, class: className = "" }: { size?: number; class?: string } =
    $props();
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="2"
  stroke-linecap="round"
  stroke-linejoin="round"
  class={className}
>
  <path
    d="M17.5 5.5 C16.2 3.8 15 4.2 14.5 4.8 L14.2 5.2 C13.8 5 13.2 5 12.5 5.2 C11.5 5.5 10.8 6.5 10.5 8 C8.8 10.2 6.8 12.2 4.2 13.2 C3.5 13.5 3 14.2 3 15 C3 16.5 4.5 17.5 6 17 C7.8 16.4 9.2 15.2 10.2 13.8 C10.1 14.8 10 16 9.8 17 C9.5 18.2 10.2 19.5 11.5 19.5 H13.5 C14.3 19.5 15 18.8 15 18 V14.5 C15.5 13.5 16 12 16 10 C16.8 9.5 17.5 8.5 17.8 7.5 C18.2 6.8 18 6 17.5 5.5 Z"
  />
  <path d="M13.2 8.5 C14 9.2 15.2 9.5 16 9.2" stroke-width="1.8" />
</svg>
