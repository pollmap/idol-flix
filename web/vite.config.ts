import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vitest/config';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function pruneStaleJsonTree(srcDir: string, destDir: string): void {
  if (!fs.existsSync(destDir)) return;
  const entries = fs.readdirSync(destDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      if (!fs.existsSync(srcPath) || !fs.statSync(srcPath).isDirectory()) {
        fs.rmSync(destPath, { recursive: true, force: true });
      } else {
        pruneStaleJsonTree(srcPath, destPath);
        if (fs.existsSync(destPath) && fs.readdirSync(destPath).length === 0) {
          fs.rmSync(destPath, { recursive: true, force: true });
        }
      }
    } else if (entry.isFile()) {
      if (!entry.name.endsWith('.json') || !fs.existsSync(srcPath) || !fs.statSync(srcPath).isFile()) {
        fs.rmSync(destPath, { force: true });
      }
    }
  }
}

function copyJsonTree(srcDir: string, destDir: string): void {
  if (!fs.existsSync(srcDir)) return;
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyJsonTree(srcPath, destPath);
    } else if (entry.isFile() && entry.name.endsWith('.json')) {
      fs.mkdirSync(destDir, { recursive: true });
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function syncArchiveDataPlugin(): Plugin {
  const sourceDir = path.resolve(__dirname, '../data');
  const targetDir = path.resolve(__dirname, 'public/data');

  const syncJsonFiles = () => {
    if (!fs.existsSync(sourceDir)) {
      return;
    }
    pruneStaleJsonTree(sourceDir, targetDir);
    copyJsonTree(sourceDir, targetDir);
  };

  return {
    name: 'idolflix-sync-archive-data',
    buildStart() {
      syncJsonFiles();
    },
    configureServer() {
      syncJsonFiles();
    },
  };
}

const resolvedBase = process.env.VITE_BASE_PATH ?? '/idol-flix/';

export default defineConfig({
  base: resolvedBase,
  plugins: [react(), tailwindcss(), syncArchiveDataPlugin()],
  server: {
    host: true,
    port: 5173,
  },
  preview: {
    host: true,
    port: 4173,
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
});
