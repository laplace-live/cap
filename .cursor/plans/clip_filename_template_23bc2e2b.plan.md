---
name: Clip filename template
overview: Add a customizable filename template setting for clip exports, with placeholders like `{filename}`, `{index}`, `{name}`, `{cut_from}`, `{cut_to}` that get resolved at export time. Timestamps use dot-separated `HH.MM.SS` format.
todos:
  - id: setting
    content: Add `clipFilenameTemplate` to useSettings store with default value
    status: completed
  - id: formatter
    content: Add `formatClipFilename` utility and refactor `makeFilename`/`makeSrtFilename` in useClipExport
    status: completed
  - id: ui
    content: Add template input field with placeholder list and live preview to ClipsSettings dialog
    status: completed
isProject: false
---

# Clip Filename Template

## Template Variables

Available placeholders and their resolved values:

- `{filename}` -- media file basename without extension (existing `baseName`)
- `{index}` -- 1-based clip index
- `{name}` -- clip name (from `Clip.name`, e.g. "Clip 1" or user-renamed value)
- `{cut_from}` -- clip start timestamp in `HH.MM.SS` format (dot-separated)
- `{cut_to}` -- clip end timestamp in `HH.MM.SS` format (dot-separated)

Default template: `{filename} - {index} {name} - {cut_from}-{cut_to}`

Example output: `interview - 1 Clip Name - 12.23.43-14.44.05.mp4`

The extension (`.mp4`, `.m4a`, `.srt`) is always appended automatically and not part of the template.

## Changes

### 1. Add setting to store -- [hooks/useSettings.ts](hooks/useSettings.ts)

- Add `clipFilenameTemplate: string` and `setClipFilenameTemplate` to the state type and store initializer
- Default value: `{filename} - {index} {name} - {cut_from}-{cut_to}`

### 2. Add template formatter utility -- [hooks/useClipExport.ts](hooks/useClipExport.ts)

Add a pure function `formatClipFilename(template, vars)` that replaces `{placeholder}` tokens with values. Also add a timestamp formatter that produces dot-separated `HH.MM.SS` (always with hours, no milliseconds for filenames).

Replace both `makeFilename` and `makeSrtFilename` callbacks with a single unified function that calls `formatClipFilename` and appends the appropriate extension.

### 3. Add template input to settings UI -- [components/clips-settings.tsx](components/clips-settings.tsx)

Add an `Input` field for the filename template, with a `FieldDescription` listing the available placeholders.

Show a live preview below the input using real data from the first clip (if available). This requires passing `clips` (first clip's name, startSec, endSec) and `baseName` from `ClipsManager` into `ClipsSettings` as new props. When no clips exist, show a preview with placeholder sample values (e.g. filename="video", name="Clip 1", index=1, timestamps=0.00.00-0.00.10).
