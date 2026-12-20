"use strict";
const { discord, modes } = window.TENTIERS;
const TIERS = ["LT5", "HT5", "LT4", "HT4", "LT3", "HT3", "LT2", "HT2", "LT1", "HT1"]; // lowest first
const MODE_NAMES = Object.fromEntries(modes);
const PAGE = 50;

document.querySelectorAll("[data-discord]").forEach((link) => { link.href = discord; });

/** el("li", {class: "x"}, child, "text"). Names only ever go in as text, never as HTML. */
function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (value != null) node.setAttribute(key, value);
  }
  node.append(...children.filter((child) => child != null));
  return node;
}

const BLANK = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
const head = (uuid, size) => el("img", {
  onerror: (event) => { if (event.target.src !== BLANK) event.target.src = BLANK; }, // plain square instead
  class: "head", src: `https://mc-heads.net/avatar/${encodeURIComponent(uuid)}/${size * 2}`,
  width: size, height: size, alt: "", loading: "lazy",
});
const modeIcon = (id) => el("img", { src: `assets/icons/${id}.svg`, width: 24, height: 24, alt: "" });

/**
 * A scheduled job saves the tiers in the repository. On github.io they are read straight from there,
 * so new tiers don't have to wait for the site to be published again.
 */
async function loadPlayers() {
  const sources = ["data/tiers.json"];
  const owner = location.hostname.match(/^([\w-]+)\.github\.io$/);
  if (owner) {
    const repository = location.pathname.split("/")[1] || location.hostname;
    // The first one is at most a minute old but limits visitors, the second can be five minutes old.
    sources.unshift(`https://api.github.com/repos/${owner[1]}/${repository}/contents/data/tiers.json`,
      `https://raw.githubusercontent.com/${owner[1]}/${repository}/HEAD/data/tiers.json`);
  }
  for (const source of sources) {
    try {
      const headers = source.includes("api.github.com") ? { Accept: "application/vnd.github.raw+json" } : {};
      const response = await fetch(source, { cache: "no-cache", headers });
      if (!response.ok) continue;
      const { players } = await response.json();
      return Object.entries(players)
        .map(([uuid, player]) => ({ uuid, ...player }))
        .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name))
        .map((player, i) => ({ ...player, place: i + 1 }));
    } catch { /* try the next one */ }
  }
  return null;
}

function drawStairs(players) {
  document.getElementById("stairs").replaceChildren(...TIERS.map((tier) => {
    const here = players.filter((player) => player.best === tier);
    return el("li", { class: `step ${tier.toLowerCase()}` },
      el("span", { class: "heads" }, ...here.slice(0, 3).map((player) => head(player.uuid, 40))),
      el("b", {}, tier),
      here.length ? el("span", { class: "count" }, `${here.length} ${here.length === 1 ? "player" : "players"}`) : null);
  }));
}

function drawOverall(players) {
  return el("ol", { class: "rows" }, ...players.map((player) => el("li", { class: "row" },
    el("span", { class: "place" }, player.place),
    head(player.uuid, 44),
    el("span", { class: "who" }, el("b", {}, player.name), el("span", {}, `${player.points} ${player.points === 1 ? "point" : "points"}`)),
    el("ul", { class: "chips" }, ...modes.filter(([id]) => player.tiers[id]).map(([id, name]) =>
      el("li", { class: `chip ${player.tiers[id].toLowerCase()}`, title: name },
        modeIcon(id), el("span", { class: "sr" }, name), player.tiers[id]))))));
}

function drawMode(players, mode) {
  return el("div", { class: "columns" }, ...[1, 2, 3, 4, 5].map((number) => {
    const inTier = ["HT", "LT"].flatMap((half) => players.filter((player) => player.tiers[mode] === half + number));
    return el("section", { class: `column ht${number}` }, el("h3", {}, `Tier ${number}`),
      inTier.length
        ? el("ul", {}, ...inTier.map((player) => el("li", {}, head(player.uuid, 28), el("span", {}, player.name),
          el("b", { class: `mark ${player.tiers[mode].toLowerCase()}` }, player.tiers[mode]))))
        : el("p", {}, "Nobody yet"));
  }));
}

async function start() {
  const results = document.getElementById("results");
  if (!results) return; // the download page has no leaderboard
  const search = document.getElementById("search");
  const tabs = document.getElementById("modes");
  drawStairs([]);

  const everyone = await loadPlayers();
  if (!everyone) {
    results.replaceChildren(el("p", { class: "empty" }, "The tiers didn't load. Refresh the page to try again."));
    return;
  }
  drawStairs(everyone);
  let shown = PAGE;

  function draw() {
    const hash = location.hash.slice(1);
    const mode = MODE_NAMES[hash] ? hash : "overall";
    const query = search.value.trim();
    for (const tab of tabs.children) tab.setAttribute("aria-pressed", String(tab.dataset.mode === mode));
    const players = everyone.filter((player) => player.name.toLowerCase().includes(query.toLowerCase())
      && (mode === "overall" || player.tiers[mode]));
    if (!players.length) {
      const message = query ? `No player called "${query}" here.`
        : mode === "overall" ? "Nobody is ranked yet. The first spot is open."
          : `Nobody has a ${MODE_NAMES[mode]} tier yet. The first spot is open.`;
      results.replaceChildren(el("div", { class: "empty" }, el("p", {}, message),
        query ? null : el("a", { class: "button", href: discord }, "Get tested first")));
      return;
    }
    results.replaceChildren(mode === "overall" ? drawOverall(players.slice(0, shown)) : drawMode(players, mode));
    if (mode === "overall" && players.length > shown) {
      results.append(el("button", { class: "button quiet more", type: "button", onclick: () => { shown += PAGE; draw(); } },
        "Show more players"));
    }
  }

  tabs.replaceChildren(...[["overall", "Overall"], ...modes].map(([id, name]) => el("button", {
    type: "button", "data-mode": id, "aria-pressed": "false",
    onclick: () => {
      history.replaceState(null, "", id === "overall" ? location.pathname : `#${id}`);
      draw();
    },
  }, id === "overall" ? null : modeIcon(id), name)));
  search.addEventListener("input", () => { shown = PAGE; draw(); });
  addEventListener("hashchange", draw);
  draw();
  if (MODE_NAMES[location.hash.slice(1)]) document.getElementById("leaderboard").scrollIntoView();
}

start();
