# myblog

Quartz 5 博客，内容来自**私有仓库**，通过 GitHub Actions 同步后发布到 GitHub Pages。

私有仓库里放 `.blogignore` 作为**发布白名单**：写进去的才发布，没写的一律不发布。

---

## 目录结构

```
.
├── .github/workflows/deploy.yml   # 拉私有仓库 → 同步 → 构建 → 发 Pages
├── quartz/                        # Quartz 5.4.2 源码（vendored，随仓库提交）
├── quartz.config.yaml             # 站点配置（标题/主题/插件）
├── quartz.ts                      # 构建时注入 SITE_TITLE / SITE_ORIGIN / BASE_PATH
├── quartz/styles/custom.scss      # 自定义样式
├── scripts/
│   ├── sync.mjs                   # 白名单 → docs/ + 首页/归档
│   ├── verify.mjs                 # 冒烟测试：确认草稿没被发布
│   ├── preview.mjs                # 本地预览构建产物
│   └── lib/{blogignore,obsidian,render}.mjs
├── docs/                          # 由 sync 生成，已 gitignore（内容不在 git 里）
│   ├── .quartz/generated/         # sync 的文件清单，已 gitignore
│   └── .vitepress/dist/           # 构建产物，仅沿用旧路径，和 VitePress 无关
├── examples/
│   ├── fixture-vault/             # 测试用假仓库（Obsidian 结构）
│   └── private-repo-notify.yml    # 放到私有仓库的触发 workflow
└── .blogignore.example            # 白名单模板
```

## 一次性配置

### 1. 私有内容仓库

放一个 `.blogignore` 在**仓库根目录**（可以从 `.blogignore.example` 复制）：

```gitignore
# 写进来的才发布
posts/
notes/
attachments/
about.md

# 白名单里的例外
!notes/private/
```

> 这个文件缺失时构建会直接失败，这是故意的：宁可流水线红，也不要"没规则=全发布"。

### 2. 博客仓库的变量和密钥

Settings → Secrets and variables → Actions：

| 类型 | 名称 | 必填 | 值 |
| --- | --- | --- | --- |
| Variable | `CONTENT_REPO` | ✅ | `你的用户名/私有内容仓库` |
| Secret | `CONTENT_TOKEN` | ✅ | 能**只读**访问私有内容仓库的 PAT |
| Variable | `BASE_PATH` | 可选 | 站点子路径，例如 `myblog`。有自定义域名时不用填 |
| Variable | `SITE_TITLE` | 建议 | 站点名，默认「xboHodx's NoteBook」 |
| Variable | `SITE_TAGLINE` | 可选 | 副标题 |
| Variable | `SITE_TEXT` | 可选 | 首页正文 |
| Variable | `SITE_ORIGIN` | 可选 | 站点域名（可带子路径），用于 sitemap/RSS/CNAME；默认取 `quartz.ts` 里的 `blog.xbohodx.dpdns.org` |
| Variable | `CONTENT_REF` | 可选 | 内容仓库分支；不填就跟随该仓库的默认分支 |

`CONTENT_TOKEN` 建议用 fine-grained PAT，只授权那一个私有仓库，权限只给 `Contents: Read`。

`SITE_TITLE` 会同时用于首页和浏览器标题；`SITE_ORIGIN` / `BASE_PATH` 只在构建阶段读取。

### 3. 打开 Pages

Settings → Pages → Source 选 **GitHub Actions**。（不要选 "Deploy from a branch"。）

### 4. 私有仓库 push 后自动触发

默认情况下，往私有仓库 push **不会**触发博客仓库的 workflow。需要两个仓库各配一次：

1. 把 `examples/private-repo-notify.yml` 复制到私有仓库的 `.github/workflows/notify-blog.yml`
2. 私有仓库配：
   - 变量 `BLOG_REPO` = `你的用户名/myblog`
   - secret `BLOG_DISPATCH_TOKEN` = 能对**博客仓库**发 dispatch 的 PAT（细粒度：只选博客仓库，`Contents: Read and write`；经典 PAT：`repo`）

它通过 `repository_dispatch`（事件类型 `content-update`）触发 `deploy.yml`。注意 dispatch 只认**默认分支**上的 workflow 文件，所以 `deploy.yml` 要先合进 `main`。

### 5. 自定义域名

站点域名写在 `quartz.ts` 的 `DEFAULT_BASE_URL`（默认 `blog.xbohodx.dpdns.org`）。构建时：

1. Quartz 的 CNAME 插件会把它写进产物根目录的 `CNAME`
2. sitemap / RSS 的绝对地址跟着换
3. Pages 的 Custom domain 也要在仓库 Settings → Pages 里配一次

临时换域名/预览环境可以直接设 `SITE_ORIGIN=example.com`，优先级高于默认值。不要带 `https://`。

## 本地开发

```bash
npm install

# 指向你的私有仓库（clone 到 content/ 的话可以省略 CONTENT_DIR）
CONTENT_DIR=/path/to/private-vault npm run sync
npm run dev            # http://localhost:8080
# 若热更新端口 3001 被占用：npm run dev -- --wsPort 3002

npm run verify         # 白名单冒烟测试，不需要真实仓库
npm run docs:build     # 产物在 docs/.vitepress/dist
npm run preview        # http://localhost:4173 预览构建产物
```

`npm run sync` 会：

