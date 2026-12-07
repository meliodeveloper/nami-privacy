// Turns every published Nami article into a static web page that search
// engines and AI answer engines can read without running JavaScript.
//
//   node tools/articles/build.mjs
//
// Reads the published articles from Nami's Supabase (the same public read
// the site and the app use), and writes one file per article to
// _articles/<id>.html. Jekyll publishes each at /reads/<id>/ with the
// article layout (_layouts/article.html): its own title, search
// description, canonical address, social card, Article, FAQPage and
// BreadcrumbList structured data, and links to related articles. The
// sitemap, robots.txt and llms.txt are built from the same files.
//
// The GitHub Action in .github/workflows/articles.yml runs this every half
// hour and commits any change, so an article published or edited in the
// editor reaches its web page without anyone touching this repository.
// The page also checks the live article when it opens, so a reader never
// sees older words than the editor holds.
//
// Nothing to configure for normal use. tools/articles/config.json holds the
// byline and publisher used in the structured data.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import vm from "node:vm";
import { marked } from "marked";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../..");
const SEO = require(path.join(repo, "assets/article-seo.js"));
const config = JSON.parse(fs.readFileSync(path.join(here, "config.json"), "utf8"));
const SITE = config.site.replace(/\/$/, "");

// The public address and key from assets/nami-config.js (the publishable
// key that already ships in the app; row level security only lets it read
// published articles).
const siteConfig = fs.readFileSync(path.join(repo, "assets/nami-config.js"), "utf8");
const SUPABASE_URL = /supabaseUrl:\s*"([^"]+)"/.exec(siteConfig)[1];
const PUBLISHABLE_KEY = /publishableKey:\s*"([^"]+)"/.exec(siteConfig)[1];
const MADE_ART = SUPABASE_URL + "/storage/v1/object/public/article-images/art/";

const OUT = path.join(repo, "_articles");
// Folders under /reads/ that an article address must never take.
const RESERVED = new Set(["art", "editor", "img", "index", "index.json", "write"]);

// The topics (public.read_topics, edited on the editor's Topics screen). The
// six below are the fallback if the table can't be read, for instance
// before its migration has run.
const SEED_TOPICS = [
  { id: "pay_tax", title: "Pay & tax", sort_order: 10, doodle: "coverPay", tint: "periwinkle" },
  { id: "spending", title: "Spending", sort_order: 20, doodle: "coverSpend", tint: "sage" },
  { id: "borrowing", title: "Borrowing", sort_order: 30, doodle: "coverBorrow", tint: "peach" },
  { id: "credit", title: "Credit", sort_order: 40, doodle: "coverCredit", tint: "teal" },
  { id: "saving", title: "Saving", sort_order: 50, doodle: "coverSave", tint: "lilac" },
  { id: "investing", title: "Investing", sort_order: 60, doodle: "iChart", tint: "sage" },
];
const TINTS = ["periwinkle", "sage", "peach", "lilac", "rose", "teal", "neutral"];
const TOPICS = {}; // id -> title, filled by loadTopics()

// The doodle drawings (assets/covers.js, generated from the app's library).
const DOODLES = (() => {
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(repo, "assets/covers.js"), "utf8"), sandbox);
  return sandbox.window.NAMI_DOODLES;
})();

// A topic's own drawing from the editor (read_topics.doodle_art), checked
// and drawn by the same converter as the app and the editor
// (assets/doodle-json.js, a copy of Clarity-Finance-Swift
// supabase/functions/_shared/doodle_json.js).
const DOODLE_JSON = (() => {
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(repo, "assets/doodle-json.js"), "utf8"), sandbox);
  return sandbox.window.NamiDoodleJSON;
})();

// The topic's drawing when it has one that passes the app's check, else its
// built-in doodle, else the general one.
function topicSVG(t) {
  if (t.doodle_art && DOODLE_JSON.validate(t.doodle_art).ok) return DOODLE_JSON.toSVG(t.doodle_art);
  return DOODLES.svg[t.doodle] || DOODLES.svg[DOODLES.fallback];
}

async function topicRows(columns) {
  const response = await fetch(SUPABASE_URL + "/rest/v1/read_topics?select=" + columns + "&order=sort_order.asc,id.asc", {
    headers: { apikey: PUBLISHABLE_KEY, Accept: "application/json" },
  });
  return response.ok ? response.json() : null;
}

