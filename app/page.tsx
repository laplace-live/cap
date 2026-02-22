import SpeechToText from '@/components/SpeechToText'

export default function Home() {
  return (
    <div className='flex min-h-screen items-center justify-center bg-zinc-50 font-sans'>
      <main className='flex min-h-screen w-full max-w-3xl flex-col gap-8 px-6 py-16 sm:px-16'>
        <div className='flex flex-col gap-2'>
          <h1 className='font-semibold text-3xl text-black tracking-tight'>Soniox Speech-to-Text</h1>
          <p className='text-lg text-zinc-600'>Real-time transcription with language identification and translation.</p>
        </div>

        <SpeechToText />

        <div className='mt-auto border-zinc-200 border-t pt-6'>
          <p className='text-sm text-zinc-500'>
            Powered by{' '}
            <a
              href='https://soniox.com'
              className='font-medium text-zinc-700 hover:underline'
              target='_blank'
              rel='noopener noreferrer'
            >
              Soniox
            </a>{' '}
            • Set{' '}
            <code className='rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-xs'>NEXT_PUBLIC_SONIOX_API_KEY</code> in
            your environment
          </p>
        </div>
      </main>
    </div>
  )
}
