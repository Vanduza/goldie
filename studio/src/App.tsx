import { type LucideIcon, SmartphoneIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { frameSrc } from "./bundled";
import { EmptyState } from "./components/EmptyState";
import { UploadDropzone } from "./components/ScreenshotsPanel";
import { Sidebar } from "./components/Sidebar";
import { Strip } from "./components/Strip";
import { deleteSceneCaptures, loadAllCaptures, putCapture } from "./lib/captureStore";
import { exportScreenshotsInBrowser } from "./lib/exportScreenshots";
import { MAX_SCREENSHOTS } from "./lib/limits";
import { useHistory } from "./lib/useHistory";
import {
  type BundledFont,
  type Design,
  type DesignScene,
  loadDesign,
  loadManifest,
  ManifestError,
  type SavedDesign,
  type SceneCopy,
  type StoreManifest,
  saveDesign,
} from "./manifest";

/** Sentinel for the config's own layout sequence, which the studio can show but not edit. */
export const CUSTOM_TEMPLATE = "__custom__";

export type Platform = "ios" | "android";

/**
 * Shown when a store's tab is selected but its device is not in the config.
 * The chip holds the ask to hand a coding agent, which knows the config
 * changes and capture steps from the goldie skill.
 */
const ENABLE_PLATFORM: Record<
  Platform,
  { icon: LucideIcon; title: string; body: string; command: string }
> = {
  ios: {
    icon: SmartphoneIcon,
    title: "No App Store screenshots yet",
    body: "Ask your coding agent to set them up:",
    command: "create App Store screenshots using goldie",
  },
  android: {
    icon: SmartphoneIcon,
    title: "No Google Play screenshots yet",
    body: "Ask your coding agent to set them up:",
    command: "create Google Play screenshots using goldie",
  },
};

/** How long the design must sit still before it is written to disk. */
const SAVE_DEBOUNCE_MS = 500;

export function App() {
  const [loaded, setLoaded] = useState<{ manifest: StoreManifest; design: SavedDesign } | null>(
    null,
  );
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    Promise.all([loadManifest(), loadDesign()])
      .then(([manifest, design]) => setLoaded({ manifest, design }))
      .catch((e: Error) => setError(e));
  }, []);

  if (error)
    return (
      <EmptyState
        icon={TriangleAlertIcon}
        title="The studio could not load"
        body={error.message}
        command={error instanceof ManifestError ? error.command : undefined}
      />
    );
  if (!loaded) return null;
  return <Loaded manifest={loaded.manifest} saved={loaded.design} />;
}

/**
 * All design state lives here as plain React state: the strip composites the
 * scenes in the browser, so a background or frame change repaints instantly.
 * The CLI only runs when the sidebar's Export button asks for the final files.
 *
 * Two things survive a reload. The design choices (background, frame, font,
 * layout and screen-only mode, per-scene layout overrides, copy edited in the
 * lightbox, the order tiles were dragged into)
 * are written to goldie.design.json next to the config, debounced, so the
 * CLI picks them up too. The view choices (platform, device, locale, dark) only matter
 * here and live in localStorage under the app's name. Either falls back to
 * the config when a stored value no longer applies (a device or frame
 * variant removed from the config, for instance).
 */
