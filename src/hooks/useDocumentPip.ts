import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * The part of the Document Picture-in-Picture API used here. Typed locally:
 * TypeScript's `lib.dom` doesn't ship it yet, and a global `Window`
 * augmentation would conflict once it does.
 *
 * https://developer.chrome.com/docs/web-platform/document-picture-in-picture
 */
type DocumentPictureInPicture = {
  requestWindow: (options?: { width?: number; height?: number }) => Promise<Window>
}

const documentPip = (window as Window & { documentPictureInPicture?: DocumentPictureInPicture })
  .documentPictureInPicture

export type DocumentPipOptions = {
  /**
   * Initial window size. The browser may clamp it, and on later opens it
   * restores the size and position the user last left the window at instead.
   */
  width?: number
  height?: number
  title?: string
}

/**
 * A PiP window starts as an empty document, so anything portaled into it would
 * render without Tailwind or the theme tokens. This snapshots the opener's
 * styles into it once: CSS that changes later (e.g. through Vite HMR) only
 * shows up after the window is reopened.
 */
function copyDocumentStyles(target: Document) {
  // `lang` drives CJK font selection, and theme classes live on <html>.
  for (const { name, value } of document.documentElement.attributes) {
    target.documentElement.setAttribute(name, value)
  }
  target.body.className = document.body.className

  for (const sheet of document.styleSheets) {
    let cssText: string
    try {
      cssText = Array.from(sheet.cssRules, rule => rule.cssText).join('\n')
    } catch {
      // Cross-origin sheets don't expose their rules; let the window load them itself.
      if (sheet.href) {
        const link = target.createElement('link')
        link.rel = 'stylesheet'
        link.href = sheet.href
        link.media = sheet.media.mediaText
        target.head.append(link)
      }
      continue
    }
    const style = target.createElement('style')
    style.textContent = cssText
    style.media = sheet.media.mediaText
    target.head.append(style)
  }
}

/**
 * Manages a Document Picture-in-Picture window: an always-on-top window whose
 * document this page owns, meant to be rendered into with
 * `createPortal(children, pipWindow.document.body)`. `pipWindow` resets to
 * `null` however the window gets closed, and the window closes when the
 * calling component unmounts.
 */
export function useDocumentPip() {
  const [pipWindow, setPipWindow] = useState<Window | null>(null)
  const pendingRef = useRef<Promise<Window> | null>(null)
  // Lifecycle bookkeeping that can't wait for a render: `window` is set as soon
  // as a window arrives, so unmounting before `pipWindow` commits still closes it.
  const lifecycleRef = useRef({ mounted: false, window: null as Window | null })

  // The window only shows what the calling component portals into it, so
  // don't leave it open and empty once that component is gone.
  useEffect(() => {
    const lifecycle = lifecycleRef.current
    lifecycle.mounted = true
    return () => {
      lifecycle.mounted = false
      lifecycle.window?.close()
    }
  }, [])

  /** Must be called from a user gesture, such as a click handler. */
  const open = useCallback((options: DocumentPipOptions = {}): Promise<Window> => {
    if (!documentPip) return Promise.reject(new Error('Document Picture-in-Picture is not supported in this browser'))

    // A second call while the first request is in flight (a double-click)
    // would open another window that replaces the first; share the request.
    pendingRef.current ??= documentPip
      .requestWindow({ width: options.width, height: options.height })
      .then(win => {
        // Arrived after unmount (e.g. the route changed while the request was
        // pending): nothing would ever render into this window or close it.
        if (!lifecycleRef.current.mounted) {
          win.close()
          return win
        }
        if (options.title) win.document.title = options.title
        copyDocumentStyles(win.document)
        // Fires both for `close()` and for the user closing the window.
        win.addEventListener('pagehide', () => setPipWindow(current => (current === win ? null : current)), {
          once: true,
        })
        lifecycleRef.current.window = win
        setPipWindow(win)
        return win
      })
      .finally(() => {
        pendingRef.current = null
      })
    return pendingRef.current
  }, [])

  const close = useCallback(() => pipWindow?.close(), [pipWindow])

  return { isSupported: documentPip !== undefined, pipWindow, open, close }
}
