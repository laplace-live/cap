declare global {
  interface Window {
    showSaveFilePicker?: (options?: {
      suggestedName?: string
      types?: Array<{ description: string; accept: Record<string, string[]> }>
    }) => Promise<FileSystemFileHandle>
    showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>
  }
}

export function downloadBlobData(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function downloadBlob(content: string, filename: string, mime: string) {
  downloadBlobData(new Blob([content], { type: mime }), filename)
}

export function supportsStreamingSave(): boolean {
  return typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function'
}

export function supportsDirectoryPicker(): boolean {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function'
}

export async function pickSaveFile(suggestedName: string): Promise<FileSystemWritableFileStream> {
  if (!window.showSaveFilePicker) throw new Error('File System Access API not supported')
  const handle = await window.showSaveFilePicker({
    suggestedName,
    types: [{ description: 'MP4 Video', accept: { 'video/mp4': ['.mp4'] } }],
  })
  return handle.createWritable()
}

export async function pickSaveDirectory(): Promise<FileSystemDirectoryHandle> {
  if (!window.showDirectoryPicker) throw new Error('File System Access API not supported')
  return window.showDirectoryPicker({ mode: 'readwrite' })
}

export async function createFileInDirectory(
  dir: FileSystemDirectoryHandle,
  name: string
): Promise<FileSystemWritableFileStream> {
  const handle = await dir.getFileHandle(name, { create: true })
  return handle.createWritable()
}
