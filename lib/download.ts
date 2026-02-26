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
