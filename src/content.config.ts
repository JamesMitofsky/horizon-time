import { defineCollection, z } from "astro:content";
import { glob } from "astro/loaders";

// Decap CMS strips quotes off ISO timestamps on save, so the YAML parser reads
// them back as Date objects instead of strings. Accept both, normalize to ISO.
const dateString = z
  .union([z.string(), z.date()])
  .transform((v) => (v instanceof Date ? v.toISOString() : v));

const postSchema = z.object({
  title: z.string(),
  description: z.string().optional(),
  publishedAt: dateString,
  updatedAt: dateString.optional(),
  type: z.array(z.string()).default([]),
  tags: z.preprocess((val) => val ?? [], z.array(z.string())),
  image: z.object({ src: z.string(), alt: z.string() }).optional(),
  youtube: z.string().optional(),
  preventShowingPreviewOnPost: z.boolean().optional(),
});

const makeCollection = (dir: string) =>
  defineCollection({
    loader: glob({ pattern: "**/*.mdx", base: `./posts/${dir}` }),
    schema: postSchema,
  });

const blog = makeCollection("blog");
const stuff = makeCollection("stuff");
const brewing = makeCollection("brewing");

const unlisted = defineCollection({
  loader: glob({ pattern: "**/*.mdx", base: "./unlisted" }),
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
    publishedAt: dateString,
    updatedAt: dateString.optional(),
    image: z.object({ src: z.string(), alt: z.string() }).optional(),
  }),
});

export const collections = { blog, stuff, brewing, unlisted };
