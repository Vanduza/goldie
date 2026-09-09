import { ImagePlusIcon, Trash2Icon, UploadIcon } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { MAX_SCREENSHOTS } from "../lib/limits";
import { mediaUrl } from "../lib/mediaUrl";
import type { DesignScene, SceneCopy } from "../manifest";

/**
 * Upload drop-target plus per-scene Title / Subtitle fields. Captures are
 * attached to the device currently shown in the strip.
 */
export function ScreenshotsPanel({
  scenes,
  locale,
  copy,
  captures,
  selectedId,
  onSelect,
  onAdd,
  onReplace,
  onRemove,
  onCopy,
}: {
  scenes: DesignScene[];
  locale: string;
  copy: Record<string, SceneCopy>;
  captures: Array<{ sceneId: string; url: string }>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onAdd: (files: File[]) => void;
  onReplace: (sceneId: string, file: File) => void;
  onRemove: (sceneId: string) => void;
  onCopy: (sceneId: string, field: "headline" | "subhead", text: string) => void;
}) {
  const remaining = MAX_SCREENSHOTS - scenes.length;
  return (
    <div className="flex flex-col gap-4 px-5 pt-5">
      <div className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between">
          <Label className="text-xs font-medium text-muted-foreground">Screenshots</Label>
          {scenes.length > 0 ? (
            <span className="text-[11px] text-muted-foreground/70">
              {scenes.length}/{MAX_SCREENSHOTS}
            </span>
          ) : null}
        </div>
        <UploadDropzone
          disabled={remaining <= 0}
          compact
          label={remaining <= 0 ? "App Store limit reached" : "Add screenshots"}
          hint={remaining <= 0 ? undefined : "PNG, JPEG or WebP"}
          onFiles={onAdd}
        />
      </div>
      {scenes.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {scenes.map((scene, i) => {
            const url = captures.find((c) => c.sceneId === scene.id)?.url;
            return (
              <li key={scene.id}>
                <SceneEditor
                  index={i + 1}
                  title={copy[scene.id]?.headline?.[locale] ?? scene.headline[locale] ?? ""}
                  subtitle={copy[scene.id]?.subhead?.[locale] ?? scene.subhead?.[locale] ?? ""}
                  captureUrl={url ? mediaUrl(url) : undefined}
                  selected={selectedId === scene.id}
                  onSelect={() => onSelect(scene.id)}
                  onReplace={(file) => onReplace(scene.id, file)}
                  onRemove={() => onRemove(scene.id)}
                  onCopy={(field, text) => onCopy(scene.id, field, text)}
                />
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

function SceneEditor({
  index,
  title,
  subtitle,
  captureUrl,
  selected,
  onSelect,
  onReplace,
  onRemove,
  onCopy,
}: {
  index: number;
  title: string;
  subtitle: string;
  captureUrl: string | undefined;
  selected: boolean;
  onSelect: () => void;
  onReplace: (file: File) => void;
  onRemove: () => void;
  onCopy: (field: "headline" | "subhead", text: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <div
      className={cn(
        "flex flex-col gap-2 rounded-lg border p-2",
        selected ? "border-ring bg-muted/40" : "border-transparent bg-muted/20",
      )}
    >
      <div className="flex items-start gap-2">
        <button
          type="button"
          onClick={onSelect}
          className="relative size-12 shrink-0 overflow-hidden rounded-md bg-neutral-200 ring-1 ring-black/10 dark:bg-neutral-800"
          aria-label={`Select screenshot ${index}`}
        >
          {captureUrl ? (
            <img src={captureUrl} alt="" className="size-full object-cover" />
          ) : (
            <span className="grid size-full place-items-center text-muted-foreground">
              <ImagePlusIcon className="size-4" />
            </span>
          )}
        </button>
        <div className="min-w-0 flex-1">
          <p className="mb-1 text-[11px] font-medium text-muted-foreground">Screenshot {index}</p>
          <div className="flex gap-1">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => fileRef.current?.click()}
            >
              Replace
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Remove screenshot"
              onClick={onRemove}
            >
              <Trash2Icon />
            </Button>
          </div>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/*"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onReplace(file);
            e.target.value = "";
          }}
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`title-${index}`} className="text-[11px] text-muted-foreground">
          Title
        </Label>
        <Input
          id={`title-${index}`}
          value={title}
          placeholder="Headline"
          onFocus={onSelect}
          onChange={(e) => onCopy("headline", e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`subtitle-${index}`} className="text-[11px] text-muted-foreground">
          Subtitle
        </Label>
        <textarea
          id={`subtitle-${index}`}
          value={subtitle}
          placeholder="Subhead"
          rows={2}
          onFocus={onSelect}
          onChange={(e) => onCopy("subhead", e.target.value)}
          className="flex min-h-12 w-full resize-y rounded-md border border-input bg-transparent px-2.5 py-1.5 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30"
        />
      </div>
    </div>
  );
}

/** Dashed drop target; `compact` fits the sidebar, otherwise it fills the stage. */
export function UploadDropzone({
  onFiles,
  disabled = false,
  compact = false,
  label = "Add screenshots",
  hint = "Drop PNG, JPEG or WebP files, or click to browse",
}: {
  onFiles: (files: File[]) => void;
  disabled?: boolean;
  compact?: boolean;
  label?: string;
  hint?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const take = (list: FileList | File[]) => {
    const files = [...list].filter((f) => f.type.startsWith("image/"));
    if (files.length) onFiles(files);
  };
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => inputRef.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (!disabled) take(e.dataTransfer.files);
      }}
      className={cn(
        "flex w-full flex-col items-center justify-center rounded-xl border border-dashed text-center transition-colors",
        compact ? "gap-1 px-3 py-4" : "gap-2 px-8 py-12",
        over
          ? "border-primary bg-primary/5 text-foreground"
          : "border-border bg-background text-muted-foreground hover:border-foreground/30 hover:text-foreground",
        "disabled:pointer-events-none disabled:opacity-50",
      )}
    >
      <UploadIcon className={compact ? "size-4" : "size-6"} />
      <span className={compact ? "text-xs font-medium" : "text-sm font-medium"}>{label}</span>
      {hint ? <span className="text-[11px] text-muted-foreground/80">{hint}</span> : null}
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/*"
        multiple
        className="sr-only"
        onChange={(e) => {
          if (e.target.files) take(e.target.files);
          e.target.value = "";
        }}
      />
    </button>
  );
}
