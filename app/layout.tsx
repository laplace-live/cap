import type { Metadata } from 'next'
import { Barlow_Condensed } from 'next/font/google'
import './globals.css'

const googleFontsBarlow = Barlow_Condensed({
  weight: ['600'],
  subsets: ['latin'],
  // https://nextjs.org/docs/pages/building-your-application/optimizing/fonts
  variable: '--google-fonts-barlow',
})

export const metadata: Metadata = {
  title: 'LAPLACE Cap',
  description: 'Real-time transcription, subtitle generation, and AI-powered live stream interaction toolkit',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang='en'>
      <body className={`${googleFontsBarlow.variable} antialiased`}>{children}</body>
    </html>
  )
}
