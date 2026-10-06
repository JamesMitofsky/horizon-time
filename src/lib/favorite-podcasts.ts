import fs from "fs";
import path from "path";
import { z } from "zod/v4";

const PodcastEpisodeSchema = z.object({
  name: z.string(),
  show: z.string(),
  tags: z.array(z.string()).optional(),
  summary: z.string().optional(),
  link: z.string().optional(),
  thoughts: z.string().optional(),
  dateAdded: z.string().optional(),
  // Private — never sent to client (not in PublicPodcastEpisodeSchema).
  privateNotes: z.string().optional(),
  noPublish: z.boolean().optional(),
});

export type PodcastEpisode = z.infer<typeof PodcastEpisodeSchema>;

// Allowlist of fields safe to ship to the browser. Any new field added to
// PodcastEpisodeSchema is server-only by default until added here.
const PublicPodcastEpisodeSchema = PodcastEpisodeSchema.pick({
  name: true,
  show: true,
  tags: true,
  summary: true,
  link: true,
  thoughts: true,
  dateAdded: true,
});

export type PublicPodcastEpisode = z.infer<typeof PublicPodcastEpisodeSchema>;

export function toPublicPodcastEpisode(
  episode: PodcastEpisode,
): PublicPodcastEpisode {
  return PublicPodcastEpisodeSchema.parse(episode);
}

const PodcastsFileSchema = z.object({
  episodes: z.array(PodcastEpisodeSchema),
});

export function getFavoritePodcasts(): PodcastEpisode[] {
  const jsonPath = path.join(process.cwd(), "favorite-podcasts.json");
  const raw = fs.readFileSync(jsonPath, "utf-8");
  return PodcastsFileSchema.parse(JSON.parse(raw))
    .episodes.filter((ep) => ep.dateAdded?.trim() && ep.noPublish !== true)
    .sort(
      (a, b) =>
        new Date(b.dateAdded!).getTime() - new Date(a.dateAdded!).getTime(),
    );
}
