#!/usr/bin/env node
/**
 * 从内容仓库（白名单）同步 → docs/，并生成 Quartz 的首页/归档页。
 *
 * 用法：
 *   CONTENT_DIR=/path/to/private-vault npm run sync
 *   node scripts/sync.mjs /path/to/private-vault
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import matter from 'gray-matter'

import { createSelection, loadBlogIgnore } from './lib/blogignore.mjs'
import { buildLinkIndex, transformBody } from './lib/obsidian.mjs'
import {
  dateFromFilename,
  normalizeDate,
  renderArchive,
  renderHomepage,
  sectionOf,
  sortPosts,
  titleFromFilename,
} from './lib/render.mjs'

const ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..')
// DOCS_DIR 只给 verify 脚本做隔离用，正常构建不用管
const DOCS = process.env.DOCS_DIR
  ? path.resolve(ROOT, process.env.DOCS_DIR)
  : path.join(ROOT, 'docs')
const GEN = path.join(DOCS, '.quartz', 'generated')

// 站点信息全部走环境变量，CI 里由仓库 Variables 注入，不用改代码
const SITE = {
  title: process.env.SITE_TITLE || "xboHodx's NoteBook",
  text: process.env.SITE_TEXT || '',
  tagline: process.env.SITE_TAGLINE || 'xboHodx的笔记本，包含很多未完成的笔记',
}

const warnings = []
const warn = (msg) => warnings.push(msg)

function resolveContentDir() {
  const fromArg = process.argv[2]
  const fromEnv = process.env.CONTENT_DIR
  const candidate = fromArg || fromEnv || path.join(ROOT, 'content')
  const abs = path.resolve(ROOT, candidate)
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) {
    throw new Error(
      `内容仓库不存在：${abs}\n` +
        '请用 CONTENT_DIR=/path/to/vault npm run sync 指定，或把私有仓库 clone 到 ./content。',
    )
  }
  return abs
}

function ensureCleanOutDir() {
  fs.mkdirSync(GEN, { recursive: true })
  const manifestFile = path.join(GEN, 'files.json')
  if (!fs.existsSync(manifestFile)) return []
  try {
    const prev = JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
    return Array.isArray(prev.files) ? prev.files : []
  } catch {
    return []
  }
}

/** 删掉上一次生成、这一次不再生成的文件，避免草稿从白名单移除后还留在站点上 */
function removeStale(previous, current) {
  const keep = new Set(current)
  let removed = 0
  for (const rel of previous) {
    if (keep.has(rel) || rel.startsWith('.quartz/generated/')) continue
    const abs = path.join(DOCS, rel)
    if (fs.existsSync(abs)) {
      fs.rmSync(abs, { force: true })
      removed++
    }
    // 清掉空目录
    let dir = path.dirname(abs)
    while (dir.startsWith(DOCS) && dir !== DOCS) {
      try {
        if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir)
        else break
      } catch {
        break
      }
      dir = path.dirname(dir)
    }
  }
  return removed
}

function writeOut(rel, content) {
  const abs = path.join(DOCS, rel)
  fs.mkdirSync(path.dirname(abs), { recursive: true })
  fs.writeFileSync(abs, content)
  return rel
}

/**
 * 正文标题归一化。
 *
 * Quartz 的 ArticleTitle 组件已经显示 frontmatter.title，所以正文开头的 H1
 * 必须去掉，否则每页会出现两个一级标题。多 H1 的笔记保留第一个 H1（降成 H2），
 * 因为那些 H1 往往是章节标题，不是页面标题。
 *
 * 同时把正文章节统一压到 H2 起步，保证目录有层级。
 */
