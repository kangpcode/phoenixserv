import viteConfig from './configs/vite.config.ts'
import { build } from 'vite'
await build(viteConfig.buildConfig)
