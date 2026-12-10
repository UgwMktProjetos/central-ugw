import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import NovaVersao from './components/NovaVersao'
import './index.css'
import { registerSW } from './lib/notify'

registerSW()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
    <NovaVersao />
  </React.StrictMode>,
)
