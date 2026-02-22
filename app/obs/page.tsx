import { Suspense } from 'react'

import CaptionOverlay from '@/components/CaptionOverlay'

export const metadata = {
  title: 'Caption Overlay — OBS Browser Source',
}

export default function OBSOverlayPage() {
  return (
    <Suspense>
      <CaptionOverlay />
    </Suspense>
  )
}
