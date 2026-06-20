import '@fontsource/barlow-condensed/latin-600.css'
import './styles/globals.css'

import { createRoot } from 'react-dom/client'

import { RootLayout } from './routes/root'

const rootElement = document.getElementById('root')
if (!rootElement) throw new Error('Root element #root not found')

createRoot(rootElement).render(<RootLayout />)
