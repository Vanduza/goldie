import { toBlob } from "html-to-image";
import JSZip from "jszip";
import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { FRAME } from "../../../src/frame.ts";
import { isTemplateKey, type LayoutKey, resolveScenes } from "../../../src/layouts.ts";
import { CHECKERBOARD, TRANSPARENT } from "../components/DesignPanel";
import { backgroundLuminance, ScreenshotScene } from "../components/Strip";
import type {
  BundledFont,
  Design,
  DesignScene,
  DeviceCaptures,
  DeviceEntry,
  SceneCopy,
} from "../manifest";

export type BrowserExportInput = {
  design: Design;
  scenes: DesignScene[];
  captures: DeviceCaptures;
  spec: DeviceEntry;
  locale: string;
  background: string;
  frameUrl: string;
  fontFamily: string;
  copy: Record<string, SceneCopy>;
  order: string[];
  template: string | string[];
  layout: string;
  screenOnly: boolean;
  sceneLayouts: Record<string, string>;
};

/**
 * Composite each screenshot at spec pixels in the browser and download a zip.
 * Used when there is no goldie CLI (standalone index.html) or when captures
 * were uploaded locally and never written to disk.
 */
export async function exportScreenshotsInBrowser(input: BrowserExportInput): Promise<void> {
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  // Keep the node in the layout viewport. Off-canvas `left:-100000px` and
  // `opacity:0` both make html-to-image clone a blank or zero-size tree.
  host.style.cssText =
    "position:fixed;left:0;top:0;transform:translate(-100%,-100%);pointer-events:none;z-index:-1;";
  document.body.append(host);
  const root = createRoot(host);
  try {
    const tiles = buildTiles(input);
    flushSync(() => {
      root.render(
        <div>
          {tiles.map((tile) => (
            <div
              key={tile.filename}
              data-export-tile={tile.filename}
              style={{
                position: "relative",
                width: tile.width,
                height: tile.height,
                overflow: "hidden",
              }}
            >
              {tile.node}
            </div>
          ))}
        </div>,
      );
    });
    await document.fonts.ready;
    await inlineImages(host);

    const fontEmbedCSS = await embedSelectedFont(input.design.fonts, input.fontFamily);

    const zip = new JSZip();
    const nodes = [...host.querySelectorAll<HTMLElement>("[data-export-tile]")];
    if (nodes.length === 0) throw new Error("Nothing to export.");
    for (const node of nodes) {
      const name = node.dataset.exportTile!;
      const width = Number.parseInt(node.style.width, 10);
      const height = Number.parseInt(node.style.height, 10);
      let blob: Blob | null;
      try {
        blob = await toBlob(node, {
          width,
          height,
          pixelRatio: 1,
          cacheBust: false,
          skipFonts: true,
          fontEmbedCSS,
          style: { transform: "none" },
          imagePlaceholder: transparentPixel(),
          onImageErrorHandler: () => undefined,
        });
      } catch (err) {
        throw new Error(`Failed to render ${name}: ${describeExportError(err)}`);
      }
      if (!blob) throw new Error(`Failed to render ${name}.`);
      zip.file(name, blob);
    }
    const zipBlob = await zip.generateAsync({ type: "blob" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(zipBlob);
    a.download = "screenshots.zip";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  } finally {
    root.unmount();
    host.remove();
  }
}

export function describeExportError(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof Event !== "undefined" && err instanceof Event) {
    const el = err.target;
    if (el instanceof HTMLImageElement) {
      const src = el.currentSrc || el.src;
      return src ? `Failed to load image (${src.slice(0, 120)})` : "Failed to load an image.";
    }
    return "A resource failed to load while rendering the screenshot.";
  }
  return String(err);
}

function buildTiles(input: BrowserExportInput) {
  const {
    design,
    captures,
    spec,
    locale,
    background,
    frameUrl,
    fontFamily,
    copy,
    order,
    template,
    layout,
    screenOnly,
    sceneLayouts,
  } = input;
  const scenes =
    order.length > 0
      ? [...input.scenes].sort((a, b) => rankOf(order, a.id) - rankOf(order, b.id))
      : input.scenes;
  const resolved = resolveScenes(scenes, {
    template: Array.isArray(template)
      ? (template as LayoutKey[])
      : isTemplateKey(template)
        ? template
        : undefined,
    layout,
    sceneLayouts,
  });
  const bgLum = backgroundLuminance(background);
  const dark = bgLum !== null && bgLum < 0.5;
  const light = bgLum !== null && bgLum >= 0.5;
  const lightColor = (c: string) => (backgroundLuminance(c) ?? 0) > 0.5;
  const headlineColor = dark
    ? "#FFFFFF"
    : light && lightColor(design.theme.headlineColor)
      ? "#0E1B2A"
      : design.theme.headlineColor;
  const subheadColor = dark
    ? "#D9E1EA"
    : light && lightColor(design.theme.subheadColor)
      ? "#5A6A7D"
      : design.theme.subheadColor;
  const deviceFrameUrl = spec.frame?.url ?? frameUrl;
  const geom = spec.frame?.geom ?? (spec.platform === "ios" ? FRAME : undefined);
  // Noto Sans SC is ~8MB per face. Embedding it into the SVG html-to-image
  // builds makes the data URL fail to load (`img.onerror` → Event). Keep a
  // system CJK fallback instead; the on-screen preview can still use Noto.
  const exportFont = stripNoto(fontFamily);

  const tiles: Array<{ filename: string; width: number; height: number; node: ReactNode }> = [];
  let slot = 0;
  for (const scene of scenes) {
    const { layout: specLayout, secondScene } = resolved.find((r) => r.scene.id === scene.id)!;
    const capture = captures.screenshots.find((s) => s.sceneId === scene.id);
    const second = secondScene
      ? captures.screenshots.find((s) => s.sceneId === secondScene)
      : undefined;
    for (let slice = 0; slice < specLayout.span; slice++) {
      const suffix = specLayout.span > 1 ? `-${slice + 1}` : "";
      const filename = `${String(slot + 1).padStart(2, "0")}-${scene.id}${suffix}.png`;
      tiles.push({
        filename,
        width: spec.screenshot.width,
        height: spec.screenshot.height,
        node: (
          <ScreenshotScene
            spec={specLayout}
            slice={slice}
            tile={spec.screenshot}
            theme={design.theme}
            screenOnly={screenOnly}
            background={background === TRANSPARENT ? CHECKERBOARD : background}
            frameUrl={deviceFrameUrl}
            geom={geom}
            fontFamily={exportFont}
            headline={copy[scene.id]?.headline?.[locale] ?? scene.headline[locale] ?? ""}
            subhead={copy[scene.id]?.subhead?.[locale] ?? scene.subhead?.[locale]}
            headlineColor={headlineColor}
            subheadColor={subheadColor}
            captureUrl={capture?.url ?? ""}
            secondCaptureUrl={second?.url}
            secondSceneId={secondScene}
            decorations={[...design.decorations, ...(scene.decorations ?? [])]}
            locale={locale}
            measure="px"
          />
        ),
      });
      slot += 1;
    }
  }
  return tiles;
}

function rankOf(order: string[], id: string): number {
  const i = order.indexOf(id);
  return i === -1 ? Number.POSITIVE_INFINITY : i;
}

function stripNoto(fontFamily: string): string {
  const stack = fontFamily
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part && !/noto sans sc/i.test(part));
  const hasCjk = stack.some((part) => /pingfang|yahei|hiragino/i.test(part));
  if (!hasCjk) stack.push('"PingFang SC"', '"Microsoft YaHei"', "sans-serif");
  return stack.join(", ");
}