async function loadTopics() {
  let rows = null;
  try {
    // doodle_art arrived with 20261208000000_read_topic_doodle_art; before
    // that migration has run, the same list without it.
    rows = (await topicRows("id,title,sort_order,doodle,tint,doodle_art")) ?? (await topicRows("id,title,sort_order,doodle,tint"));
  } catch (_) {}
  if (!Array.isArray(rows) || !rows.length) rows = SEED_TOPICS;
  const topics = rows
    .filter((t) => t && /^[a-z][a-z0-9_]*$/.test(t.id || "") && t.title)
    .sort((a, b) => (a.sort_order ?? 1000) - (b.sort_order ?? 1000) || (a.id < b.id ? -1 : 1))
    .map((t) => ({
      id: t.id,
      title: String(t.title),
      tint: TINTS.includes(t.tint) ? t.tint : "neutral",
      svg: topicSVG(t),
    }));
  for (const key of Object.keys(TOPICS)) delete TOPICS[key];
  for (const t of topics) TOPICS[t.id] = t.title;
  return topics;
}

// A topic that is not in the list is "More reads".
const topicLabel = (id) => TOPICS[id] || "More reads";

async function published() {
  const url =
    SUPABASE_URL +
    "/rest/v1/articles?select=id,listed,title,dek,topic,art,sort_order,minutes,sources,sections,checked,review_by,related,published_at,updated_at,created_at" +
    "&status=eq.published&order=sort_order.asc,id.asc";
  const response = await fetch(url, { headers: { apikey: PUBLISHABLE_KEY, Accept: "application/json" } });
  if (!response.ok) throw new Error("Supabase answered " + response.status + ": " + (await response.text()));
  return response.json();
}

// ---------- words to HTML ----------

const escapeHTML = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function slug(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
}

// A link to an article on this site (or an address it used to have), as
// the article's clean address. Null for anything else.
function articleIdFromLink(url) {
  const sites = [SITE, "https://meliodeveloper.github.io/nami-privacy"];
  for (const base of sites) {
    const site = new URL(base);
    const prefix = site.pathname.replace(/\/$/, "") + "/reads/";
    if (url.origin !== site.origin || !url.pathname.startsWith(prefix)) continue;
    const rest = url.pathname.slice(prefix.length).replace(/\/$/, "");
    if (!rest) return url.searchParams.get("id") || "";
    if (/^[a-z0-9-]+$/.test(rest)) return rest;
  }
  return null;
}

