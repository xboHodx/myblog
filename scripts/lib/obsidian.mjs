/**
 * Obsidian 方言 → Quartz 能正确渲染的 Markdown。
 *
 * Quartz 自己就支持 Obsidian 的双链、嵌入、callout、==高亮==、%%注释%% 和公式，
 * 所以这里**只做白名单安全过滤**：
 *
 *   - 目标在已发布集合里 → 原样保留，让 Quartz 解析（锚点、别名、嵌入尺寸都由 Quartz 处理）
 *   - 目标不在白名单里   → 降级成纯文字 / 空字符串，绝不暴露未发布笔记的标题或路径
 *
 * 这是本站和「直接把 Obsidian 仓库丢给 Quartz」的关键区别。
 */
import path from 'node:path'

const posix = path.posix
const lower = (s) => s.toLowerCase()

const stripExt = (p) => p.replace(/\.md$/i, '')
const looksLikeMd = (p) => /\.md$/i.test(p)

/** 需要 URL 转义（空格、括号）时才用 <> 包起来，其余保持原样，中文路径没问题。 */
const mdLinkTarget = (target) => (/[\s()]/.test(target) ? `<${target}>` : target)

const relFrom = (fromRel, toRel) => {
  const r = posix.relative(posix.dirname(fromRel), toRel)
  return r.startsWith('.') ? r : `./${r}`
}

/** 建立"笔记名 → 文件路径"的索引，供 [[双链]] 解析。 */
export function buildLinkIndex(files) {
  const notesByFull = new Map()
  const notesByBase = new Map()
  const assetsByFull = new Map()
  const assetsByBase = new Map()

  for (const rel of files) {
    if (looksLikeMd(rel)) {
      const full = lower(stripExt(rel))
      notesByFull.set(full, rel)
      const base = lower(posix.basename(stripExt(rel)))
      if (!notesByBase.has(base)) notesByBase.set(base, [])
      notesByBase.get(base).push(rel)
    } else {
      assetsByFull.set(lower(rel), rel)
      const base = lower(posix.basename(rel))
      if (!assetsByBase.has(base)) assetsByBase.set(base, [])
      assetsByBase.get(base).push(rel)
    }
  }

  const pick = (candidates) => [...candidates].sort((a, b) => a.length - b.length)[0]

  /**
   * @returns {{kind:'note'|'asset', rel:string, ambiguous?:boolean} | null}
   */
  return function resolve(target) {
    const raw = target.trim()
    if (!raw) return null

    if (looksLikeMd(raw) || !posix.extname(raw)) {
      const noExt = lower(stripExt(raw))
      if (notesByFull.has(noExt)) {
        return { kind: 'note', rel: notesByFull.get(noExt) }
      }
      if (notesByFull.has(lower(`${noExt}.md`))) {
        return { kind: 'note', rel: notesByFull.get(lower(`${noExt}.md`)) }
      }
    }

    if (assetsByFull.has(lower(raw))) {
      return { kind: 'asset', rel: assetsByFull.get(lower(raw)) }
    }

    // 只写了文件名：Obsidian 全库唯一匹配
    const noteBase = lower(stripExt(posix.basename(raw)))
    const noteHits = notesByBase.get(noteBase)
    if (noteHits?.length) {
      return { kind: 'note', rel: pick(noteHits), ambiguous: noteHits.length > 1 }
    }

    const assetBase = lower(posix.basename(raw))
    const assetHits = assetsByBase.get(assetBase)
    if (assetHits?.length) {
      return { kind: 'asset', rel: pick(assetHits), ambiguous: assetHits.length > 1 }
    }

    return null
  }
}

/** 处理 ![[...]] / [[...]]，返回 { text, warnings, missing } */
export function transformBody(body, { currentRel, resolveNote }) {
  const warnings = []
  const missing = []
  let text = body

  // 1. 删除 Obsidian 注释。先删注释，避免注释里的双链被当成正文处理。
  text = text.replace(/%%[\s\S]*?%%/g, '')

  // 2. 嵌入 ![[...]]：图片/附件原样交给 Quartz；笔记嵌入仍降级成链接。
  text = text.replace(/!\[\[([^\]\n]+?)\]\]/g, (whole, inner) => {
    const [targetRaw] = inner.split('|')
    const target = targetRaw.trim()
    const notePart = target.split('#')[0].trim()
    const hit = resolveNote(notePart)

    if (!hit) {
      missing.push(inner)
      return ''
    }
    if (hit.kind === 'note') {
      warnings.push(`![[${inner}]] 是笔记嵌入，已降级为链接`)
      if (hit.rel === currentRel) return ''
      const url = mdLinkTarget(relFrom(currentRel, hit.rel))
      return `[${posix.basename(stripExt(hit.rel))}](${url})`
    }

    // 附件：保留 Obsidian 写法，Quartz 会处理路径和 |200 宽度语法。
    return whole
  })

  // 3. 普通双链：已发布的原样保留（Quartz 负责解析锚点和别名），
  //    未发布的只保留可见文字，不输出链接目标。
  text = text.replace(/(?<!!)\[\[([^\]\n]+?)\]\]/g, (whole, inner) => {
    const [targetRaw, ...rest] = inner.split('|')
    const target = targetRaw.trim()
    const alias = rest.join('|').trim()
    const [notePartRaw] = target.split('#')
    const notePart = notePartRaw.trim()
    const hit = notePart ? resolveNote(notePart) : null

    if (notePart && !hit) {
      missing.push(inner)
      return alias || posix.basename(stripExt(notePart))
    }

    return whole
  })

  return { text, warnings, missing }
}
