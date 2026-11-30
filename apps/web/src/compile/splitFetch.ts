/**
 * Joins assets the build split into parts (apps/web/splitAssets.ts) so that static hosts with
 * a per-file size limit (Cloudflare: 25 MiB) can serve the in-browser compiler. @yowasp/clang
 * fetches its wasm and sysroot through the global fetch, so this wraps it in the compiler
 * worker. Without a manifest (dev server), every request passes straight through.
 */
type Manifest = Record<string, { parts: number; size: number }>;

const originalFetch = globalThis.fetch.bind(globalThis);
let manifest: Promise<Manifest> | null = null;

function loadManifest(): Promise<Manifest> {
  const url = new URL(`${import.meta.env.BASE_URL}split-assets.json`, self.location.origin);
  return originalFetch(url)
    .then((r) => (r.ok ? (r.json() as Promise<Manifest>) : {}))
    .catch(() => ({}));
}

async function joinedResponse(url: URL, entry: { parts: number; size: number }): Promise<Response> {
  const parts = await Promise.all(
    Array.from({ length: entry.parts }, (_, i) => originalFetch(`${url.href}.part${i}`)),
  );
  const bad = parts.find((r) => !r.ok || !r.body);
  if (bad) return new Response(null, { status: bad.status || 502, statusText: bad.statusText });
  let index = 0;
  let reader = parts[0]!.body!.getReader();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      for (;;) {
        const { done, value } = await reader.read();
        if (!done) {
          controller.enqueue(value);
          return;
        }
        if (++index >= parts.length) {
          controller.close();
          return;
        }
        reader = parts[index]!.body!.getReader();
      }
    },
  });
  const type = url.pathname.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream';
  return new Response(body, {
    status: 200,
    headers: { 'Content-Type': type, 'Content-Length': String(entry.size) },
  });
}

globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const href = input instanceof Request ? input.url : String(input);
  const url = new URL(href, self.location.href);
  if (url.origin === self.location.origin) {
    manifest ??= loadManifest();
    const entry = (await manifest)[url.pathname.split('/').pop() ?? ''];
    if (entry) return joinedResponse(url, entry);
  }
  return originalFetch(input, init);
};
