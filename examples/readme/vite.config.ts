import { defineConfig } from 'vite'
import sessionReplay from 'effect-session-replay/vite'

export default defineConfig({
  plugins: [sessionReplay()],
})
