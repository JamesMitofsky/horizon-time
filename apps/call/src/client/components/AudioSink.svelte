<script lang="ts">
  // Plays one remote mic. Browsers may refuse to start audio before the
  // user has interacted with the page; that's reported, not swallowed (C-2).
  let {
    track,
    sinkId,
    onBlocked,
  }: { track: MediaStreamTrack; sinkId: string; onBlocked: () => void } =
    $props();

  let audio = $state<HTMLAudioElement>();

  $effect(() => {
    if (!audio) return;
    audio.srcObject = new MediaStream([track]);
    audio
      .play()
      .catch((e: DOMException) => e.name === "NotAllowedError" && onBlocked());
  });

  $effect(() => {
    if (audio && "setSinkId" in audio && sinkId)
      void audio.setSinkId(sinkId).catch(() => undefined);
  });
</script>

<audio bind:this={audio} autoplay></audio>
