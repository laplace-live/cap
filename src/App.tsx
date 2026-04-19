import { lazy, Suspense } from 'react'

import { useSettings } from '@/hooks/useSettings'

import AiChatter from '@/components/ai-chatter'
import SpeechToText from '@/components/speech-to-text'
import { Loading } from '@/components/ui/loading'
import { Separator } from '@/components/ui/separator'
import { Toaster } from '@/components/ui/sonner'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { TooltipProvider } from '@/components/ui/tooltip'

const GeneralSettings = lazy(() => import('@/components/general-settings'))
const GenerateSubtitles = lazy(() => import('@/components/generate-subtitles'))
const MediaEditorTab = lazy(() => import('@/components/media-editor-tab'))

function TabFallback() {
  return (
    <div className='flex items-center justify-center py-12'>
      <Loading />
    </div>
  )
}

export default function App() {
  const { activeTab, setActiveTab } = useSettings()

  return (
    <TooltipProvider>
      <div className='flex min-h-screen flex-col font-sans'>
        <main className='mx-auto flex w-full flex-1 flex-col gap-3 p-4 pb-40'>
          <div className='flex flex-col gap-2'>
            <h1 className='font-logo font-semibold text-3xl text-black tracking-tight'>LAPLACE Cap</h1>
            <p className='text-lg text-zinc-600'>
              Real-time transcription, subtitle generation, and AI-powered live stream interaction toolkit
            </p>
          </div>

          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <div className='-mx-4 w-[calc(100%+2rem)]'>
              <TabsList className='px-4'>
                <TabsTrigger value='general'>General</TabsTrigger>
                <TabsTrigger value='stt'>STT</TabsTrigger>
                <TabsTrigger value='subtitles'>Generate Subtitles</TabsTrigger>
                <TabsTrigger value='media-editor'>Media Editor</TabsTrigger>
                <TabsTrigger value='ai-chatter'>AI Chatter</TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value='general' className='pt-4'>
              <Suspense fallback={<TabFallback />}>
                <GeneralSettings />
              </Suspense>
            </TabsContent>

            <SpeechToText />

            <TabsContent value='subtitles' className='pt-4'>
              <Suspense fallback={<TabFallback />}>
                <GenerateSubtitles />
              </Suspense>
            </TabsContent>

            <TabsContent value='media-editor' className='pt-4'>
              <Suspense fallback={<TabFallback />}>
                <MediaEditorTab />
              </Suspense>
            </TabsContent>

            <AiChatter />
          </Tabs>

          <Separator>About</Separator>

          <div>
            <p className='text-sm text-zinc-500'>Tech otakus destroy the world</p>
            <div className='font-bold font-logo'>
              <a href='https://laplace.live' className='hover:text-ac'>
                LAPLACE
              </a>
            </div>
          </div>
        </main>
      </div>
      <Toaster />
    </TooltipProvider>
  )
}
