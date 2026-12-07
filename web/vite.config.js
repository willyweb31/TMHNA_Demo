import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // n8n's webhooks only allow http://localhost:5173 (and the Vercel URL). If 5173 is busy,
  // fail loudly instead of silently moving to 5174, which would break every n8n call (CORS).
  server: { port: 5173, strictPort: true },
})
