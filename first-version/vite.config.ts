import { defineConfig } from 'vitest/config'
import { phoneLink } from './server/phone-link.ts'

export default defineConfig({
  base: './',
  plugins: process.env.VITEST ? [] : [phoneLink()],
  server: { port: 5173 },
  preview: { port: 5173 },
  build: { target: 'es2022', rolldownOptions: { input: ['index.html', 'phone.html'] } },
  test: { include: ['tests/**/*.test.ts'] },
})
