import type { UserConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import * as fs from 'node:fs'
import * as path from 'path'
import { ViteDevPort } from './vite.port'
import vueJsx from '@vitejs/plugin-vue-jsx'
import wasm from 'vite-plugin-wasm'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import { createRequire } from 'node:module'
import { ElementPlusLocaleModules } from './element-plus-locales'
const require = createRequire(import.meta.url)

const __dirname = dirname(fileURLToPath(import.meta.url))

const renderPath = path.resolve(__dirname, '../src/render/')
const sharePath = path.resolve(__dirname, '../src/shared/')
const langPath = path.resolve(__dirname, '../src/lang/')
const monacoVsPath = path.resolve(__dirname, '../node_modules/monaco-editor/esm/vs') + path.sep

const monacoEditorPlugin = require('vite-plugin-monaco-editor').default

const config: UserConfig = {
  base: './',
  plugins: [
    monacoEditorPlugin({}),
    wasm(),
    vue({
      include: [/\.vue$/, /\.md$/] // <-- allows Vue to compile Markdown files
    }),
    vueJsx({
      transformOn: true,
      mergeProps: true
    })
  ],
  esbuild: {
    jsx: 'preserve',
    target: 'esnext',
    supported: {
      'top-level-await': true
    }
  },
  assetsInclude: ['**/*.node'],
  optimizeDeps: {
    include: [...ElementPlusLocaleModules],
    esbuildOptions: {
      jsx: 'preserve',
      target: 'esnext',
      supported: {
        'top-level-await': true
      }
    }
  },
  root: renderPath,
  resolve: {
    alias: [
      { find: '@', replacement: renderPath },
      { find: '@shared', replacement: sharePath },
      { find: '@lang', replacement: langPath },
      // monaco-editor@0.58 restricts subpath imports via its "exports" map;
      // resolve the legacy /esm/vs/* specifiers directly to the package files.
      { find: /^monaco-editor\/esm\/vs\//, replacement: monacoVsPath }
    ]
  },
  css: {
    // CSS preprocessor
    preprocessorOptions: {
      scss: {}
    }
  }
}

function shouldUsePollingWatch(): boolean {
  if (process.env.VITE_USE_POLLING === '1') return true
  if (process.env.VITE_USE_POLLING === '0') return false
  if (process.platform !== 'linux') return false
  try {
    const raw = fs.readFileSync('/proc/sys/fs/inotify/max_user_instances', 'utf8').trim()
    const maxInstances = Number.parseInt(raw, 10)
    return Number.isFinite(maxInstances) && maxInstances <= 256
  } catch {
    return false
  }
}

const devWatchOptions = {
  ignored: [
    '**/dist/**',
    '**/release/**',
    '**/portal/**',
    '**/website/**',
    '**/phxserv-cloud/**',
    '**/public/monacoeditorwork/**'
  ],
  ...(shouldUsePollingWatch() ? { usePolling: true, interval: 400 } : {})
}

const serverConfig: UserConfig = {
  server: {
    port: ViteDevPort,
    hmr: true,
    watch: devWatchOptions
  },
  ...config
}

const serveConfig: UserConfig = {
  server: {
    port: ViteDevPort,
    open: true,
    hmr: true,
    watch: devWatchOptions
  },
  ...config
}

const buildConfig: UserConfig = {
  mode: 'production',
  build: {
    outDir: '../../dist/render',
    assetsDir: 'static',
    commonjsOptions: {
      transformMixedEsModules: true,
      ignoreDynamicRequires: true
    },
    rollupOptions: {
      external: [],
      input: {
        main: path.resolve(__dirname, '../src/render/index.html'),
        tray: path.resolve(__dirname, '../src/render/tray.html'),
        capturer: path.resolve(__dirname, '../src/render/capturer/capturer.html')
      },
      output: {
        entryFileNames: 'static/js/[name].[hash].js',
        chunkFileNames: 'static/js/[name].[hash].js',
        assetFileNames: 'static/[ext]/[name].[hash].[ext]',
        manualChunks(id) {
          const normalizedId = id.replaceAll('\\', '/')
          const elementLocale = normalizedId.match(/element-plus\/es\/locale\/lang\/([^/.]+)/)
          if (elementLocale) {
            return `element-plus-locale-${elementLocale[1]}`
          }
          if (id.includes('node_modules')) {
            return id.toString().split('node_modules/')[1].split('/')[0].toString()
          }
          return undefined
        }
      }
    },
    minify: 'esbuild',
    sourcemap: false,
    reportCompressedSize: false
  },
  ...config,
  ...{
    esbuild: {
      jsx: 'preserve',
      target: 'esnext',
      supported: {
        'top-level-await': true
      },
      drop: ['console', 'debugger']
    }
  }
}

export default {
  serveConfig,
  serverConfig,
  buildConfig
}
