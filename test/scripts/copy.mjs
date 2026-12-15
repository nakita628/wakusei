import { copyFileSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'

/**
 * Copies a directory tree file by file, following links: the `overlay` of a case may be a
 * link to a tree several cases share. `fs.cpSync` is not used: on some mounted filesystems
 * (a devcontainer's host bind mount) it leaves the copies without their read bits, and
 * everything that reads them afterwards fails with EACCES.
 */
export function copyTree(from, to) {
  mkdirSync(to, { recursive: true })
  for (const name of readdirSync(from)) {
    const source = path.join(from, name)
    const target = path.join(to, name)
    if (statSync(source).isDirectory()) copyTree(source, target)
    else copyFileSync(source, target)
  }
}
