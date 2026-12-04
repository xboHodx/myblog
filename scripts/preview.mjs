#!/usr/bin/env node
/** 本地预览构建产物（docs/.vitepress/dist）。 */
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import handler from 'serve-handler'

const ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..')
const PUBLIC = path.join(ROOT, 'docs', '.vitepress', 'dist')
const PORT = Number(process.env.PORT || 4173)

http
  .createServer((req, res) =>
    handler(req, res, {
      public: PUBLIC,
      cleanUrls: true,
    }),
  )
  .listen(PORT, () => {
    console.log(`预览：http://localhost:${PORT}/`)
    console.log(`目录：${PUBLIC}`)
  })
