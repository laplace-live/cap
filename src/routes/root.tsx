import { lazy, Suspense } from 'react'
import { Redirect, Route, Switch } from 'wouter'

import { Toaster } from '@/components/ui/sonner'
import { Spinner } from '@/components/ui/spinner-logo'
import { TooltipProvider } from '@/components/ui/tooltip'

import App from '@/App'

// Heavier routes are code-split so the landing page doesn't pull in the media
// editor or the Bilibili probe up front.
const EditorRoute = lazy(() => import('./editor'))
const BiliProbe = lazy(() => import('./bili-probe'))

function RouteFallback() {
  return (
    <div className='flex h-dvh items-center justify-center'>
      <Spinner />
    </div>
  )
}

export function RootLayout() {
  return (
    <TooltipProvider>
      <Suspense fallback={<RouteFallback />}>
        <Switch>
          <Route path='/' component={App} />
          <Route path='/editor' component={EditorRoute} />
          <Route path='/bili-probe' component={BiliProbe} />
          <Route>
            <Redirect to='/' replace />
          </Route>
        </Switch>
      </Suspense>
      <Toaster />
    </TooltipProvider>
  )
}
