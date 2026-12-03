import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Wails 通过 frontend:dev:serverUrl=auto 接管 Vite 服务。
// base 使用相对路径，避免生产包在 Wails 资源服务器下出现绝对路径问题。
export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    port: 34115,
    strictPort: false,
  },
});
