import { createRoot } from 'react-dom/client'
import '@fontsource-variable/literata'
import '@fontsource-variable/literata/wght-italic.css'
import 'katex/dist/katex.min.css'
import './styles.css'
import './shell/shell.css'
import { App } from './App.tsx'

createRoot(document.getElementById('root')!).render(<App />)
