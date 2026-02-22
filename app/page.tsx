import SpeechToText from '@/components/SpeechToText'

export default function Home() {
  return (
    <div className='flex min-h-screen flex-col bg-zinc-50 font-sans'>
      <main className='mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 p-6 pb-40'>
        <div className='flex flex-col gap-2'>
          <h1 className='font-semibold text-3xl text-black tracking-tight'>LAPLACE Cap</h1>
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
            • Enter your Soniox API key above to get started
          </p>
        </div>
      </main>
    </div>
  )
}
