const byId = id => document.getElementById(id);
const timeline = byId("timeline");
const statusText = byId("status");
const query = byId("query");
const toggle = byId("toggle");
const search = byId("search");
const cache = new Map();
let years = [];
let revision = 0;
let noticeTimer;

const chineseDateFormatter = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: false,
  timeZone: "Asia/Shanghai",
});

const legacySiteOrigin = "https://crazy.smallyu.net";
let markdownConfigured = false;


function dateParts(value) {
  return Object.fromEntries(
    chineseDateFormatter.formatToParts(new Date(value)).map(part => [part.type, part.value]),
  );
}

function renderMarkdown(markdown) {
  if (!window.marked) return markdown || "";
  if (!markdownConfigured) {
    marked.setOptions({
      breaks: true,
      gfm: true,
      headerIds: false,
      mangle: false,
    });
    markdownConfigured = true;
  }

  const template = document.createElement("template");
  template.innerHTML = marked.parse(markdown || "");

  for (const link of template.content.querySelectorAll('a[href^="/"]')) {
    link.href = `${legacySiteOrigin}${link.getAttribute("href")}`;
  }

  for (const image of template.content.querySelectorAll('img[src^="/"]')) {
    image.src = `${legacySiteOrigin}${image.getAttribute("src")}`;
  }

  return template.innerHTML;
}

async function loadJson(path) {
  const response = await fetch(path, { cache: "no-cache" });
  if (!response.ok) throw new Error(`Failed to load ${path}`);
  return response.json();
}

function loadYear(year) {
  if (!cache.has(year)) {
    const request = loadJson(`./data/${year}.json`).then(items => {
      items.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      // Assign the original annual permalink before filtering search results.
      return items.map((item, index) => ({
        ...item, anchor: `${year}-${items.length - index}`,
        text: (item.body || "").toLowerCase(),
      }));
    }).catch(error => {
      cache.delete(year);
      throw error;
    });
    cache.set(year, request);
  }
  return cache.get(year);
}

// Group the visible posts so a month jump always lands on a matching entry.
function showMonths(nav, entries) {
  nav.querySelector('.months')?.remove();
  const selected = nav.querySelector('a[aria-current]');
  if (!selected || !entries.length) return;
  const months = new Map();
  for (const entry of entries) {
    const month = entry.dataset.month;
    if (!months.has(month)) months.set(month, { first: entry, count: 0 });
    months.get(month).count++;
  }
  const group = document.createElement('div');
  group.className = 'months';
  for (const [month, { first, count }] of months) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = Number(month) + ' 月';
    const badge = document.createElement('small');
    badge.textContent = count;
    button.append(badge);
    button.setAttribute('aria-label', Number(month) + ' 月，' + count + ' 条');
    button.onclick = () => first.scrollIntoView({ block: 'start' });
    group.append(button);
  }
  selected.after(group);
}

function entry(item, searching) {
  const parts = dateParts(item.created_at);
  const yearLabel = searching ? parts.year + "年" : `<span class="date-year">${parts.year}年</span>`;
  const li = document.createElement("li");
  li.className = "entry";
  li.id = item.anchor;
  li.dataset.month = parts.month;
  li.innerHTML = `
    <div class="content">${renderMarkdown(item.body)}</div>
    <a class="permalink" href="#${item.anchor}" title="复制这条微博的链接">
      <time datetime="${item.created_at}"><span>${yearLabel}${parts.month}月${parts.day}日　${parts.hour}:${parts.minute}</span></time>
      <span>· #${item.anchor.split("-")[1]}</span>
    </a>`;
  return li;
}

async function render() {
  if (!years.length) return;
  const current = ++revision;
  const match = location.hash.match(/^#(20\d{2})(?:-(\d+))?$/);
  const year = years.includes(Number(match?.[1])) ? Number(match[1]) : years[0];
  const term = query.value.trim().toLowerCase();
  byId("years").querySelector(".months")?.remove();
  for (const link of byId("years").children) {
    if (!term && link.hash === `#${year}`) {
      link.setAttribute("aria-current", "page");
      link.scrollIntoView({ block: "nearest", inline: "nearest" });
    } else {
      link.removeAttribute("aria-current");
    }
  }

  const scope = term ? years : [year];
  timeline.replaceChildren();
  statusText.textContent = "正在加载…";
  const results = await Promise.allSettled(scope.map(loadYear));
  if (current !== revision) return;

  const missing = scope.filter((_, i) => results[i].status === "rejected");
  const items = results.flatMap(result => result.value || []).filter(item => item.text.includes(term));
  const summary = term ? `找到 ${items.length} 条微博` : "";
  statusText.textContent = missing.length
    ? `${missing.join("、")} 年加载失败，请刷新重试。${items.length ? summary : ""}`
    : summary || (items.length ? "" : "这一年还没有微博。");
  timeline.replaceChildren(...items.map(item => entry(item, Boolean(term))));
  showMonths(byId("years"), timeline.children);
  if (!term && match?.[2]) byId(match[0].slice(1))?.scrollIntoView();
}

function showSearch(open) {
  search.hidden = !open;
  toggle.setAttribute("aria-expanded", String(open));
  if (open) query.focus();
  else query.value = "";
}

function closeSearch() {
  showSearch(false);
  toggle.focus();
  render();
}

toggle.onclick = () => search.hidden ? showSearch(true) : closeSearch();
byId("close").onclick = closeSearch;
query.oninput = render;
query.onkeydown = event => {
  if (event.key === "Escape" && !event.isComposing) closeSearch();
};
byId("back").onclick = () => byId("top").scrollIntoView();

timeline.addEventListener("click", async event => {
  const link = event.target.closest(".permalink");
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  try {
    await navigator.clipboard.writeText(link.href);
    byId("notice").textContent = "链接已复制";
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => byId("notice").textContent = "", 1800);
  } catch {
    window.prompt("请手动复制链接", link.href);
  }
});

function navigate() {
  showSearch(false);
  render();
}
window.addEventListener("hashchange", navigate);

async function init() {
  statusText.textContent = "正在加载…";
  try {
    const [sources, manifest] = await Promise.all([
      loadJson("./data/sources.json"),
      loadJson("./data/manifest.json"),
    ]);
    years = sources.sources.map(item => item.year).sort((a, b) => b - a);
    const total = manifest.years.reduce((sum, item) => sum + item.count, 0);
    byId("total").textContent = `共 ${total} 条微博`;
    byId("mobile-total").textContent = byId("total").textContent;
    for (const year of years) {
      const link = document.createElement("a");
      link.href = `#${year}`;
      link.textContent = year;
      const count = document.createElement("small");
      count.textContent = manifest.years.find(item => item.year === year)?.count ?? "";
      link.append(count);
      link.onclick = () => {
        if (location.hash === link.hash) navigate();
        if (matchMedia("(min-width: 960px)").matches) window.scrollTo(0, 0);
      };
      byId("years").append(link);
    }
    await render();
  } catch (error) {
    statusText.textContent = "加载失败，请刷新重试。";
    console.error(error);
  }
}
init();