function renderer(knownIds) {
  const r = new marked.Renderer();
  // Raw HTML typed into an article is shown as text, never run.
  r.html = (html) => escapeHTML(html);
  r.link = (href, title, text) => {
    const fn = /^#fn-(\d+)$/.exec(href || "");
    if (fn) return `<sup><a class="fn-ref" href="#fn-${fn[1]}" aria-label="Source ${fn[1]}">${fn[1]}</a></sup>`;
    let url;
    try {
      url = new URL(href, SITE + "/reads/");
    } catch {
      return text;
    }
    if (!/^(https?|mailto):$/.test(url.protocol)) return text;
    const id = articleIdFromLink(url);
    if (id === "") return `<a class="read-link" href="/reads/">${text}</a>`;
    if (id) {
      const local = knownIds.has(id) ? `/reads/${id}/` : `/reads/?id=${encodeURIComponent(id)}`;
      return `<a class="read-link" href="${escapeHTML(local + url.hash)}">${text}</a>`;
    }
    const t = title ? ` title="${escapeHTML(title)}"` : "";
    return `<a href="${escapeHTML(url.href)}"${t} target="_blank" rel="noopener">${text}</a>`;
  };
  r.image = (href, title, text) => {
    if (!/^https:\/\//.test(href || "")) return "";
    return `<img src="${escapeHTML(href)}" alt="${escapeHTML(text)}" loading="lazy" />`;
  };
  // A picture on its own line becomes a figure; its description is the caption.
  r.paragraph = (text) => {
    const only = /^<img src="[^"]*" alt="([^"]*)" loading="lazy" \/>$/.exec(text.trim());
    if (only) return `<figure>${text.trim()}${only[1] ? `<figcaption>${only[1]}</figcaption>` : ""}</figure>\n`;
    return `<p>${text}</p>\n`;
  };
  return r;
}

// A footnote after a fact: [1] is the first source. Not a link's
// [words](...) or a picture's ![...]. One past the last source stays as typed.
const FOOTNOTE = /(?<!!)\[(\d{1,2})\](?!\()/g;

function hasFootnotes(article) {
  return (article.sections || []).some((s) => new RegExp(FOOTNOTE.source).test(String(s.text || "")));
}

function markdown(text, knownIds, count = 0) {
  // The space before a footnote goes, so the number sits on the word.
  const source = String(text || "").replace(/[ \t]*(?<!!)\[(\d{1,2})\](?!\()/g, (whole, n) => (Number(n) >= 1 && Number(n) <= count ? `[${n}](#fn-${n})` : whole));
  return marked.parse(source, { gfm: true, breaks: false, renderer: renderer(knownIds) });
}

// After the second section the page shows a short "Get the app" banner;
// the layout swaps this marker for it (none in a one or two section article).
const CTA_MARK = "<!--nami-cta-->";

function body(article, knownIds) {
  const used = new Set();
  const count = (article.sections || []).length;
  return (article.sections || [])
    .map((section, index) => {
      let heading = "";
      if (section.heading) {
        let anchor = slug(section.heading) || "section";
        while (used.has(anchor)) anchor += "-2";
        used.add(anchor);
        heading = `<h2 class="section-title" id="${anchor}">${escapeHTML(section.heading)}</h2>\n`;
      }
      const mark = index === 1 && count > 2 ? "\n" + CTA_MARK : "";
      return `<section>\n${heading}${markdown(section.text, knownIds, (article.sources || []).length)}</section>${mark}`;
    })
    .join("\n");
}

// ---------- the page's data ----------

function scene(article) {
  return article.art || "topic-" + String(article.topic || "").replace(/_/g, "-");
}

function artURL(article, thumb) {
  const art = String(article.art || "");
  if (art.startsWith(MADE_ART) && /\.jpg$/.test(art)) return thumb ? art.replace(/\.jpg$/, "-thumb.jpg") : art;
  return SITE + "/reads/art/" + scene(article) + (thumb ? "-thumb" : "") + ".jpg";
}

function isoDate(value) {
  if (!value) return null;
  const d = new Date(String(value).length === 10 ? value + "T12:00:00Z" : value);
  return isNaN(d) ? null : d.toISOString();
}

function longDate(value) {
  const iso = isoDate(value);
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });
}

function latest(...values) {
  return values.map(isoDate).filter(Boolean).sort().pop() || null;
}

function minutes(article) {
  return article.minutes || Math.max(1, Math.ceil(SEO.words(article) / 160));
}

// The articles the writer named, then the same topic, then the rest; three,
// never the article itself.
function relatedTo(article, all) {
  const others = all.filter((a) => a.id !== article.id);
  const picked = [];
  const add = (a) => {
    if (a && !picked.includes(a) && picked.length < 3) picked.push(a);
  };
  (article.related || []).forEach((id) => add(others.find((a) => a.id === id)));
  SEO.internalLinks(article).forEach((id) => add(others.find((a) => a.id === id && a.listed !== false)));
  others.filter((a) => a.listed !== false && a.topic === article.topic).forEach(add);
  others.filter((a) => a.listed !== false).forEach(add);
  return picked;
}

// JSON inside <script type="application/ld+json">: "<" escaped so the words
// can never close the script tag.
const ldJSON = (value) => JSON.stringify(value).replace(/</g, "\\u003c");

function structuredData(article, page) {
  const url = page.canonical;
  const author =
    config.author.type === "Person"
      ? { "@type": "Person", name: config.author.name, url: config.author.url || undefined, jobTitle: config.author.jobTitle || undefined }
      : { "@type": "Organization", name: config.author.name, url: config.author.url || undefined };
  const publisher = {
    "@type": "Organization",
    "@id": SITE + "/#publisher",
    name: config.publisher.name,
    url: config.publisher.url,
    logo: { "@type": "ImageObject", url: SITE + "/assets/nami-icon.png" },
  };
  const graph = [
    {
      "@type": "Article",
      "@id": url + "#article",
      headline: article.title,
      description: page.description,
      image: [page.image],
      datePublished: page.published,
      dateModified: page.modified,
      author,
      publisher,
      mainEntityOfPage: { "@type": "WebPage", "@id": url, lastReviewed: page.checked || undefined },
      inLanguage: "en-GB",
      articleSection: page.topic_label,
      wordCount: page.words,
      isAccessibleForFree: true,
      citation: (article.sources || []).filter((s) => s && s.url).map((s) => ({ "@type": "CreativeWork", name: s.name, url: s.url })),
      about: page.faq.length ? page.faq.map((f) => f.question) : undefined,
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Nami Articles", item: SITE + "/" },
        { "@type": "ListItem", position: 2, name: page.topic_label, item: SITE + "/#" + article.topic },
        { "@type": "ListItem", position: 3, name: article.title, item: url },
      ],
    },
  ];
  if (page.faq.length) {
    graph.push({
      "@type": "FAQPage",
      "@id": url + "#faq",
      mainEntity: page.faq.map((f) => ({
        "@type": "Question",
        name: f.question,
        acceptedAnswer: { "@type": "Answer", text: f.answer },
      })),
    });
  }
  return ldJSON({ "@context": "https://schema.org", "@graph": graph });
}

function page(article, all, knownIds) {
  const canonical = SITE + "/reads/" + article.id + "/";
  const checked = article.checked ? String(article.checked).slice(0, 10) : null;
  const p = {
    article_id: article.id,
    title: article.title,
    dek: article.dek || "",
    description: SEO.description(article),
    canonical,
    topic: article.topic,
    topic_label: topicLabel(article.topic),
    listed: article.listed !== false,
    order: article.sort_order ?? 1000,
    minutes: minutes(article),
    words: SEO.words(article),
    image: artURL(article, false),
    thumb: artURL(article, true),
    published: latest(article.published_at || article.created_at),
    modified: latest(article.updated_at, article.published_at, checked),
    updated_at: article.updated_at,
    checked,
    checked_long: longDate(checked),
    author_name: config.author.byline || config.author.name,
    // n keeps each source's place in the list, so footnote [2] is always
    // the second one.
    sources: (article.sources || [])
      .map((s, i) => ({ n: i + 1, name: (s && s.name) || "", url: s && /^https:\/\//.test(s.url || "") ? s.url : "" }))
      .filter((s) => s.name),
    footnotes: hasFootnotes(article),
    faq: SEO.faq(article),
    related: relatedTo(article, all).map((r) => ({
      article_id: r.id,
      title: r.title,
      dek: r.dek || "",
      thumb: artURL(r, false),
      topic: r.topic,
      topic_label: topicLabel(r.topic),
      minutes: minutes(r),
      listed: r.listed !== false,
    })),
    body_html: body(article, knownIds),
  };
  p.jsonld = structuredData(article, p);
  return p;
}

// ---------- writing ----------

async function main() {
  // The topics: names for the pages, and _data/read_topics.json for the
  // layouts (the list's groups and each cover's doodle and colour).
  const topics = await loadTopics();
  const topicsFile = path.join(repo, "_data/read_topics.json");
  const topicsText = JSON.stringify({ fallback_svg: DOODLES.svg[DOODLES.fallback], topics }, null, 1) + "\n";
  const topicsBefore = fs.existsSync(topicsFile) ? fs.readFileSync(topicsFile, "utf8") : null;
  if (topicsBefore !== topicsText) fs.writeFileSync(topicsFile, topicsText);
  if (process.argv.includes("--topics-only")) return console.log(`${topics.length} topics written.`);
  const all = (await published()).filter((a) => {
    const ok = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(a.id || "") && !RESERVED.has(a.id) && a.title;
    if (!ok) console.warn("Skipped an article with an unusable address: " + JSON.stringify(a.id));
    return ok;
  });
  const knownIds = new Set(all.map((a) => a.id));
  fs.mkdirSync(OUT, { recursive: true });

  const wanted = new Set();
  let changed = 0;
  for (const article of all) {
    const file = path.join(OUT, article.id + ".html");
    wanted.add(path.basename(file));
    // JSON is valid YAML, so it goes in the front matter as it is. The
    // words are in front matter (not the page body) so Jekyll never reads
    // a "{{" in an article as a template.
    const text = "---\n" + JSON.stringify(page(article, all, knownIds), null, 1) + "\n---\n";
    const before = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
    if (before !== text) {
      fs.writeFileSync(file, text);
      changed++;
    }
  }
  // An article that was unpublished or deleted loses its page.
  for (const name of fs.readdirSync(OUT)) {
    if (name.endsWith(".html") && !wanted.has(name)) {
      fs.unlinkSync(path.join(OUT, name));
      changed++;
    }
  }
  console.log(`${all.length} published articles, ${changed} page${changed === 1 ? "" : "s"} changed.`);
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
