// Component map passed to <Content components={mdxComponents} />.
// Element remaps (heading shift, links, images) + custom MDX components.
// Heavy interactive components are temporarily mapped to Placeholder; they get
// real Svelte islands in Phases 3–4.
import H2 from "@/components/mdx/H2.astro";
import H3 from "@/components/mdx/H3.astro";
import H4 from "@/components/mdx/H4.astro";
import H5 from "@/components/mdx/H5.astro";
import H6 from "@/components/mdx/H6.astro";
import Link from "@/components/mdx/Link.astro";
import Img from "@/components/mdx/Img.astro";
import CollapsibleSection from "@/components/mdx/CollapsibleSection.astro";
import Dropdown from "@/components/mdx/Dropdown.astro";
import ImageGallery from "@/components/mdx/ImageGallery.astro";
import StateDesyncDemo from "@/components/islands/StateDesyncDemo.astro";
import BarChart from "@/components/islands/BarChart.astro";
import EvalDataTable from "@/components/islands/EvalDataTable.astro";
import ErrorDistributionChart from "@/components/islands/ErrorDistributionChart.astro";
import MedianByPromptChart from "@/components/islands/MedianByPromptChart.astro";
import AccuracyByPromptChart from "@/components/islands/AccuracyByPromptChart.astro";
import MedianMeanChart from "@/components/islands/MedianMeanChart.astro";
import ConfidenceErrorChart from "@/components/islands/ConfidenceErrorChart.astro";
import FavoritePodcasts from "@/components/islands/FavoritePodcasts.astro";
import FavoritePlaces from "@/components/islands/FavoritePlaces.astro";
import BikeParkingMap from "@/components/islands/BikeParkingMap.astro";
import PrinterMap from "@/components/islands/PrinterMap.astro";
import HorizonTimeConverter from "@/components/islands/HorizonTimeConverter.astro";

export const mdxComponents = {
  // Shift heading levels down one (the page already renders the post title h1).
  h1: H2,
  h2: H3,
  h3: H4,
  h4: H5,
  h5: H6,
  a: Link,
  img: Img,

  // Real, JS-free components.
  CollapsibleSection,
  Dropdown,
  ImageGallery,

  BarChart,
  EvalDataTable,
  StateDesyncDemo,
  ErrorDistributionChart,
  MedianByPromptChart,
  AccuracyByPromptChart,
  MedianMeanChart,
  ConfidenceErrorChart,

  FavoritePodcasts,
  FavoritePlaces,
  BikeParkingMap,
  PrinterMap,
  HorizonTimeConverter,
};