async function inlineImages(root: ParentNode): Promise<void> {
  const images = [...root.querySelectorAll("img")];
  await Promise.all(
    images.map(async (img) => {
      const src = img.currentSrc || img.src;
      if (!src || src.startsWith("data:")) {
        await waitForImage(img);
        return;
      }
      try {
        img.src = await urlToDataUrl(src);
        await waitForImage(img);
      } catch {
        await waitForImage(img);
      }
    }),
  );
}

function waitForImage(img: HTMLImageElement): Promise<void> {
  if (img.complete && img.naturalWidth > 0) return Promise.resolve();
  return new Promise((done) => {
    img.addEventListener("load", () => done(), { once: true });
    img.addEventListener("error", () => done(), { once: true });
  });
}

async function urlToDataUrl(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url}`);
  const blob = await res.blob();
  return blobToDataUrl(blob);
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Failed to read image data."));
    reader.readAsDataURL(blob);
  });
}

async function embedSelectedFont(fonts: BundledFont[], fontFamily: string): Promise<string> {
  const selected = fonts.find(
    (font) => font.key !== "noto-sans-sc" && fontFamily.includes(font.family),
  );
  if (!selected) return "";
  const rules: string[] = [];
  for (const face of selected.faces) {
    try {
      const dataUrl = await urlToDataUrl(face.url);
      const format = /\.otf(\?|$)/i.test(face.url) ? "opentype" : "truetype";
      rules.push(
        `@font-face{font-family:"${selected.family}";font-weight:${face.weight};font-style:normal;src:url("${dataUrl}") format("${format}")}`,
      );
    } catch {
      // Fall back to whatever the browser already has for this family.
    }
  }
  return rules.join("\n");
}

function transparentPixel(): string {
  return "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";
}
