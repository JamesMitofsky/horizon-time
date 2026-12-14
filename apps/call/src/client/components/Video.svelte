<script lang="ts">
  let {
    track,
    mirror = false,
    contain = false,
    onaspect,
  }: {
    track: MediaStreamTrack | null;
    mirror?: boolean;
    contain?: boolean;
    /** Told the picture's width over its height whenever it changes, as a
        phone turning does. */
    onaspect?: (ratio: number) => void;
  } = $props();

  let video = $state<HTMLVideoElement>();

  $effect(() => {
    if (video) video.srcObject = track ? new MediaStream([track]) : null;
  });
</script>

<video
  bind:this={video}
  autoplay
  playsinline
  muted
  onresize={(e) => {
    const { videoWidth: w, videoHeight: h } = e.currentTarget;
    if (w && h) onaspect?.(w / h);
  }}
  class={[
    "block size-full",
    contain ? "bg-black object-contain" : "object-cover",
    mirror && "-scale-x-100",
  ]}
></video>
