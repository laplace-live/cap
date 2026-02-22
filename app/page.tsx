import SpeechToText from '@/components/SpeechToText'
import { Separator } from '@/components/ui/separator'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

export default function Home() {
  return (
    <div className='flex min-h-screen flex-col font-sans'>
      <main className='mx-auto flex w-full max-w-3xl flex-1 flex-col gap-3 p-6 pb-40'>
        <div className='flex flex-col gap-2'>
          <h1 className='font-semibold text-3xl text-black tracking-tight'>LAPLACE Cap</h1>
          <p className='text-lg text-zinc-600'>Real-time transcription with language identification and translation.</p>
        </div>

        <Tabs defaultValue='asr'>
          <TabsList>
            <TabsTrigger value='asr'>STT</TabsTrigger>
          </TabsList>

          <TabsContent value='asr' className='pt-4'>
            <SpeechToText />
          </TabsContent>
        </Tabs>

        <Separator className='mt-auto' />
        <p className='text-sm text-zinc-500'>Tech otakus destroy the world</p>
      </main>
    </div>
  )
}
