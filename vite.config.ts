import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: true,      // bind to 0.0.0.0 so Codespaces can forward the port
    port: 5173,
  },
});