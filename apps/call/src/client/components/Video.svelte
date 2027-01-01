<script lang="ts">
  let {
    track,
    mirror = false,
    contain = false,
    onaspect,
    onframe,
  }: {
    track: MediaStreamTrack | null;
    mirror?: boolean;
    contain?: boolean;
    /** The picture's width over its height, each time it's known anew: at
        its first frame, and whenever the sender's size changes. */
    onaspect?: (aspect: number) => void;
    /** The first frame of the current track is on screen. */
    onframe?: () => void;
  } = $props();

  let video = $state<HTMLVideoElement>();

  $effect(() => {
    if (video) video.srcObject = track ? new MediaStream([track]) : null;
  });

  function measure() {
    if (video?.videoWidth && video.videoHeight)
      onaspect?.(video.videoWidth / video.videoHeight);
  }
</script>

<video
  bind:this={video}
  autoplay
  playsinline
  muted
  onloadedmetadata={measure}
  onloadeddata={() => onframe?.()}
  onresize={measure}
  class={[
    "block size-full",
    contain ? "object-contain" : "object-cover",
    mirror && "-scale-x-100",
  ]}
></video>
