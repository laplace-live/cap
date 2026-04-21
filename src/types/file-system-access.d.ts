/**
 * Ambient type augmentations for the File System Access API. These ship in
 * Chromium-based browsers but TypeScript's `lib.dom` only covers parts of the
 * surface (the handle types but not the pickers or permissions methods), so
 * call sites would otherwise need defensive `any` casts.
 *
 * Kept here rather than inside any single feature file because the same
 * augmentations are consumed by unrelated features (downloads, the media
 * picker, "Open Recent", etc.).
 */

type FileSystemPermissionMode = 'read' | 'readwrite'
type FileSystemPermissionState = 'granted' | 'denied' | 'prompt'

declare global {
  interface Window {
    showSaveFilePicker?: (options?: {
      suggestedName?: string
      types?: Array<{ description: string; accept: Record<string, string[]> }>
    }) => Promise<FileSystemFileHandle>
    showDirectoryPicker?: (options?: { mode?: FileSystemPermissionMode }) => Promise<FileSystemDirectoryHandle>
    showOpenFilePicker?: (options?: {
      multiple?: boolean
      excludeAcceptAllOption?: boolean
      types?: Array<{ description?: string; accept: Record<string, string[]> }>
    }) => Promise<FileSystemFileHandle[]>
  }

  interface FileSystemHandle {
    queryPermission?: (descriptor?: { mode?: FileSystemPermissionMode }) => Promise<FileSystemPermissionState>
    requestPermission?: (descriptor?: { mode?: FileSystemPermissionMode }) => Promise<FileSystemPermissionState>
  }
}

export {}
