/**
 * Demo graph for the UX Playground exhibit — invented people, invented constellations.
 * Shaped after the relationship map's seed fixture (lib/sampleData.ts) but scaled up
 * until the layout has something to solve: five root constellations, nested subgroups
 * three levels deep, groups of wildly different size, people who belong to several
 * groups at once (deepest wins), and relationships that cut across the map so the edge
 * router has discs to bow around.
 *
 * No real contact data is involved, here or in the source project's fixture.
 */

import type { GraphPayload } from "./hierarchy";

const person = (
  id: string,
  label: string,
  met: string,
  lastSpoke?: { date: string; description?: string },
  notes?: string,
) => ({
  id,
  type: "person" as const,
  label,
  data: {
    met,
    ...(lastSpoke ? { last_spoke: [lastSpoke] } : {}),
    ...(notes ? { notes } : {}),
  },
});

const constellation = (id: string, label: string, description?: string) => ({
  id,
  type: "constellation" as const,
  label,
  ...(description ? { description } : {}),
});

/** `source → target`: tag→tag nests, person→tag joins, person→person relates. */
const link = (
  source: string,
  target: string,
  relationshipContext?: string,
) => ({
  id: `${source}->${target}`,
  source,
  target,
  ...(relationshipContext ? { relationshipContext } : {}),
});

