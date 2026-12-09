import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";
import basicSsl from "@vitejs/plugin-basic-ssl";
import { arduinoApiPlugin } from "./src/server/vite-plugin-arduino";
import { flotaApiPlugin } from "./src/server/vite-plugin-flota";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // Carga variables sin prefijo VITE_ solo en el proceso Node del servidor dev (nunca van al bundle del cliente)
  const serverEnv = loadEnv(mode, process.cwd(), "");
  const disableSsl = process.env.VITE_NO_SSL === 'true';

  return {
    server: {
      host: "::",
      port: 8080,
    },
    plugins: [
      react(),
      !disableSsl && basicSsl(),
      arduinoApiPlugin(),
      flotaApiPlugin(serverEnv),
      mode === 'development' &&
      componentTagger(),
    ].filter(Boolean),
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    build: {
      cssCodeSplit: true,
      rollupOptions: {
        output: {
          manualChunks: {
            vendor: ['react', 'react-dom'],
            ui: ['@radix-ui/react-dialog', '@radix-ui/react-dropdown-menu'],
          },
        },
      },
    },
    css: {
      devSourcemap: mode === 'development',
    },
  };
});
