// App shell, adapted from Morning Hockey's _shared/layout.ts.

export const icon = (name: string) => `<svg class="ic" aria-hidden="true"><use href="/static/icons.svg#i-${name}"/></svg>`;

export const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Crossed sticks as the "x" of xHockey, with a puck between the blades.
const LOGO = `<span class="logo" role="img" aria-label="xHockey"><svg viewBox="20 18 70 82" aria-hidden="true"><path d="M28 24L47.8 51.4M62.1 71.1L70 82H86M82 24L40 82H24"/><ellipse cx="55" cy="92" rx="11" ry="5.5"/></svg><span aria-hidden="true">HOCKEY</span></span>`;

const NAV = [
  { key: "overview", href: "/", label: `${icon("chart")}Overview` },
  { key: "teams", href: "/teams", label: `${icon("jersey")}Teams` },
  { key: "players", href: "/players", label: `${icon("user")}Players` },
  { key: "lines", href: "/lines", label: `${icon("lines")}Lines` },
  { key: "goalies", href: "/goalies", label: `${icon("mask")}Goalies` },
  { key: "compare", href: "/compare", label: `${icon("chart")}Compare` },
  { key: "glossary", href: "/glossary", label: `${icon("info")}Glossary` },
];

export function page(request: Request, title: string, activePage: string, content: string): Response {
  const theme = /(?:^|;\s*)theme=(light|dark)/.exec(request.headers.get("Cookie") ?? "")?.[1];
  const links = NAV.map((i) => `<li><a href="${i.href}"${i.key === activePage ? ' class="active" aria-current="page"' : ""}>${i.label}</a></li>`).join("");
  const html = `<!doctype html>
<html lang="en"${theme ? ` data-theme="${theme}"` : ""}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · xHockey</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Teko:wght@500;600;700&family=Instrument+Sans:wght@400;500;600&display=swap">
<link rel="stylesheet" href="/static/style.css">
<link rel="icon" type="image/svg+xml" href="/static/favicon.svg">
<link rel="apple-touch-icon" href="/static/apple-touch-icon.png">
<meta name="apple-mobile-web-app-title" content="xHockey">
<meta name="theme-color" content="#0D0D0F">
</head>
<body>
<div class="app-shell">
  <div id="backdrop" class="backdrop"></div>
  <nav id="sidebar" class="sidebar" aria-label="Main menu">
    <div class="sidebar-header">
      <a class="brand" href="/">${LOGO}</a>
      <button id="sidebar-close" class="icon-btn" aria-label="Close menu">${icon("close")}</button>
    </div>
    <ul class="nav-list">${links}</ul>
    <label class="theme-picker">Theme
      <select id="theme">
        ${["system", "light", "dark"].map((t) => `<option value="${t}"${t === (theme ?? "system") ? " selected" : ""}>${t[0].toUpperCase()}${t.slice(1)}</option>`).join("")}
      </select>
    </label>
  </nav>
  <div class="main-column">
    <header class="topbar">
      <button id="sidebar-open" class="icon-btn" aria-label="Open menu">${icon("menu")}</button>
      <a class="topbar-title" href="/">${LOGO}</a>
    </header>
    <main>
      ${content}
      <footer class="site-footer">Data: NHL public APIs. Expected goals: <a href="https://github.com/vilhohelenius/xGoalBoost">xGoalBoost</a>. Not affiliated with or endorsed by the NHL.</footer>
    </main>
  </div>
</div>
<script src="/static/app.js"></script>
</body>
</html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } });
}
