import { loadQuartzConfig, loadQuartzLayout } from "./quartz/plugins/loader/config-loader"

/**
 * Where the site lives, without protocol or slashes.
 *
 * Precedence:
 *   1. SITE_ORIGIN (Actions variable; may include a path)
 *   2. BASE_PATH appended to SITE_ORIGIN / the default domain
 *   3. the custom domain used by this blog
 *
 * GitHub Pages project sites (no custom domain) should set SITE_ORIGIN to
 * `<owner>.github.io/<repo>` or just edit DEFAULT_BASE_URL below.
 */
const DEFAULT_BASE_URL = "blog.xbohodx.dpdns.org"

function normalise(value: string): string {
  return value.replace(/^https?:\/\//, "").replace(/^\/+/, "").replace(/\/+$/, "")
}

function detectBaseUrl(): string {
  const origin = process.env.SITE_ORIGIN ? normalise(process.env.SITE_ORIGIN) : DEFAULT_BASE_URL
  const prefix =
    process.env.BASE_PATH && process.env.BASE_PATH !== "/" ? normalise(process.env.BASE_PATH) : ""
  return prefix ? `${origin}/${prefix}` : origin
}

const config = await loadQuartzConfig()

if (process.env.SITE_TITLE) {
  config.configuration.pageTitle = process.env.SITE_TITLE
}
config.configuration.baseUrl = detectBaseUrl()

export default config
export const layout = await loadQuartzLayout()
