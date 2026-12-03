// The NHL's headshots and logos from our own origin: its asset host sends no CORS headers, so a canvas
// could not save a card that draws them. Only these two kinds of path are passed through.
const ALLOWED: [RegExp, (m: RegExpExecArray) => string, string][] = [
  [/^mug\/(\d{8})\/([A-Z]{3})\/(\d+)\.png$/, (m) => `mugs/nhl/${m[1]}/${m[2]}/${m[3]}.png`, "image/png"],
  [/^logo\/([A-Z]{3}_(?:light|dark))\.svg$/, (m) => `logos/nhl/svg/${m[1]}.svg`, "image/svg+xml"],
];

export const onRequestGet: PagesFunction = async ({ params }) => {
  const path = [params.path].flat().join("/");
  for (const [pattern, target, type] of ALLOWED) {
    const match = pattern.exec(path);
    if (!match) continue;
    const upstream = await fetch(`https://assets.nhle.com/${target(match)}`, { headers: { "User-Agent": "xhockey" }, cf: { cacheTtl: 86400 } });
    if (!upstream.ok) break;
    return new Response(upstream.body, { headers: {
      "content-type": type, "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff",
      // an SVG opened on its own must not run anything on our origin
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    } });
  }
  return new Response("Not found", { status: 404 });
};
