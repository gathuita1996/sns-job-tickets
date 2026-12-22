import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import { JobTitlesProvider } from './components/JobTitleField.jsx'
import { supabase } from './lib/supabaseClient'
import './styles/index.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <JobTitlesProvider client={supabase}>
      <App />
    </JobTitlesProvider>
  </React.StrictMode>,
)
