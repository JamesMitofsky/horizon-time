<script lang="ts">
  let {
    track,
    mirror = false,
    contain = false,
  }: {
    track: MediaStreamTrack | null;
    mirror?: boolean;
    contain?: boolean;
  } = $props();

  let video = $state<HTMLVideoElement>();

  $effect(() => {
    if (video) video.srcObject = track ? new MediaStream([track]) : null;
  });
</script>

<video bind:this={video} autoplay playsinline muted class={{ mirror, contain }}
></video>
