/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const PRODUCTION_BASE_URL = 'https://socsci5.tau.ac.il/playground/'

// The production build is served behind https://socsci5.tau.ac.il/playground/.
// Set VITE_BASE_URL (e.g. "/") to build an image that serves its own assets and
// data, which is what the local podman/e2e setup does.
function getBaseUrl() {
    if (process.env.VITE_BASE_URL) return process.env.VITE_BASE_URL
    return process.env.NODE_ENV === 'production' ? PRODUCTION_BASE_URL : ''
}

// https://vitejs.dev/config/
export default defineConfig({
    plugins: [react()],
    base: getBaseUrl(),
    test: {
        include: ['src/**/*.test.{ts,tsx}'],
        environment: 'node',
    },
})