1. 读 `$CONTENT_DIR/.blogignore`
2. 只把白名单命中的文件复制进 `docs/`（保留 Obsidian 双链/嵌入/callout，附件原样复制）
3. 生成 `docs/index.md`（首页）和 `docs/archive.md`（归档）
4. 把未发布笔记的双链降级成纯文字，避免泄露标题
5. 写 `docs/.quartz/generated/files.json`，并删掉上一次生成、这次不再生成的文件
6. 删除附件、草稿等从白名单移除的文件，不会残留

分类目录不再生成 `index.md`，由 Quartz 的 FolderPage 自动出目录页；首页/归档以外的导航交给 Quartz Explorer、搜索、图谱和反向链接。

## `.blogignore` 语义

和 `.gitignore` **语法相同、方向相反**：

| 写法 | 含义 |
| --- | --- |
| `posts/` | 发布整个目录 |
| `notes/*.md` | 发布匹配的文件 |
| `!notes/private/` | 从白名单里剔除 |
| `# 注释` | 忽略 |

下面这些永远不发布，即使白名单里写了：`.git`、`.github`、`.obsidian`、`.trash`、`node_modules`、`.blogignore`、`.DS_Store`、符号链接。

## Obsidian 语法

Quartz 原生支持，`sync` 不再把方言翻译成别的框架的语法：

| 写法 | 结果 |
| --- | --- |
| `[[笔记]]`、`[[笔记\|别名]]`、`[[笔记#标题]]` | Quartz 站内链接，锚点用 GitHub 风格 |
| `![[图片.png]]`、`![[图片.png\|300]]` | 图片，宽度语法由 Quartz 处理 |
| `![[笔记]]` | 笔记嵌入降级为链接（避免重复标题/锚点） |
| `%%注释%%` | 删除 |
| `==高亮==` | `<mark>` |
| `> [!note]` / `[!warning]` 等 | Quartz 原生 callout |
| `$$...$$`、`$...$` | KaTeX 在构建期渲染 |

**指向白名单之外的双链会被降级成纯文本**——否则等于把未发布笔记的标题泄露到公开站点上。构建时会打警告，方便你判断是"忘了加白名单"还是"本来就不该链"。

Quartz 的 glob 默认会读取 `.gitignore`，而 `docs/` 内容是被故意忽略的，所以 `quartz/util/glob.ts` 里关掉了 `gitignore` 选项。**升级 Quartz 时必须重新打这个补丁**，否则构建会提示 `Found 0 input files`。

## 已知取舍

- **文章日期**：Quartz 的日期插件读 `created` / `modified`，sync 会把 `date` 同步过去；没有日期的笔记在归档里排最后。Quartz 的 content-meta 已关闭，避免所有无日期笔记都显示构建时间。
- **URL 变了**：Quartz 5 会把路径小写化、把空格换成连字符，例如 `/CPU/缩写对照表.html` → `/cpu/缩写对照表`。大写旧地址 Quartz 会自动生成跳转页；原本全小写且含空格的少数旧地址会 404。
- **没有顶部导航条**：用 Quartz 的左侧 Explorer、搜索、图谱、反向链接。
- **图片必须在白名单里**，否则站点上是裂图。
- **根目录的 `index.md` 会被跳过**，因为首页是自动生成的；想发就改名成 `about.md`。
- **`draft: true`** 的笔记即使命中白名单也会跳过。
- **文件名以 `todo` 开头**（不区分大小写，如 `todo-ideas.md`、`TODO-list.md`）的笔记会被 sync 直接跳过，不发布、不进入归档，也不参与双链解析。
- **手写相对链接**请用 `.md` 结尾，Quartz 会改写成正确 URL；内部链接不要带 `.html`。
- **构建产物路径**仍是 `docs/.vitepress/dist`，只是为了不改编排好的 Pages workflow，目录名没有别的含义。

## 排查

| 现象 | 原因 |
| --- | --- |
| `Found 0 input files` | `quartz/util/glob.ts` 的 `gitignore: false` 补丁被升级覆盖了 |
| `找不到 .../.blogignore` | 私有仓库根目录缺文件，或 `CONTENT_DIR` 指错了 |
| `Input required and not supplied: token` | `CONTENT_TOKEN` 没配，或 PAT 过期/没授权该仓库 |
| `白名单没有匹配到任何文件` | 规则里的路径不是相对内容仓库根目录 |
| 页面 404 | `SITE_ORIGIN` / `BASE_PATH` 与仓库名不一致 |
| 部署没触发 | 私有仓库的 dispatch workflow 没配，或 `deploy.yml` 不在默认分支 |
| 自定义域名不对 | Pages 设置里的 Custom domain，或 `quartz.ts` 的 `DEFAULT_BASE_URL` |

## 升级 Quartz

当前 vendored 版本是 **5.4.2**（Quartz 5 要求 Node ≥ 22.22）。

1. 从 <https://github.com/jackyzha0/quartz> 取新版本
2. 覆盖 `quartz/`、`quartz.config.default.yaml`、`globals.d.ts`、`index.d.ts`、`tsconfig.json`
3. 合并新版 `package.json` 的 dependencies / devDependencies（不要覆盖本站的 scripts 和 `version`）
4. **重新应用 `quartz/util/glob.ts` 的 `gitignore: false` 补丁**
5. `npm install && npm run verify && npm run docs:build`
