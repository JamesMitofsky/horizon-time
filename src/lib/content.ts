import { getCollection, type CollectionEntry } from "astro:content";
import type { ImageMetadata } from "astro";
import { resolveImage, getLqip } from "@/lib/images";
import { config } from "@/config";

export type Collection = "blog" | "stuff" | "brewing";

/** Items per paginated page. Pagination UI only renders past this count. */
export const PAGE_SIZE = 20;

export interface Post {
  slug: string;
  title: string;
  description?: string;
  publishedAt: string;
  updatedAt?: string;
  type: string[];
  tags: string[];
  /** Optimized image asset for `<Image>` (or undefined). */
  image?: ImageMetadata;
  /** Tiny blurred data-URI placeholder for the image (blur-up loading). */
  imageLqip?: string;
  imageAlt?: string;
  youtube?: string;
  preventShowingPreviewOnPost?: boolean;
  collection: Collection;
}

/**
 * Format a post timestamp as the calendar day it was *authored*, not the day it
 * happens to be in the build machine's timezone. `2024-11-05T00:00:00+01:00` is
 * November 5th to whoever wrote it in Paris, but `new Date(iso)` rendered in
 * America/New_York reports November 4th. The date portion of an offset-bearing
 * ISO string is already the local wall date, so read it directly and format at
 * UTC to keep Intl's month names without reintroducing a shift.
 */
export function formatPostDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const wallDate =
    y && m && d ? new Date(Date.UTC(y, m - 1, d)) : new Date(iso);
  return wallDate.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Formatted revision date for a post, or `null` when there's nothing worth
 * showing — no `updatedAt`, or an edit that landed on the publication day.
 */
export function formatPostUpdatedDate(post: Post): string | null {
  if (!post.updatedAt) return null;
  const updated = formatPostDate(post.updatedAt);
  return updated === formatPostDate(post.publishedAt) ? null : updated;
}

/** Absolute URL to a post's optimized image, for og:image meta tags. */
export function ogImageUrl(post: Post): string | undefined {
  return post.image ? new URL(post.image.src, config.baseUrl).href : undefined;
}

export async function entryToPost(
  entry: CollectionEntry<Collection>,
): Promise<Post> {
  const d = entry.data;
  const image = d.image ? resolveImage(d.image.src) : undefined;
  return {
    slug: entry.id,
    title: d.title,
    description: d.description,
    publishedAt: d.publishedAt,
    updatedAt: d.updatedAt,
    type: d.type,
    tags: d.tags,
    image,
    imageLqip: await getLqip(image),
    imageAlt: d.image?.alt,
    youtube: d.youtube,
    preventShowingPreviewOnPost: d.preventShowingPreviewOnPost,
    collection: entry.collection as Collection,
  };
}

const byNewest = (a: Post, b: Post) =>
  new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();

/** All posts in a collection, newest first. */
export async function getPosts(
  collection: Collection = "blog",
): Promise<Post[]> {
  const entries = await getCollection(collection);
  const posts = await Promise.all(entries.map(entryToPost));
  return posts.sort(byNewest);
}

/** Related posts scored by shared `type` tags, backfilled with recent posts. */
export async function getRelatedPosts(
  current: Post,
  limit = 3,
): Promise<Post[]> {
  const posts = (await getPosts(current.collection)).filter(
    (p) => p.slug !== current.slug,
  );

  const scored = posts.map((post) => ({
    post,
    score: post.type.filter((t) => current.type.includes(t)).length,
  }));
  scored.sort((a, b) => b.score - a.score);

  const withTags = scored.filter((s) => s.score > 0).map((s) => s.post);
  if (withTags.length >= limit) return withTags.slice(0, limit);

  const backfill = scored.filter((s) => s.score === 0).map((s) => s.post);
  return [...withTags, ...backfill].slice(0, limit);
}

/** Unique `type` values across blog posts, sorted. */
export async function getAllTags(): Promise<string[]> {
  const posts = await getPosts("blog");
  const tags = new Set<string>();
  posts.forEach((p) => p.type.forEach((t) => tags.add(t)));
  return [...tags].sort();
}
