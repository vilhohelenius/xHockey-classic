const sidebar = document.getElementById("sidebar");
const backdrop = document.getElementById("backdrop");
const setSidebar = (open) => {
  sidebar.classList.toggle("open", open);
  backdrop.classList.toggle("open", open);
};
document.getElementById("sidebar-open").addEventListener("click", () => setSidebar(true));
document.getElementById("sidebar-close").addEventListener("click", () => setSidebar(false));
backdrop.addEventListener("click", () => setSidebar(false));
document.addEventListener("keydown", (e) => e.key === "Escape" && setSidebar(false));

document.getElementById("theme").addEventListener("change", (e) => {
  const theme = e.target.value;
  document.cookie = `theme=${theme}; Path=/; SameSite=Lax; Max-Age=${theme === "system" ? 0 : 31536000}`;
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
});

// Conference and division buttons: tick the whole group, or untick it if it is already ticked.
document.querySelectorAll("[data-teams]").forEach((button) =>
  button.addEventListener("click", () => {
    const teams = button.dataset.teams.split(" ");
    const boxes = [...button.form.querySelectorAll('input[name="team"]')].filter((box) => teams.includes(box.value));
    const check = !boxes.every((box) => box.checked);
    boxes.forEach((box) => (box.checked = check));
  }),
);

// Name suggestions only from three characters on.
const search = document.querySelector('input[list="player-names"]');
search?.addEventListener("input", () => {
  const list = search.list;
  if (search.value.trim().length < 3) list.replaceChildren();
  else if (!list.children.length) list.append(document.getElementById("all-names").content.cloneNode(true));
});

// Filters apply on change; the team checkboxes wait for their Apply button.
document.querySelector("form.table-filters")?.addEventListener("change", (e) => {
  if (e.target.name !== "team") e.target.form.requestSubmit();
});

