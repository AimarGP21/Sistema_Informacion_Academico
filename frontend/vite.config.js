// ============================================================================
// SISTEMA DE INFORMACIÓN ACADÉMICA (SIA) - CUCEI / UDG
// Configuración de Vite para el Frontend React
// ============================================================================
// - Puerto 5173 (coincide con CORS_ORIGINS del backend FastAPI en .env.example)
// - Proxy opcional /api -> FastAPI: si VITE_API_URL=/api, el navegador habla solo
//   con Vite y Vite reenvía al backend (evita problemas de CORS en desarrollo).
// ============================================================================
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const backendTarget = env.VITE_PROXY_TARGET || 'http://localhost:8000';

  return {
    plugins: [react()],
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': {
          target: backendTarget,
          changeOrigin: true,
        },
      },
    },
    preview: {
      port: 4173,
    },
  };
});
