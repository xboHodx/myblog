import path from "path"
import { FilePath } from "./path"
import { globby } from "globby"

export function toPosixPath(fp: string): string {
  return fp.split(path.sep).join("/")
}

export async function glob(
  pattern: string,
  cwd: string,
  ignorePatterns: string[],
): Promise<FilePath[]> {
  const fps = (
    await globby(pattern, {
      cwd,
      ignore: ignorePatterns,
      // This repository generates docs/ from the private vault's .blogignore
      // whitelist, and .gitignore deliberately excludes that generated content.
      // Respecting .gitignore here would make Quartz see zero files; the
      // whitelist in scripts/sync.mjs is the access-control boundary instead.
      gitignore: false,
    })
  ).map(toPosixPath)
  return fps as FilePath[]
}