function Loaded({ manifest, saved }: { manifest: StoreManifest; saved: SavedDesign }) {
  const design = manifest.design;
  const view = loadView(manifest.app.name);
  // Both store tabs render even when only one platform is configured, so the
  // platform is view state of its own: an unconfigured tab has no device key
  // to derive it from.
  const initialPlatform: Platform =
    view.platform === "ios" || view.platform === "android"
      ? view.platform
      : (manifest.devices.find((d) => d.key === view.device)?.platform ??
        manifest.devices[0]?.platform ??
        "ios");
  const [platform, setPlatform] = useState(initialPlatform);
  const [device, setDevice] = useState(() => {
    const devices = manifest.devices.filter((d) => d.platform === initialPlatform);
    return devices.some((d) => d.key === view.device)
      ? (view.device as string)
      : (devices[0]?.key ?? manifest.devices[0]?.key ?? "");
  });
  const selectPlatform = (p: Platform) => {
    setPlatform(p);
    const devices = manifest.devices.filter((d) => d.platform === p);
    if (devices.length > 0 && !devices.some((d) => d.key === device)) setDevice(devices[0]!.key);
  };
  const [locale, setLocale] = useState(
    view.locale && manifest.locales.includes(view.locale)
      ? view.locale
      : (manifest.locales[0] ?? ""),
  );
  const [dark, setDark] = useState(
    new URLSearchParams(window.location.search).get("dark") === "1" || view.dark === true,
  );
  const knownLayout = (key: string | undefined) =>
    key && design.layouts.some((l) => l.key === key) ? key : undefined;
  const startingScenes = initialScenes(design, saved);
  const { state, set } = useHistory<DesignState>(() => ({
    background: saved.background ?? design.theme.background,
    frame:
      saved.frame && design.frameVariants.includes(saved.frame)
        ? saved.frame
        : (design.frameVariant ?? ""),
    fontFamily: saved.fontFamily ?? design.theme.fontFamily,
    copy: saved.copy ?? {},
    layout: knownLayout(saved.layout) ?? design.layout,
    template: initialTemplate(design, saved),
    screenOnly: saved.screenOnly ?? design.screenOnly,
    sceneLayouts: initialSceneLayouts(startingScenes, saved, knownLayout),
    order: initialOrder(startingScenes, saved),
    scenes: startingScenes,
  }));
  const {
    background,
    frame,
    fontFamily,
    copy,
    layout,
    template,
    screenOnly,
    sceneLayouts,
    order,
    scenes,
  } = state;
  // Each setter names its field so a burst of edits to one control (a drag
  // on the gradient picker) collapses into a single undo step.
  const field =
    <K extends keyof DesignState>(key: K) =>
    (value: DesignState[K]) =>
      set(key, (prev) => ({ ...prev, [key]: value }));
  const setBackground = field("background");
  const setFrame = field("frame");
  const setFontFamily = field("fontFamily");
  const setLayout = field("layout");
  // Picking a template replaces the strip's layout sequence, so any per-scene
  // overrides made against the previous one are dropped with it.
  const setTemplate = (value: string) =>
    set("template", (prev) => ({ ...prev, template: value, sceneLayouts: {} }));
  const setScreenOnly = field("screenOnly");
  const setOrder = field("order");
  // Per-scene layout overrides; a scene absent there follows the default above.
  const setSceneLayout = (sceneId: string, key: string | undefined) =>
    set("sceneLayouts", (prev) => {
      const next = { ...prev.sceneLayouts };
      if (key) next[sceneId] = key;
      else delete next[sceneId];
      return { ...prev, sceneLayouts: next };
    });
  const setSceneCopy = (sceneId: string, fieldName: "headline" | "subhead", text: string) =>
    set(`copy:${sceneId}:${fieldName}`, (prev) => ({
      ...prev,
      copy: {
        ...prev.copy,
        [sceneId]: {
          ...prev.copy[sceneId],
          [fieldName]: { ...prev.copy[sceneId]?.[fieldName], [locale]: text },
        },
      },
    }));
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(
    () => startingScenes[0]?.id ?? null,
  );
  const [uploads, setUploads] = useState<Record<string, Record<string, string>>>({});
  useEffect(() => {
    loadAllCaptures().then(setUploads);
  }, []);

  const captureUrl = (deviceKey: string, sceneId: string) =>
    uploads[deviceKey]?.[sceneId] ??
    design.captures[deviceKey]?.screenshots.find((s) => s.sceneId === sceneId)?.url;

  const addScreenshots = async (files: File[]) => {
    const vacancies = scenes.filter((s) => !captureUrl(device, s.id)).map((s) => s.id);
    const room = Math.max(0, MAX_SCREENSHOTS - scenes.length);
    const fill = files.slice(0, vacancies.length);
    const created = files.slice(vacancies.length, vacancies.length + room);
    const urls: Record<string, string> = {};
    const added: DesignScene[] = [];
    for (let i = 0; i < fill.length; i++) {
      const id = vacancies[i]!;
      urls[id] = await putCapture(device, id, fill[i]!);
    }
    const known = [...scenes];
    for (const file of created) {
      const id = nextSceneId(known);
      known.push({ id, headline: { [locale]: "" } });
      added.push({ id, headline: { [locale]: "" } });
      urls[id] = await putCapture(device, id, file);
    }
    if (Object.keys(urls).length === 0) return;
    setUploads((prev) => ({ ...prev, [device]: { ...prev[device], ...urls } }));
    if (added.length > 0) {
      set("scenes", (prev) => {
        const ids = [
          ...(prev.order.length > 0 ? prev.order : prev.scenes.map((s) => s.id)),
          ...added.map((s) => s.id),
        ];
        return { ...prev, scenes: [...prev.scenes, ...added], order: ids };
      });
    }
    setSelectedSceneId(added[0]?.id ?? (fill.length > 0 ? vacancies[0]! : selectedSceneId));
  };

  const replaceScreenshot = async (sceneId: string, file: File) => {
    const url = await putCapture(device, sceneId, file);
    setUploads((prev) => ({ ...prev, [device]: { ...prev[device], [sceneId]: url } }));
    setSelectedSceneId(sceneId);
  };

  const removeScene = async (sceneId: string) => {
    await deleteSceneCaptures(sceneId);
    setUploads((prev) => {
      const next: Record<string, Record<string, string>> = {};
      for (const [dev, shots] of Object.entries(prev)) {
        const rest = { ...shots };
        delete rest[sceneId];
        next[dev] = rest;
      }
      return next;
    });
    set("scenes", (prev) => {
      const nextCopy = { ...prev.copy };
      delete nextCopy[sceneId];
      const nextLayouts = { ...prev.sceneLayouts };
      delete nextLayouts[sceneId];
      return {
        ...prev,
        scenes: prev.scenes.filter((s) => s.id !== sceneId),
        copy: nextCopy,
        sceneLayouts: nextLayouts,
        order: prev.order.filter((id) => id !== sceneId),
      };
    });
    setSelectedSceneId((id) => (id === sceneId ? null : id));
  };

  useEffect(() => {
    storeView(manifest.app.name, { platform, device, locale, dark });
  }, [manifest.app.name, platform, device, locale, dark]);

  // Write the design to disk once it has sat still for a moment; a drag on
  // the gradient picker fires many changes a second. Skips the initial mount
  // so opening the studio never creates the file by itself. An empty frame
  // means the config's custom bezel art, which has nothing to save.
  const [saveError, setSaveError] = useState<string | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    const timer = setTimeout(() => {
      saveDesign({
        background,
        frame: frame || undefined,
        fontFamily,
        copy: Object.keys(copy).length > 0 ? copy : undefined,
        order: order.length > 0 ? order : undefined,
        template: template === CUSTOM_TEMPLATE ? undefined : template,
        layout,
        screenOnly,
        sceneLayouts: Object.keys(sceneLayouts).length > 0 ? sceneLayouts : undefined,
        sceneIds: scenes.map((s) => s.id),
      }).then(
        () => setSaveError(null),
        (e: Error) => setSaveError(e.message),
      );
    }, SAVE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [
    background,
    frame,
    fontFamily,
    copy,
    order,
    template,
    layout,
    screenOnly,
    sceneLayouts,
    scenes,
  ]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  // The bundled typefaces' @font-face rules, declared once in <head>.
  useEffect(() => {
    const style = document.createElement("style");
    style.textContent = fontFaces(design.fonts);
    document.head.append(style);
    return () => style.remove();
  }, [design.fonts]);

  // The exporter appends the bundled CJK typeface as a per-glyph fallback, so
  // the preview does the same; otherwise the browser would silently substitute
  // a system font for characters the chosen stack cannot draw. Only the bare
  // stack is saved to goldie.design.json.
  const cjk = design.fonts.find((f) => f.key === "noto-sans-sc");
  const previewFontFamily =
    cjk && !fontFamily.includes(cjk.family) ? `${fontFamily}, "${cjk.family}"` : fontFamily;

  const platformDevices = manifest.devices.filter((d) => d.platform === platform);
  const spec = platformDevices.find((d) => d.key === device) ?? platformDevices[0];
  const uploaded = spec ? (uploads[spec.key] ?? {}) : {};
  const fromDisk = spec ? design.captures[spec.key] : undefined;
  const captures = spec
    ? {
        screenshots: scenes.map((s) => ({
          sceneId: s.id,
          url: uploaded[s.id] ?? fromDisk?.screenshots.find((c) => c.sceneId === s.id)?.url ?? "",
        })),
        clips: fromDisk?.clips ?? null,
      }
    : undefined;
  const frameUrl = frame
    ? frameSrc(frame)
    : design.customFrameUrl
      ? design.customFrameUrl
      : frameSrc(design.frameVariants[0] ?? "17-pro-blue");
  const hasUploads = Object.values(uploads).some((m) => Object.keys(m).length > 0);
  const localOnly = Boolean(manifest.standalone) || hasUploads;

  return (
    <div className="flex h-full bg-stage p-3 text-foreground">
      <Sidebar
        manifest={manifest}
        platform={platform}
        device={device}
        locale={locale}
        dark={dark}
        onPlatform={selectPlatform}
        onDevice={setDevice}
        onLocale={setLocale}
        onDark={setDark}
        background={background}
        frame={frame}
        fontFamily={fontFamily}
        template={template}
        layout={layout}
        screenOnly={screenOnly}
        onBackground={setBackground}
        onFrame={setFrame}
        onFontFamily={setFontFamily}
        onTemplate={setTemplate}
        onLayout={setLayout}
        onScreenOnly={setScreenOnly}
        scenes={scenes}
        localeCopy={copy}
        captures={captures?.screenshots ?? []}
        selectedSceneId={selectedSceneId}
        onSelectScene={setSelectedSceneId}
        onAddScreenshots={(files) => void addScreenshots(files)}
        onReplaceScreenshot={(id, file) => void replaceScreenshot(id, file)}
        onRemoveScene={(id) => void removeScene(id)}
        onSceneCopy={setSceneCopy}
        localOnly={localOnly}
        onLocalExport={
          spec && captures
            ? () =>
                exportScreenshotsInBrowser({
                  design,
                  scenes,
                  captures,
                  spec,
                  locale,
                  background,
                  frameUrl,
                  fontFamily: previewFontFamily,
                  copy,
                  order,
                  template:
                    template === CUSTOM_TEMPLATE && Array.isArray(design.template)
                      ? design.template
                      : template,
                  layout,
                  screenOnly,
                  sceneLayouts,
                })
            : undefined
        }
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <main className="relative grid flex-1 place-items-center overflow-auto p-10">
          {spec && scenes.length > 0 && captures ? (
            <div className="w-full max-w-[1400px]">
              <Strip
                design={design}
                scenes={scenes}
                captures={captures}
                spec={spec}
                locale={locale}
                background={background}
                frameUrl={frameUrl}
                fontFamily={previewFontFamily}
                copy={copy}
                onCopy={setSceneCopy}
                order={order}
                onReorder={setOrder}
                template={
                  template === CUSTOM_TEMPLATE && Array.isArray(design.template)
                    ? design.template
                    : template
                }
                layout={layout}
                screenOnly={screenOnly}
                sceneLayouts={sceneLayouts}
                onSceneLayout={setSceneLayout}
              />
            </div>
          ) : spec ? (
            <div className="w-full max-w-md">
              <UploadDropzone onFiles={(files) => void addScreenshots(files)} />
            </div>
          ) : (
            <EmptyState {...ENABLE_PLATFORM[platform]} />
          )}
        </main>
      </div>

      {saveError ? <Toast message={`Could not save design: ${saveError}`} /> : null}
    </div>
  );
}

/** Everything the undo stack tracks: the design choices saved to goldie.design.json. */
type DesignState = {
  background: string;
  frame: string;
  fontFamily: string;
  copy: Record<string, SceneCopy>;
  layout: string;
  /** A built-in template key, "" for none, or CUSTOM_TEMPLATE for the config's own sequence. */
  template: string;
  screenOnly: boolean;
  /** Per-scene layout overrides; a scene absent here follows `layout`. */
  sceneLayouts: Record<string, string>;
  /** Screenshot scene ids as arranged by dragging tiles; empty means the config's order. */
  order: string[];
  scenes: DesignScene[];
};

function initialTemplate(design: Design, saved: SavedDesign): string {
  if (saved.template !== undefined && design.templates.some((t) => t.key === saved.template))
    return saved.template;
  if (saved.template === "") return "";
  if (Array.isArray(design.template)) return CUSTOM_TEMPLATE;
  return design.template ?? "";
}

function initialSceneLayouts(
  scenes: DesignScene[],
  saved: SavedDesign,
  knownLayout: (key: string | undefined) => string | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const scene of scenes) {
    const key = knownLayout(saved.sceneLayouts?.[scene.id]);
    if (key) out[scene.id] = key;
  }
  return out;
}

