# Horizon Time

[Horizon Time](https://paragonday.systems/) — how long since or until the sun
crosses the horizon where you are.

| Project                                          | What it is                                                                       |
| ------------------------------------------------ | -------------------------------------------------------------------------------- |
| [`apps/web`](apps/web)                           | The site: Horizon Time now, and a planner for sharing a moment in it.            |
| [`packages/horizon-time`](packages/horizon-time) | Horizon Time itself, and the golden fixtures other implementations test against. |

## Development

A pnpm workspace. From the repository root:

```bash
pnpm install
pnpm dev      # the site
pnpm build    # the site, after the repository's checks
pnpm fixtures # regenerate fixtures/horizon-time.json after changing the spec
```

# License

MIT
