import spendGrip from './builtin/spend-grip.html?raw'
import { installModule, listModules, refreshModules, type ModuleManifest } from './api'
import { manifestFromHtml } from '../widgets/runtime'

/**
 * Sandboxed modules that ship with the app. Each is one HTML file with its manifest inside;
 * `<!--bw:lib name-->` marks where a library it bundles goes. The libraries are big, so they
 * are only loaded when a module is installed or updated, not on every start.
 */
const BUILTIN = [spendGrip]

const LIBS: Record<string, () => Promise<{ default: string }>> = {
  pdfjs: () => import('pdfjs-dist/build/pdf.min.js?raw'),
  'pdfjs-worker': () => import('pdfjs-dist/build/pdf.worker.min.js?raw'),
  exceljs: () => import('exceljs/dist/exceljs.bare.min.js?raw'),
}

/**
 * Put the libraries in as `<script type="text/plain">`: parsed as text, so they cost nothing
 * until the module runs one (it copies the text into a real script when it needs it).
 */
export async function withLibraries(html: string): Promise<string> {
  const names = [...html.matchAll(/<!--bw:lib ([\w-]+)-->/g)].map((m) => m[1])
  let out = html
  for (const name of new Set(names)) {
    const load = LIBS[name]
    if (!load) throw new Error(`unknown library ${name}`)
    const code = (await load()).default.replace(/<\/(script)/gi, '<\\/$1')
    out = out.split(`<!--bw:lib ${name}-->`).join(`<script type="text/plain" data-lib="${name}">${code}</script>`)
  }
  return out
}

/** Install (or update, when its version changes) the built-in sandboxed modules. */
export async function registerBuiltinModules() {
  const have = new Map((await listModules()).map((m) => [m.manifest.id, m]))
  for (const html of BUILTIN) {
    const manifest = manifestFromHtml(html, 'module') as ModuleManifest
    const old = have.get(manifest.id)
    if (old && old.builtin && old.manifest.version === manifest.version) continue
    await installModule(manifest, await withLibraries(html), true)
  }
  await refreshModules()
}