// "Share image": the summary card drawn on a canvas from what the page shows, in the current theme.
const card = document.querySelector(".sc");
const share = document.querySelector(".sc-share");
if (card && share) {
  const loaded = new Map(); // fetched up front: sharing must follow the click without waiting
  const load = (img) => {
    const src = img.dataset.share;
    if (!loaded.has(src)) {
      const copy = new Image();
      copy.src = src;
      loaded.set(src, copy.decode().then(() => copy, () => null));
    }
    return loaded.get(src);
  };
  card.querySelectorAll("img[data-share]").forEach((img) => img.offsetParent && load(img));
  share.hidden = false;
  share.addEventListener("click", async () => {
    const images = await Promise.all([...card.querySelectorAll("img[data-share]")].filter((i) => i.offsetParent).map(async (i) => [i.className, await load(i)]));
    const canvas = drawCard(Object.fromEntries(images.map(([name, img]) => [name.includes("mug") ? "mug" : "logo", img])));
    canvas.toBlob(async (blob) => {
      const file = new File([blob], `${card.dataset.file} - xHockey.png`, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        try {
          return await navigator.share({ files: [file] });
        } catch (e) {
          if (e.name === "AbortError") return;
        }
      }
      const link = document.createElement("a");
      link.href = URL.createObjectURL(file);
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    });
  });

  function drawCard({ mug, logo }) {
    const W = 1080, pad = 48, inner = W - 2 * pad;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    const charts = card.querySelectorAll(".sc-chart").length;
    const H = (canvas.height = charts ? 1350 : 800); // the team card has no charts
    const c = canvas.getContext("2d");
    const css = (el) => getComputedStyle(el);
    const root = css(card), muted = css(card.querySelector(".sc-note")).color;
    const accent = root.borderTopColor, text = root.color;
    const display = (size) => `600 ${size}px Teko, Impact, sans-serif`;
    const body = (size) => `${size}px "Instrument Sans", sans-serif`;
    const write = (value, x, y, font, color, max, align = "left") => {
      c.font = font;
      c.fillStyle = color;
      c.textAlign = align;
      c.fillText(value, x, y, max);
    };
    const box = (x, y, w, h, color) => {
      c.fillStyle = color;
      c.beginPath();
      c.roundRect(x, y, w, h, [0, 0, 26, 0]);
      c.fill();
    };
    c.fillStyle = root.backgroundColor;
    c.fillRect(0, 0, W, H);
    c.fillStyle = accent;
    c.fillRect(0, 0, W, 14);

    if (mug) {
      c.save();
      c.beginPath();
      c.arc(pad + 76, 128, 76, 0, 2 * Math.PI);
      c.clip();
      c.fillStyle = css(card.querySelector(".sc-mug")).backgroundColor;
      c.fillRect(pad, 52, 152, 152);
      c.drawImage(mug, pad, 52, 152, 152);
      c.restore();
      c.strokeStyle = accent;
      c.lineWidth = 4;
      c.beginPath();
      c.arc(pad + 76, 128, 76, 0, 2 * Math.PI);
      c.stroke();
    }
    const crest = card.classList.contains("sc-team") && logo; // the team card leads with its logo
    const left = mug ? pad + 176 : crest ? pad + 204 : pad;
    write(card.querySelector("h1").textContent.toUpperCase(), left, 112, display(crest ? 62 : 70), text, W - left - (crest ? pad : 170));
    card.querySelectorAll(".sc-who p").forEach((p, i) => write(p.textContent, left, 152 + i * 34, body(24), muted, W - left - pad));
    if (crest) c.drawImage(logo, pad, 56, 180, 120);
    else if (logo) c.drawImage(logo, W - pad - 110, 52, 110, 74);

    const tiles = (all, columns, y, h, size) => {
      const w = (inner - 12 * (columns - 1)) / columns;
      all.forEach((tile, i) => {
        const x = pad + (i % columns) * (w + 12), top = y + Math.floor(i / columns) * (h + 12);
        const style = css(tile);
        box(x, top, w, h, style.backgroundColor);
        write(tile.querySelector("span").textContent, x + 16, top + 30, body(19), style.color, w - 24);
        write(tile.querySelector("b").textContent, x + 16, top + h - 16, display(size), style.color, w - 24);
      });
    };
    const head = [...card.querySelectorAll(".sc-hero div")];
    tiles(head, head.length, 232, 112, 66);
    let y = 352; // below the headline tiles
    card.querySelectorAll("h2").forEach((title) => {
      const group = title.nextElementSibling, all = [...group.children];
      const columns = Number(group.dataset.cols), h = group.classList.contains("sc-usage") ? 108 : 116;
      write(title.textContent.toUpperCase(), pad, y + 44, display(30), muted);
      tiles(all, columns, y + 58, h, h === 108 ? 58 : 60);
      y += 58 + Math.ceil(all.length / columns) * (h + 12) - 12;
    });

    card.querySelectorAll(".sc-chart").forEach((figure, i) => {
      const w = (inner - 24) / 2, x = pad + i * (w + 24), y = 900, k = w / 480; // fits both cards
      write(figure.querySelector("figcaption").textContent.toUpperCase(), x, y, display(30), text, w);
      c.save();
      c.translate(x, y + 14);
      c.scale(k, k);
      figure.querySelectorAll("svg > *").forEach((el) => {
        const n = (name) => Number(el.getAttribute(name)), style = css(el);
        c.setLineDash([]);
        if (el.tagName === "text") return write(el.textContent, n("x"), n("y"), body(17), muted, undefined, el.getAttribute("text-anchor") === "end" ? "right" : "center");
        c.strokeStyle = style.stroke;
        c.beginPath();
        if (el.tagName === "line") {
          c.lineWidth = 1;
          c.moveTo(n("x1"), n("y1"));
          c.lineTo(n("x2"), n("y2"));
        } else if (el.tagName === "circle") {
          c.lineWidth = 3;
          c.arc(n("cx"), n("cy"), 3, 0, 2 * Math.PI);
        } else {
          c.lineWidth = 4;
          if (style.strokeDasharray !== "none") c.setLineDash(style.strokeDasharray.split(/[ ,]+/).map(parseFloat));
          [...el.points].forEach((p, j) => (j ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
        }
        c.stroke();
      });
      c.restore();
      c.setLineDash([]);
      let kx = x;
      figure.querySelectorAll(".sc-key li").forEach((li) => {
        const line = figure.querySelector(`polyline.${li.className}`), style = css(line);
        c.strokeStyle = style.stroke;
        c.lineWidth = 4;
        c.setLineDash(style.strokeDasharray === "none" ? [] : style.strokeDasharray.split(/[ ,]+/).map(parseFloat));
        c.beginPath();
        c.moveTo(kx, y + 262);
        c.lineTo(kx + 30, y + 262);
        c.stroke();
        c.setLineDash([]);
        write(li.textContent, kx + 38, y + 268, body(18), text);
        kx += 54 + c.measureText(li.textContent).width;
      });
    });
    c.font = body(19);
    const lines = [""];
    for (const word of card.querySelector(".sc-note").textContent.split(" ")) {
      if (lines.at(-1) && c.measureText(`${lines.at(-1)} ${word}`).width > inner - 190) lines.push(word);
      else lines[lines.length - 1] += lines.at(-1) ? ` ${word}` : word;
    }
    lines.forEach((line, i) => write(line, pad, H - 52 - (lines.length - 1 - i) * 24, body(19), muted));
    write("xHockey", W - pad, H - 44, display(42), text, undefined, "right");
    return canvas;
  }
}

// Charts: a filter change swaps the section alone; without JavaScript the form's Apply button reloads the page.
document.documentElement.classList.add("js");
document.addEventListener("change", async (e) => {
  const form = e.target.closest?.("form.chart-filters");
  if (!form) return;
  const url = new URL(form.action);
  url.search = new URLSearchParams(new FormData(form));
  const section = form.closest("section");
  section.setAttribute("aria-busy", "true");
  url.searchParams.set("fragment", "1");
  const response = await fetch(url).catch(() => null);
  if (!response?.ok) return form.submit();
  const name = e.target.name;
  section.outerHTML = await response.text();
  document.querySelector(`form.chart-filters [name="${name}"]`)?.focus({ preventScroll: true });
  url.searchParams.delete("fragment");
  history.replaceState(null, "", url);
});
// A tapped point is marked and its numbers open in a box over the chart, on the side with more room.
const openPoint = (point, wrap) => {
  const box = wrap.querySelector(".ch-box");
  wrap.querySelector(".ch-on")?.classList.remove("ch-on");
  wrap.classList.toggle("ch-picked", !!point);
  box.hidden = !point;
  if (!point) return;
  point.classList.add("ch-on");
  point.parentNode.append(point); // drawn last, so on top
  box.querySelector("b").textContent = point.dataset.name;
  box.querySelector("ul").replaceChildren(...point.dataset.stats.split("|").map((text) => Object.assign(document.createElement("li"), { textContent: text })));
  box.querySelector("a").href = point.dataset.href;
  const at = point.querySelector(".ch-ring").getBoundingClientRect(), area = wrap.getBoundingClientRect();
  const x = at.left - area.left, y = at.top - area.top;
  const left = x + at.width / 2 < area.width / 2 ? x + at.width + 4 : x - box.offsetWidth - 4;
  box.style.left = `${Math.max(0, Math.min(left, area.width - box.offsetWidth))}px`;
  box.style.top = `${Math.max(0, Math.min(y + at.height / 2 - box.offsetHeight / 2, area.height - box.offsetHeight))}px`;
};
document.addEventListener("click", (e) => {
  const wrap = e.target.closest?.(".ch-wrap");
  if (!wrap || (e.target.closest(".ch-box") && !e.target.closest(".ch-close"))) return; // clicks in the box keep it open
  openPoint(e.target.closest(".ch-point"), wrap);
});
document.addEventListener("keydown", (e) => {
  const wrap = e.target.closest?.(".ch-wrap");
  if (!wrap) return;
  if (e.key === "Escape") openPoint(null, wrap);
  else if ((e.key === "Enter" || e.key === " ") && e.target.matches(".ch-point")) {
    e.preventDefault();
    openPoint(e.target, wrap);
    e.target.focus();
  }
});

// Open an ⓘ explanation under its button instead of mid screen (above it when there is no room below).
// Not CSS anchor positioning: not yet in every browser we serve.
document.addEventListener("toggle", (e) => {
  const pop = e.target;
  if (!pop.matches?.(".help-pop") || e.newState !== "open") return;
  const at = document.querySelector(`[popovertarget="${pop.id}"]`).getBoundingClientRect();
  const width = document.documentElement.clientWidth, height = window.innerHeight;
  pop.style.margin = "0";
  pop.style.inset = "auto";
  pop.style.left = `${Math.max(8, Math.min(at.left + at.width / 2 - pop.offsetWidth / 2, width - pop.offsetWidth - 8))}px`;
  const below = at.bottom + 4;
  pop.style.top = `${below + pop.offsetHeight > height - 8 ? Math.max(8, at.top - pop.offsetHeight - 4) : below}px`;
}, true);
// It does not follow its button, so scrolling closes it.
document.addEventListener("scroll", (e) => {
  const open = document.querySelector(".help-pop:popover-open");
  if (open && e.target !== open) open.hidePopover();
}, true);
