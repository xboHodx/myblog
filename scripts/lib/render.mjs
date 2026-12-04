/**
 * 由"已发布笔记"生成 Quartz 的首页和归档页。
 *
 * 导航交给 Quartz 自己的 Explorer，不再生成 VitePress 的 nav/sidebar 数据。
 */

const UNCATEGORIZED = '未分类'

const pad = (n) => String(n).padStart(2, '0')

/** 把各种来源的日期统一成 YYYY-MM-DD，拿不到就返回 null。 */
export function normalizeDate(value) {
  if (value === undefined || value === null || value === '') return null
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`
  }
  const s = String(value).trim()
  const m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`
  const d = new Date(s)
  if (!Number.isNaN(d.getTime())) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  }
  return null
}

export function dateFromFilename(rel) {
  const base = rel.split('/').pop() || ''
  const m = base.match(/^(\d{4})-(\d{2})-(\d{2})-/)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null
}

/**
 * 文件名 → 可读标题：去日期前缀、去扩展名、连字符换空格。
 * 下划线保留：condition_variable 这种技术名词换成空格反而变味。
 */
export function titleFromFilename(rel) {
  return (rel.split('/').pop() || '')
    .replace(/\.md$/i, '')
    .replace(/^\d{4}-\d{2}-\d{2}-/, '')
    .replace(/-+/g, ' ')
    .trim()
}

export const sectionOf = (rel) => (rel.includes('/') ? rel.split('/')[0] : UNCATEGORIZED)

/** 按日期倒序；没有日期的排最后，再按标题。 */
export function sortPosts(posts) {
  return [...posts].sort((a, b) => {
    if (a.date && b.date) return b.date.localeCompare(a.date) || a.title.localeCompare(b.title)
    if (a.date) return -1
    if (b.date) return 1
    return a.title.localeCompare(b.title)
  })
}

const esc = (s) => String(s).replace(/[|\\]/g, (c) => `\\${c}`).replace(/\n/g, ' ')

const mdTarget = (t) => (/[\s()]/.test(t) ? `<${t}>` : t)
const linkCell = (p) => `[${esc(p.title)}](${mdTarget(p.mdLink)})`

/** YAML frontmatter 里的字符串：统一用 JSON 双引号转义，中文不必转成 \u。 */
const yamlString = (s) => JSON.stringify(String(s))

/** 首页：站点标题 + 一句简介 + 归档入口。不使用 VitePress 的 hero/卡片。 */
export function renderHomepage({ posts, site }) {
  const intro = site.text || site.tagline || ''
  return `---
title: ${yamlString(site.title)}
description: ${yamlString(site.tagline ?? '')}
---

${intro}

共 ${posts.length} 篇笔记。[全部文章](/archive.md)
`
}

/** 归档页：按年份分组 */
export function renderArchive(posts) {
  const byYear = new Map()
  for (const p of posts) {
    const year = p.date ? p.date.slice(0, 4) : '未标日期'
    if (!byYear.has(year)) byYear.set(year, [])
    byYear.get(year).push(p)
  }
  const years = [...byYear.keys()].sort((a, b) => b.localeCompare(a))

  const body = years
    .map((y) => {
      const rows = byYear
        .get(y)
        .map((p) => `| ${p.date?.slice(5) ?? '—'} | ${linkCell(p)} | ${esc(p.section)} |`)
        .join('\n')
      return `## ${y}\n\n| 日期 | 标题 | 分类 |\n| --- | --- | --- |\n${rows}`
    })
    .join('\n\n')

  return `---
title: 全部文章
---

共 ${posts.length} 篇。

${body || '还没有文章。'}
`
}

/** 归档页：按年份分组 */