function initialScenes(design: Design, saved: SavedDesign): DesignScene[] {
  const fromManifest = design.scenes;
  const ids = saved.sceneIds;
  if (!ids || ids.length === 0) return fromManifest;
  const byId = new Map(fromManifest.map((s) => [s.id, s]));
  const listed = ids.map((id) => byId.get(id) ?? { id, headline: {} });
  const extra = fromManifest.filter((s) => !ids.includes(s.id));
  return [...listed, ...extra];
}

function nextSceneId(scenes: DesignScene[]): string {
  const ids = new Set(scenes.map((s) => s.id));
  let n = 1;
  while (ids.has(`shot-${n}`)) n += 1;
  return `shot-${n}`;
}

/** Ids no longer in the config are dropped, new ones follow the saved order. */
function initialOrder(scenes: DesignScene[], saved: SavedDesign): string[] {
  const ids = scenes.map((s) => s.id);
  if (!saved.order) return [];
  const kept = saved.order.filter((id) => ids.includes(id));
  return [...kept, ...ids.filter((id) => !kept.includes(id))];
}

/** Bottom-center notice; the save retries on the next change, so it needs no dismiss. */
function Toast({ message }: { message: string }) {
  return (
    <output className="animate-in fade-in slide-in-from-bottom-2 fixed bottom-6 left-1/2 z-40 -translate-x-1/2 rounded-lg border border-destructive/30 bg-popover px-3.5 py-2 text-xs text-destructive shadow-lg duration-200">
      {message}
    </output>
  );
}

type SavedView = { platform?: string; device?: string; locale?: string; dark?: boolean };

const storageKey = (appName: string) => `goldie-studio:${appName}`;

function loadView(appName: string): SavedView {
  try {
    const raw = localStorage.getItem(storageKey(appName));
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? (parsed as SavedView) : {};
  } catch {
    return {};
  }
}

function storeView(appName: string, saved: SavedView): void {
  try {
    localStorage.setItem(storageKey(appName), JSON.stringify(saved));
  } catch {
    // Storage may be unavailable (private mode); the session still works.
  }
}

/** @font-face rules for the bundled typefaces the manifest lists. */
function fontFaces(fonts: BundledFont[]): string {
  return fonts
    .flatMap((font) =>
      font.faces.map((face) => {
        const format = /\.otf(\?|$)/i.test(face.url) ? "opentype" : "truetype";
        return `@font-face{font-family:"${font.family}";font-weight:${face.weight};font-style:normal;src:url("${face.url}") format("${format}")}`;
      }),
    )
    .join("\n");
}
