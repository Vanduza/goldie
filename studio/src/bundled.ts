import frameBlue from "../../assets/17-pro-blue.png";
import frameOrange from "../../assets/17-pro-orange.png";
import frameSilver from "../../assets/17-pro-silver.png";
import dmMono400 from "../../assets/fonts/DMMono-400.ttf?url";
import dmMono500 from "../../assets/fonts/DMMono-500.ttf?url";
import dmSans400 from "../../assets/fonts/DMSans-400.ttf?url";
import dmSans700 from "../../assets/fonts/DMSans-700.ttf?url";
import lato400 from "../../assets/fonts/Lato-400.ttf?url";
import lato700 from "../../assets/fonts/Lato-700.ttf?url";
import merriweather400 from "../../assets/fonts/Merriweather-400.ttf?url";
import merriweather700 from "../../assets/fonts/Merriweather-700.ttf?url";
import montserrat400 from "../../assets/fonts/Montserrat-400.ttf?url";
import montserrat700 from "../../assets/fonts/Montserrat-700.ttf?url";
import notoSansSc400 from "../../assets/fonts/NotoSansSC-400.otf?url";
import notoSansSc700 from "../../assets/fonts/NotoSansSC-700.otf?url";
import pixelFrame from "../../assets/pixel-10-pro.webp";
import { ANDROID_FRAME } from "../../src/frame.ts";
import { LAYOUTS, TEMPLATES } from "../../src/layouts.ts";
import { DEVICES } from "../../src/specs.ts";
import type { BundledFont, StoreManifest } from "./manifest";

/** Bezel art bundled in goldie's assets/, keyed by variant or android device. */
export const FRAME_URLS: Record<string, string> = {
  "17-pro-silver": frameSilver,
  "17-pro-blue": frameBlue,
  "17-pro-orange": frameOrange,
  "pixel-10-pro": pixelFrame,
};

const FRAME_VARIANTS = ["17-pro-silver", "17-pro-blue", "17-pro-orange"] as const;

const FONTS: BundledFont[] = [
  {
    key: "merriweather",
    family: "Merriweather",
    fallback: "Georgia, serif",
    faces: [
      { weight: 400, url: merriweather400 },
      { weight: 700, url: merriweather700 },
    ],
  },
  {
    key: "dm-mono",
    family: "DM Mono",
    fallback: "ui-monospace, Menlo, monospace",
    faces: [
      { weight: 400, url: dmMono400 },
      { weight: 500, url: dmMono500 },
    ],
  },
  {
    key: "lato",
    family: "Lato",
    fallback: "system-ui, sans-serif",
    faces: [
      { weight: 400, url: lato400 },
      { weight: 700, url: lato700 },
    ],
  },
  {
    key: "dm-sans",
    family: "DM Sans",
    fallback: "system-ui, sans-serif",
    faces: [
      { weight: 400, url: dmSans400 },
      { weight: 700, url: dmSans700 },
    ],
  },
  {
    key: "montserrat",
    family: "Montserrat",
    fallback: "system-ui, sans-serif",
    faces: [
      { weight: 400, url: montserrat400 },
      { weight: 700, url: montserrat700 },
    ],
  },
  {
    key: "noto-sans-sc",
    family: "Noto Sans SC",
    fallback: '"PingFang SC", "Microsoft YaHei", sans-serif',
    faces: [
      { weight: 400, url: notoSansSc400 },
      { weight: 700, url: notoSansSc700 },
    ],
  },
];

const DEFAULT_LOCALE = "en";

/**
 * A self-contained store.json stand-in so the studio runs from index.html
 * with no goldie config, captures, or `out/web`.
 */
export function standaloneManifest(): StoreManifest {
  return {
    standalone: true,
    generatedAt: new Date().toISOString(),
    app: {
      name: "Goldie Studio",
      subtitle: { [DEFAULT_LOCALE]: "" },
      developer: "",
      category: "Productivity",
      rating: 5,
      ratingCount: "",
      ageRating: "4+",
      price: "Free",
      description: { [DEFAULT_LOCALE]: "" },
    },
    devices: (Object.keys(DEVICES) as Array<keyof typeof DEVICES>).map((key) => {
      const spec = DEVICES[key];
      return {
        key,
        label: spec.label,
        platform: spec.platform,
        simulatorName: spec.simulatorName ?? null,
        screenshot: spec.screenshot,
        preview: spec.preview,
        frame:
          spec.platform === "android"
            ? { url: FRAME_URLS["pixel-10-pro"]!, geom: ANDROID_FRAME.geom }
            : null,
      };
    }),
    locales: [DEFAULT_LOCALE],
    design: {
      theme: {
        background: "linear-gradient(160deg, #E8F1FF 0%, #F7FAFF 55%, #FFFFFF 100%)",
        headlineColor: "#0E1B2A",
        subheadColor: "#5A6A7D",
        fontFamily: '-apple-system, "SF Pro Display", system-ui, sans-serif',
        copyHeightRatio: 0.24,
        deviceWidthRatio: 0.84,
      },
      frameVariant: "17-pro-blue",
      frameVariants: [...FRAME_VARIANTS],
      customFrameUrl: null,
      fonts: FONTS,
      layouts: Object.values(LAYOUTS).map(({ key, label, description, span }) => ({
        key,
        label,
        description,
        span,
      })),
      templates: Object.values(TEMPLATES),
      template: null,
      layout: "classic",
      screenOnly: false,
      decorations: [],
      scenes: [],
      preview: null,
      captures: Object.fromEntries(
        Object.keys(DEVICES).map((key) => [key, { screenshots: [], clips: null }]),
      ),
    },
  };
}

/** Bezel url for a picker slug, falling back to a goldie-served frames/ path. */
export function frameSrc(variant: string): string {
  return FRAME_URLS[variant] ?? `frames/${variant}.png`;
}