export const demoGraph: GraphPayload = {
  nodes: [
    // ── Constellations ──
    constellation(
      "running",
      "Running",
      "Everyone met on a road, a track, or a trail",
    ),
    constellation(
      "riverside-runners",
      "Riverside Runners",
      "Tuesday nights from the bridge",
    ),
    constellation("dawn-patrol", "Dawn Patrol", "The 6am crew, all weather"),
    constellation(
      "trail-collective",
      "Trail Collective",
      "Sunday hills, mud optional",
    ),

    constellation("family", "Family"),
    constellation("cousins", "Cousins", "The Lyon side"),

    constellation(
      "open-source",
      "Open Source",
      "People met through maintaining things",
    ),
    constellation("astro-contributors", "Astro Contributors"),
    constellation("docs-wg", "Docs Working Group", "The docs rewrite crew"),

    constellation("paris", "Paris", "People from the years abroad"),
    constellation(
      "coworking",
      "Coworking",
      "The desk neighbours at Rue Bichat",
    ),
    constellation("french-class", "French Class", "B2 evening class, 2022"),

    constellation("university", "University"),
    constellation("rowing-team", "Rowing Team"),
    constellation("thesis-lab", "Thesis Lab", "The graph-visualisation group"),

    // ── People ──
    person(
      "mira",
      "Mira Vance",
      "2019-09-02",
      { date: "2026-05-28", description: "Ran the river loop" },
      "Paced me to my first sub-four marathon.",
    ),
    person("dan", "Dan Okoye", "2020-01-14", {
      date: "2026-05-12",
      description: "Coffee before work",
    }),
    person(
      "priya",
      "Priya Raman",
      "2021-03-08",
      { date: "2026-04-30" },
      "Knows every trail within two hours of the city.",
    ),
    person("hal", "Hal Brenner", "2022-06-19", {
      date: "2026-03-02",
      description: "Sent me a topo map",
    }),
    person("juno", "Juno Alvarez", "2023-02-11", {
      date: "2026-05-30",
      description: "Tuesday club run",
    }),
    person("kit", "Kit Sandoval", "2023-10-05", { date: "2026-05-30" }),
    person("noor", "Noor Haddad", "2024-04-22", {
      date: "2026-04-18",
      description: "Post-run dinner",
    }),
    person(
      "tess",
      "Tess Marlow",
      "2024-10-03",
      { date: "2026-05-21", description: "Dawn run debrief" },
      "Drives the van to every race.",
    ),
    person("olek", "Olek Wiśniewski", "2024-10-03", { date: "2026-02-14" }),

    person(
      "rosa",
      "Rosa Mitri",
      "1998-04-17",
      { date: "2026-06-01", description: "Sunday call" },
      "Sends recipes I never make.",
    ),
    person("gil", "Gil Mitri", "1998-04-17", { date: "2026-05-25" }),
    person("ana", "Ana Ferrer", "2001-08-30", {
      date: "2026-01-09",
      description: "New year's message",
    }),
    person("bruno", "Bruno Ferrer", "2001-08-30", { date: "2025-12-24" }),

    person(
      "ivo",
      "Ivo Petrov",
      "2020-07-01",
      { date: "2026-05-29", description: "PR review thread" },
      "Maintains three things I depend on.",
    ),
    person("faye", "Faye Ashworth", "2021-11-18", {
      date: "2026-05-17",
      description: "Conference hallway",
    }),
    person("marcus", "Marcus Bell", "2022-02-03", { date: "2026-03-21" }),
    person(
      "suri",
      "Suri Kapoor",
      "2023-06-27",
      { date: "2026-05-31", description: "Docs sprint" },
      "Rewrote the getting-started guide in a weekend.",
    ),
    person("eli", "Eli Ostrom", "2023-06-27", { date: "2026-05-08" }),
    person("nadia", "Nadia Roux", "2024-01-30", {
      date: "2026-04-11",
      description: "Reviewed my RFC",
    }),

    person(
      "camille",
      "Camille Perrot",
      "2021-09-06",
      { date: "2026-05-27", description: "Lunch at the usual place" },
      "Desk neighbour for two years.",
    ),
    person("yannick", "Yannick Baume", "2021-09-06", { date: "2026-02-28" }),
    person("astrid", "Astrid Lund", "2022-01-17", {
      date: "2026-05-04",
      description: "Sent a postcard",
    }),
    person("hugo", "Hugo Da Silva", "2022-01-17", { date: "2026-03-15" }),
    person("mei", "Mei Ling Chow", "2022-03-02", {
      date: "2026-05-20",
      description: "Still practising with me",
    }),

    person(
      "owen",
      "Owen Trask",
      "2015-10-08",
      { date: "2026-04-02", description: "Reunion drinks" },
      "Rowed bow side for four years.",
    ),
    person("bea", "Bea Coyle", "2015-10-08", { date: "2026-01-19" }),
    person("raf", "Raf Duarte", "2016-02-20", {
      date: "2026-05-15",
      description: "Sent his new paper",
    }),
    person(
      "indra",
      "Indra Sethi",
      "2016-09-12",
      { date: "2026-05-22", description: "Talked through the layout problem" },
      "Where the balloon-tree idea came from.",
    ),
    person("val", "Val Osei", "2017-01-25", { date: "2025-11-30" }),
  ],

  links: [
    // ── Nesting ──
    link("running", "riverside-runners"),
    link("running", "dawn-patrol"),
    link("running", "trail-collective"),
    link("family", "cousins"),
    link("open-source", "astro-contributors"),
    link("astro-contributors", "docs-wg"),
    link("paris", "coworking"),
    link("paris", "french-class"),
    link("university", "rowing-team"),
    link("university", "thesis-lab"),

    // ── Membership (deepest tag wins as the home disc) ──
    link("mira", "running"),
    link("dan", "running"),
    link("priya", "running"),
    link("hal", "running"),
    link("juno", "riverside-runners"),
    link("kit", "riverside-runners"),
    link("noor", "riverside-runners"),
    link("mira", "riverside-runners"),
    link("tess", "dawn-patrol"),
    link("olek", "dawn-patrol"),
    link("priya", "trail-collective"),
    link("hal", "trail-collective"),

    link("rosa", "family"),
    link("gil", "family"),
    link("ana", "cousins"),
    link("bruno", "cousins"),

    link("ivo", "open-source"),
    link("faye", "open-source"),
    link("marcus", "astro-contributors"),
    link("ivo", "astro-contributors"),
    link("suri", "docs-wg"),
    link("eli", "docs-wg"),
    link("nadia", "docs-wg"),

    link("camille", "coworking"),
    link("yannick", "coworking"),
    link("astrid", "french-class"),
    link("hugo", "french-class"),
    link("mei", "french-class"),
    link("camille", "paris"),

    link("owen", "rowing-team"),
    link("bea", "rowing-team"),
    link("val", "rowing-team"),
    link("raf", "thesis-lab"),
    link("indra", "thesis-lab"),

    // ── Relationships that cut across the map ──
    link("priya", "camille", "Shared a flat in Paris"),
    link("ivo", "indra", "Co-authored the layout paper"),
    link("suri", "faye", "Met at a docs sprint"),
    link("owen", "raf", "Same college, different years"),
    link("tess", "juno", "Drove to the marathon together"),
    link("astrid", "mei", "Study partners"),
    link("rosa", "ana", "Sisters"),
    link("nadia", "marcus", "Review each other's PRs"),
  ],
};
