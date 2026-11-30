import { closeSync, openSync, readSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

/** Cloudflare Workers/Pages refuse static files over 25 MiB; split anything above this. */
const SPLIT_ABOVE = 24 * 1024 * 1024;
const PART_SIZE = 20 * 1024 * 1024;

/** Written next to index.html: { "<asset file name>": { parts, size } }. */
export const SPLIT_MANIFEST = 'split-assets.json';

/**
 * Splits oversized build assets (the in-browser compiler's 71 MB LLVM wasm and 28 MB sysroot)
 * into `<name>.part<i>` files plus a manifest. The compiler worker's fetch shim
 * (src/compile/splitFetch.ts) joins them again, so static hosts with a per-file limit work.
 */
export function splitLargeAssets(): Plugin {
  let outDir = 'dist';
  return {
    name: 'split-large-assets',
    apply: 'build',
    configResolved(config) {
      outDir = join(config.root, config.build.outDir);
    },
    writeBundle(_options, bundle) {
      const manifest: Record<string, { parts: number; size: number }> = {};
      for (const fileName of Object.keys(bundle)) {
        const path = join(outDir, fileName);
        const size = statSync(path).size;
        if (size <= SPLIT_ABOVE) continue;
        const fd = openSync(path, 'r');
        const buf = Buffer.alloc(PART_SIZE);
        let parts = 0;
        for (let offset = 0; offset < size; offset += PART_SIZE) {
          const n = readSync(fd, buf, 0, PART_SIZE, offset);
          writeFileSync(`${path}.part${parts++}`, buf.subarray(0, n));
        }
        closeSync(fd);
        rmSync(path);
        manifest[fileName.split('/').pop()!] = { parts, size };
      }
      writeFileSync(join(outDir, SPLIT_MANIFEST), JSON.stringify(manifest, null, 2));
    },
  };
}