function normalizeHeadingLevels(text, { stripFirstH1 = false } = {}) {
  const lines = text.split('\n')
  let inFence = false
  const headings = []

  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence
    else if (!inFence && /^#{1,6}\s/.test(line)) headings.push(i)
  })
  if (headings.length === 0) return text

  if (stripFirstH1 && /^#\s/.test(lines[headings[0]])) {
    lines[headings.shift()] = null
  }
  if (headings.length === 0) return lines.filter((l) => l !== null).join('\n').replace(/^\n+/, '')

  const levelOf = (i) => lines[i].match(/^#{1,6}/)[0].length

  // 正文里剩下的 h1 一律降成 h2
  for (const i of headings) {
    if (levelOf(i) === 1) lines[i] = `##${lines[i].slice(1)}`
  }

  const min = Math.min(...headings.map(levelOf))
  const delta = 2 - min
  if (delta !== 0) {
    for (const i of headings) {
      const lv = Math.min(6, Math.max(2, levelOf(i) + delta))
      lines[i] = '#'.repeat(lv) + lines[i].replace(/^#{1,6}/, '')
    }
  }
  return lines.filter((l) => l !== null).join('\n').replace(/^\n+/, '')
}

/** 文件名 → 标题：只去掉 .md 和日期前缀，其余原样保留 */
function fileNameTitle(rel) {
  return (rel.split('/').pop() || '').replace(/\.md$/i, '').replace(/^\d{4}-\d{2}-\d{2}-/, '')
}

/** 数一下正文里的一级标题（跳过代码块） */
function countH1(content) {
  let inFence = false
  let count = 0
  for (const line of content.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence
    else if (!inFence && /^#\s/.test(line)) count++
  }
  return count
}

/** 数一下 $$ 围栏（跳过代码块），用于发现未闭合的公式 */
function countMathFences(content) {
  let inFence = false
  let count = 0
  for (const line of content.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence
    else if (!inFence && line.trim() === '$$') count++
  }
  return count
}

/** 文件名以 todo 开头的 Markdown 视为未完成草稿，不发布（不区分大小写）。 */
function isTodoNote(rel) {
  if (!/\.md$/i.test(rel)) return false
  const base = (rel.split('/').pop() || '').replace(/\.md$/i, '')
  return /^todo/i.test(base)
}

function main() {
  fs.mkdirSync(GEN, { recursive: true })
  const previous = ensureCleanOutDir()
  const contentDir = resolveContentDir()
  const ignoreFile = loadBlogIgnore(contentDir)
  const selection = createSelection(ignoreFile)
  const { files, skipped } = selection.collect(contentDir)

  if (files.length === 0) {
    throw new Error(
      `白名单没有匹配到任何文件。检查 ${ignoreFile.file} 里的路径（相对内容仓库根目录）。`,
    )
  }

  // 不允许往生成配置目录里塞内容；文件名以 todo 开头的笔记也不发布
  const todoNotes = files.filter(isTodoNote)
  const publishable = files.filter((rel) => {
    if (rel.startsWith('.quartz/') || rel.startsWith('.vitepress/')) {
      warn(`${rel} 落在生成目录里，已跳过`)
      return false
    }
    if (isTodoNote(rel)) return false
    return true
  })
  if (todoNotes.length) {
    warn(
      `${todoNotes.length} 个文件名以 todo 开头的笔记已跳过：${todoNotes
        .slice(0, 5)
        .join(', ')}${todoNotes.length > 5 ? ' …' : ''}`,
    )
  }

  const resolveNote = buildLinkIndex(publishable)

  // 根目录 index.md 会和生成的首页抢同一个路由
  const hasRootIndex = publishable.includes('index.md')
  if (hasRootIndex) {
    warn('内容仓库根目录的 index.md 与生成的首页冲突，已跳过；请改名（如 about.md）或移入子目录。')
  }

  const mdFiles = publishable.filter((rel) => /\.md$/i.test(rel))
  const assetFiles = publishable.filter((rel) => !/\.md$/i.test(rel))

  const posts = []
  const outputs = []

  for (const rel of mdFiles) {
    if (rel === 'index.md') continue
    const raw = fs.readFileSync(path.join(contentDir, rel), 'utf8')
    let parsed
    try {
      parsed = matter(raw)
    } catch (e) {
      warn(`${rel} frontmatter 解析失败：${e.message}`)
      parsed = { data: {}, content: raw }
    }

    // $$ 围栏不成对时，公式会把后面的标题/正文一起吞进数学模式。
    // 这里只告警，不改内容。
    const fenceCount = countMathFences(raw)
    if (fenceCount % 2 === 1) {
      warn(`${rel}: $$ 围栏有 ${fenceCount} 个（奇数），公式会吞掉后面的内容，建议在 Obsidian 里检查`)
    }

    const data = { ...parsed.data }
    if (data.draft === true) {
      warn(`${rel} 标记了 draft: true，已跳过`)
      continue
    }

    const bodyStart = parsed.content.replace(/^\s+/, '')
    const startsWithH1 = /^#\s+/.test(bodyStart)
    // 只有一个 H1 时，它就是页面标题；有多个 H1 时，它们是章节标题。
    const h1Count = countH1(bodyStart)
    const useOwnTitle = startsWithH1 && h1Count === 1
    const firstH1 = useOwnTitle ? (bodyStart.match(/^#\s+(.+)$/)?.[1] ?? '').trim() : ''
    const title =
      (typeof data.title === 'string' && data.title.trim()) ||
      firstH1 ||
      fileNameTitle(rel) ||
      titleFromFilename(rel)

    const date =
      normalizeDate(data.date) ||
      normalizeDate(data.created) ||
      normalizeDate(data.pubDate) ||
      normalizeDate(data.publishDate) ||
      normalizeDate(data.updated) ||
      dateFromFilename(rel)

    const { text, warnings: tw, missing } = transformBody(parsed.content, {
      currentRel: rel,
      resolveNote,
    })
    for (const t of tw) warn(`${rel}: ${t}`)
    for (const m of missing) warn(`${rel}: 双链 [[${m}]] 指向未发布文件，已降级`)

    const front = { ...data, title }
    if (date) {
      front.date = date
      // Quartz 的日期插件读 created/modified，不读 date。
      if (!front.created) front.created = date
      if (!front.modified) front.modified = normalizeDate(data.updated) || date
    }
    if (data.tags && !Array.isArray(data.tags)) front.tags = [data.tags]

    const normalized = normalizeHeadingLevels(text, { stripFirstH1: useOwnTitle })
    const body = matter.stringify(normalized, front)
    outputs.push(writeOut(rel, body))

    posts.push({
      rel,
      title,
      date,
      tags: Array.isArray(front.tags) ? front.tags.map(String) : [],
      section: sectionOf(rel),
      // Markdown 表格里用 .md 绝对路径，交给 Quartz 的 CrawlLinks 改写
      mdLink: `/${rel}`,
    })
  }

  // 附件原样复制
  for (const rel of assetFiles) {
    const abs = path.join(contentDir, rel)
    const dest = path.join(DOCS, rel)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.copyFileSync(abs, dest)
    outputs.push(rel)
  }

  const sorted = sortPosts(posts)
  const undated = posts.filter((p) => !p.date).map((p) => p.rel)
  if (undated.length) {
    warn(
      `${undated.length} 篇没有日期，排序会靠后。建议加 frontmatter date 或文件名用 YYYY-MM-DD- 前缀：${undated
        .slice(0, 5)
        .join(', ')}${undated.length > 5 ? ' …' : ''}`,
    )
  }

  const homepage = renderHomepage({ posts: sorted, site: SITE })
  const archive = renderArchive(sorted)

  outputs.push(writeOut('index.md', homepage))
  outputs.push(writeOut('archive.md', archive))

  const removed = removeStale(previous, outputs)
  fs.writeFileSync(
    path.join(GEN, 'files.json'),
    JSON.stringify({ files: outputs, generatedAt: new Date().toISOString() }, null, 2),
  )

  // 报告
  const bySection = new Map()
  for (const p of sorted) bySection.set(p.section, (bySection.get(p.section) ?? 0) + 1)

  console.log(`\n内容仓库：${contentDir}`)
  console.log(`白名单：  ${ignoreFile.file}`)
  console.log(`发布：    ${sorted.length} 篇笔记，${assetFiles.length} 个附件，${removed} 个旧文件已清理`)
  if (bySection.size) {
    console.log('分类：    ' + [...bySection.entries()].map(([k, v]) => `${k}(${v})`).join('  '))
  }
  if (skipped.length) console.log(`跳过：    ${skipped.length} 个符号链接`)

  if (warnings.length) {
    console.log(`\n⚠️  ${warnings.length} 条警告：`)
    for (const w of warnings) console.log(`   - ${w}`)
  } else {
    console.log('\n✅ 没有警告')
  }
  console.log('')
}

try {
  main()
} catch (e) {
  console.error(`\n❌ 同步失败：${e.message}\n`)
  process.exit(1)
}
