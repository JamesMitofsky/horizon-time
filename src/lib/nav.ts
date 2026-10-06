// The type is imported from one of the icons rather than from Astro's own
// internals: a default-imported `.astro` file is already typed as the component
// factory, so `typeof AcornIcon` names that shape without reaching into
// `astro/runtime/server`, which is an unstable path. Any icon would do; this one
// is arbitrary.
import TreeIcon from "@/components/icons/TreeIcon.astro";
import AcornIcon from "@/components/icons/AcornIcon.astro";
import GardenIcon from "@/components/icons/GardenIcon.astro";
import PlaygroundIcon from "@/components/icons/PlaygroundIcon.astro";
import MeIcon from "@/components/icons/MeIcon.astro";

export interface MenuItem {
  /** Rendered next to the icon, and so already the link's accessible name —
   *  which is why the nav sets no `aria-label`. */
  name: string;
  href: string;
  /**
   * Renders beside `name` rather than instead of it. Optional so an item can be
   * added before its artwork exists — it then shows as a bare label, and the
   * mobile panel still reserves the glyph's box to keep the labels aligned.
   */
  icon?: typeof AcornIcon;
  /**
   * Height classes replacing the row's default for this item only — optical
   * compensation, not layout. Every icon is normalised to one intrinsic height
   * and sized by height in CSS, which matches them geometrically but not always
   * by eye: a tall narrow drawing covers far less area than a broad one at the
   * same height, and reads smaller for it.
   */
  iconClass?: string;
}

// The list lives here rather than in Header.astro so that the nav's shape is
// data the rest of the site can read, not markup it would have to parse.
// Header.astro and MobileNav.astro are its readers today.
export const menuItems: MenuItem[] = [
  { name: "Oaks", href: "/posts", icon: TreeIcon },
  { name: "Acorns", href: "/drafts", icon: AcornIcon },
  {
    name: "Garden",
    href: "/stuff",
    icon: GardenIcon,
    // The rose is the narrowest glyph in the row at 0.44 as wide as it is
    // tall, so at the shared height it covers roughly half the area of the
    // tree beside it. Given back the difference in height.
    iconClass: "h-[0.95rem] lg:h-[1.1rem]",
  },
  { name: "Playground", href: "/playground", icon: PlaygroundIcon },
  { name: "Me", href: "/", icon: MeIcon },
];
