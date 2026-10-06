# Personal Site

## Development

```bash
pnpm install
pnpm dev
```

## CMS (Decap)

The site uses [Decap CMS](https://decapcms.org) for content editing, accessible at `/admin/index.html`.

### Local

Run the Next.js dev server and the Decap local proxy in two terminals:

```bash
# Terminal 1
pnpm dev

# Terminal 2
pnpm cms
```

Then open [http://localhost:3000/admin/index.html](http://localhost:3000/admin/index.html). No GitHub OAuth is needed locally — the proxy reads and writes files directly.

### Production

The CMS is at [https://jamesm.world/admin/index.html](https://jamesm.world/admin/index.html). Log in with the GitHub account that has write access to the repo.

OAuth is handled by the `/api/auth` and `/api/callback` Next.js routes, backed by a GitHub OAuth App. The required env vars (`GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET`, `NEXT_PUBLIC_SITE_URL`) are set in Vercel.

### Collections

| Collection | Folder           | Notes                         |
| ---------- | ---------------- | ----------------------------- |
| Blog Posts | `posts/blog/`    | Main published posts          |
| Brewing    | `posts/brewing/` | Half-baked ideas, not indexed |
| Unlisted   | `unlisted/`      | Shareable but not indexed     |

> **Note:** `unlisted/project-4.mdx` predates the CMS and uses non-standard frontmatter fields (`objective`, `goals`). New unlisted posts should use the standard schema (title, description, publishedAt, tags, image, body).

## Dev Notes

```tsx
// Image component with blur used in .mdx files
<PostImage
  src="/post-images/marathon.webp"
  alt="Graph of AI response to marathon question"
/>
```

## Fountain data

https://wiki.openstreetmap.org/wiki/Tag:amenity%3Dfountain

https://wiki.openstreetmap.org/wiki/Key:drinking_water

# Image sizing in markdown

Aspect ratio of 4:3 or 14:9

# License

MIT
