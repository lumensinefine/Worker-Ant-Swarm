import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * 构建完成后将仓库根目录的外置目录文件复制到 www/ 输出目录
 */
function copyExternalCatalogPlugin(): Plugin {
  return {
    name: 'copy-external-catalog',
    closeBundle() {
      const rootDir = process.cwd();
      const srcPath = path.resolve(rootDir, 'worker-ant-catalog.js');
      const outDir = path.resolve(rootDir, 'www');
      const destPath = path.resolve(outDir, 'worker-ant-catalog.js');

      if (fs.existsSync(srcPath) && fs.statSync(srcPath).isFile()) {
        fs.mkdirSync(outDir, { recursive: true });
        fs.copyFileSync(srcPath, destPath);
      }
    }
  };
}

export default defineConfig({
  base: './',
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true
  },
  build: {
    outDir: 'www',
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (
            /\/src\/(adapters|config-i18n|stores|analysis-patch|runtime-debate|simulation|orchestrator)\.ts$/.test(
              normalized
            )
          ) {
            return 'core-kernel';
          }
        }
      }
    }
  },
  plugins: [copyExternalCatalogPlugin()]
});