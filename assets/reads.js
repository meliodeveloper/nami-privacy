// Nami Reads on the web: the article page and the list, drawn from the
// published articles in Supabase. The editor's preview uses the same
// drawing code, so what the founder sees while writing is what goes out.
//
// Needs: marked, DOMPurify, assets/nami-config.js.
(function () {
  "use strict";

  const CFG = window.NAMI_CONFIG;
  const SITE = CFG.site;
  // ---------- topics ----------

  // Topics live in public.read_topics (the editor's Topics screen adds,
  // renames and reorders them), so a new one needs no new build. These six
  // are the copy used if the table can't be read, for instance before it
  // exists. They match the rows the migration seeds.
  const SEED_TOPICS = [
    { id: "pay_tax", title: "Pay & tax", sort_order: 10, doodle: "coverPay", tint: "periwinkle" },
    { id: "spending", title: "Spending", sort_order: 20, doodle: "coverSpend", tint: "sage" },
    { id: "borrowing", title: "Borrowing", sort_order: 30, doodle: "coverBorrow", tint: "peach" },
    { id: "credit", title: "Credit", sort_order: 40, doodle: "coverCredit", tint: "teal" },
    { id: "saving", title: "Saving", sort_order: 50, doodle: "coverSave", tint: "lilac" },
    { id: "investing", title: "Investing", sort_order: 60, doodle: "iChart", tint: "sage" },
  ];
  const TINTS = [
    ["periwinkle", "Periwinkle"],
    ["sage", "Sage"],
    ["peach", "Peach"],
    ["lilac", "Lilac"],
    ["rose", "Rose"],
    ["teal", "Teal"],
    ["neutral", "Neutral"],
  ];
  const TINT_NAMES = TINTS.map((t) => t[0]);
  const MORE_READS = "More reads";
  const has = (object, key) => Object.prototype.hasOwnProperty.call(object || {}, key);

  let topicList = [];
  // id -> title, kept up to date in place so older callers holding it still work.
  const TOPICS = {};

  function cleanTopics(rows) {
    return (Array.isArray(rows) ? rows : [])
      .filter((t) => t && typeof t.id === "string" && t.id && typeof t.title === "string" && t.title)
      .map((t) => ({
        id: t.id,
        title: t.title,
        sort_order: Number.isFinite(Number(t.sort_order)) ? Number(t.sort_order) : 1000,
        doodle: typeof t.doodle === "string" ? t.doodle : "",
        tint: TINT_NAMES.includes(t.tint) ? t.tint : "neutral",
        symbol: t.symbol,
        legacy_topic: t.legacy_topic,
        doodle_art: drawingOrNull(t.doodle_art),
      }))
      .sort((a, b) => a.sort_order - b.sort_order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  // Sets the topics every drawing function uses (the seed copy if there are none).
  function setTopics(rows) {
    let list = cleanTopics(rows);
    if (!list.length) list = cleanTopics(SEED_TOPICS);
    topicList = list;
    for (const key of Object.keys(TOPICS)) delete TOPICS[key];
    for (const t of list) TOPICS[t.id] = t.title;
    return list;
  }
  setTopics(SEED_TOPICS);

  function topicById(id) {
    return topicList.find((t) => t.id === id) || null;
  }

  // A topic's name; "More reads" for one that is not in the list.
  function topicTitle(id) {
    const t = topicById(id);
    return t ? t.title : MORE_READS;
  }

  // A topic's own drawing from the editor (read_topics.doodle_art), kept
  // only if it passes the app's own check (assets/doodle-json.js); the topic
  // draws its built-in doodle otherwise, as the app does.
  function drawingOrNull(art) {
    const J = window.NamiDoodleJSON;
    return art && typeof art === "object" && J && J.validate(art).ok ? art : null;
  }

  // A topic's picture: its own drawing when it has one, else its doodle.
  function topicSVG(t) {
    if (t && t.doodle_art && window.NamiDoodleJSON) {
      const svg = window.NamiDoodleJSON.toSVG(t.doodle_art);
      if (svg) return svg;
    }
    return doodleSVG(t ? t.doodle : "");
  }

  // The doodle's drawing for a key: the library's general doodle for one it
  // doesn't have, and the old four-topic drawings if an older covers.js is cached.
  function doodleSVG(key) {
    const lib = window.NAMI_DOODLES;
    if (lib && lib.svg) return lib.svg[has(lib.svg, key) ? key : lib.fallback] || "";
    const covers = window.NAMI_COVERS || {};
    return covers.saving || "";
  }

  async function loadTopics() {
    try {
      // doodle_art arrived after the topics themselves: before its migration
      // has run, ask again without it.
      const order = "&order=sort_order.asc,id.asc";
      const rows = await rest("read_topics?select=id,title,sort_order,doodle,tint,doodle_art" + order).catch(() =>
        rest("read_topics?select=id,title,sort_order,doodle,tint" + order)
      );
      return setTopics(rows);
    } catch (_) {
      return setTopics(SEED_TOPICS);
    }
  }

  const params = new URLSearchParams(location.search);
  // Opened from inside the Nami app: no "get the app" button.
  const inApp = params.has("in_app");
  if (inApp) document.documentElement.classList.add("in-app");

  // ---------- data ----------

  const COLUMNS =
    "id,listed,title,dek,topic,art,sort_order,minutes,sources,sections,checked,related,updated_at";

  async function rest(path) {
    const response = await fetch(CFG.supabaseUrl + "/rest/v1/" + path, {
      headers: { apikey: CFG.publishableKey, Accept: "application/json" },
    });
    if (!response.ok) throw new Error("Request failed (" + response.status + ")");
    return response.json();
  }

  function publishedArticles() {
    return rest(
      "articles?select=" + COLUMNS + "&status=eq.published&order=sort_order.asc,id.asc"
    );
  }

  // ---------- helpers ----------

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === undefined || value === null || value === false) continue;
      if (key === "text") node.textContent = value;
      else if (key === "class") node.className = value;
      else node.setAttribute(key, value);
    }
    for (const child of [].concat(children || [])) {
      if (child) node.append(child);
    }
    return node;
  }

  // The painted scene an article with no art of its own uses: its topic's
  // (pay_tax, spending, borrowing, saving), else its older-apps topic's, else Reads.
  const SCENE_TOPICS = ["pay_tax", "spending", "borrowing", "saving"];
  function topicScene(topicId, legacy) {
    if (SCENE_TOPICS.includes(topicId)) return "topic-" + topicId.replace(/_/g, "-");
    if (SCENE_TOPICS.includes(legacy)) return "topic-" + legacy.replace(/_/g, "-");
    return "reads";
  }

  function scene(article) {
    if (article.art) return article.art;
    const t = topicById(article.topic);
    return topicScene(String(article.topic || ""), t && t.legacy_topic);
  }

  // Art made in the editor lives in the article-images bucket; its
  // thumbnail sits beside it as <name>-thumb.jpg.
  const MADE_ART = CFG.supabaseUrl + "/storage/v1/object/public/article-images/art/";

  function artURL(article, thumb) {
    const art = String(article.art || "");
    if (art.startsWith(MADE_ART) && /\.jpg$/.test(art)) return thumb ? art.replace(/\.jpg$/, "-thumb.jpg") : art;
    return SITE + "/reads/art/" + scene(article) + (thumb ? "-thumb" : "") + ".jpg";
  }

  // Articles with their own static page (built from the editor every half
  // hour by tools/articles/build.mjs) link there; one published since the
  // last build is drawn from the live list at /reads/?id=<id>.
  const BUILT = new Set(window.NAMI_BUILT || []);

  function readURL(id) {
    if (BUILT.has(id)) return SITE + "/reads/" + encodeURIComponent(id) + "/" + (inApp ? "?in_app=1" : "");
    return SITE + "/reads/?id=" + encodeURIComponent(id) + (inApp ? "&in_app=1" : "");
  }

  function homeURL() {
    return SITE + "/" + (inApp ? "?in_app=1" : "");
  }

  function words(article) {
    return (article.sections || []).reduce((sum, section) => {
      const text = String(section.text || "").trim();
      return sum + (text ? text.split(/\s+/).length : 0);
    }, 0);
  }

  function minutes(article) {
    return article.minutes || Math.max(1, Math.ceil(words(article) / 160));
  }

  function longDate(value) {
    if (!value) return "";
    const date = new Date(value + "T12:00:00Z");
    if (isNaN(date)) return "";
    return date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  }

  // A link to another read keeps the reader inside the site (and inside the
  // app's browser); any other link opens on its own.
  function fixLink(anchor) {
    const href = anchor.getAttribute("href") || "";
    let url;
    try {
      url = new URL(href, SITE + "/reads/");
    } catch (_) {
      anchor.removeAttribute("href");
      return;
    }
    if (!/^https?:$/.test(url.protocol) && url.protocol !== "mailto:") {
      anchor.removeAttribute("href");
      return;
    }
    // A read on this site, or on an address the site used to have: point it
    // at this site.
    let isRead = false;
    for (const base of [SITE].concat(CFG.sites || [])) {
      const site = new URL(base);
      const prefix = site.pathname.replace(/\/$/, "") + "/reads";
      if (url.origin === site.origin && (url.pathname === prefix || url.pathname.startsWith(prefix + "/"))) {
        url = new URL(SITE + url.pathname.slice(prefix.length - "/reads".length) + url.search + url.hash);
        isRead = true;
        break;
      }
    }
    if (isRead) {
      if (inApp) url.searchParams.set("in_app", "1");
      anchor.setAttribute("href", url.toString());
      anchor.classList.add("read-link");
    } else {
      anchor.setAttribute("href", url.toString());
      anchor.setAttribute("target", "_blank");
      anchor.setAttribute("rel", "noopener");
    }
  }

  // A footnote after a fact: [1] is the first source. Not a link's
  // [words](...) or a picture's ![...].
  const FOOTNOTE = /(?<!!)\[(\d{1,2})\](?!\()/g;

  function hasFootnotes(article) {
    return (article.sections || []).some((s) => new RegExp(FOOTNOTE.source).test(String(s.text || "")));
  }

  // Markdown to safe HTML: paragraphs, ### sub-headings, bullet and
  // numbered lists, bold, italics, links, footnotes, and a picture on its
  // own line (its description becomes the caption). count is how many
  // sources there are; a footnote past it stays as typed.
  function markdown(text, count) {
    const max = Number(count) || 0;
    // The space before a footnote goes, so the number sits on the word.
    const source = String(text || "").replace(/[ \t]*(?<!!)\[(\d{1,2})\](?!\()/g, (whole, n) => (Number(n) >= 1 && Number(n) <= max ? `[${n}](#fn-${n})` : whole));
    const html = window.marked.parse(source, { gfm: true, breaks: false });
    const clean = window.DOMPurify.sanitize(html, {
      ALLOWED_TAGS: ["p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "strong", "em", "b", "i", "a", "img", "br", "blockquote"],
      ALLOWED_ATTR: ["href", "src", "alt", "title", "start"],
    });
    const template = document.createElement("template");
    template.innerHTML = clean;
    template.content.querySelectorAll("p").forEach((p) => {
      const kids = [...p.childNodes].filter((n) => !(n.nodeType === 3 && !n.textContent.trim()));
      if (kids.length === 1 && kids[0].nodeName === "IMG") {
        const img = kids[0];
        img.loading = "lazy";
        const figure = el("figure", {}, [img]);
        if (img.alt) figure.append(el("figcaption", { text: img.alt }));
        p.replaceWith(figure);
      }
    });
    template.content.querySelectorAll("img").forEach((img) => {
      if (!/^https:\/\//.test(img.getAttribute("src") || "")) img.remove();
    });
    template.content.querySelectorAll("a").forEach((a) => {
      const fn = /^#fn-(\d+)$/.exec(a.getAttribute("href") || "");
      if (!fn) return fixLink(a);
      // A footnote: a small raised number that jumps to its source.
      a.className = "fn-ref";
      a.setAttribute("aria-label", "Source " + fn[1]);
      const sup = document.createElement("sup");
      a.replaceWith(sup);
      sup.append(a);
    });
    return template.content;
  }

  function chips(article) {
    return el("div", { class: "chips" }, [
      el("span", { class: "chip chip-brand" }, [
        el("img", { src: SITE + "/assets/nami-icon.png", alt: "" }),
        "Nami Articles",
      ]),
      el("span", { class: "chip", text: topicTitle(article.topic) }),
      el("span", { class: "chip", text: article.listed === false ? "Explainer" : minutes(article) + " min read" }),
    ]);
  }

  // A read's doodle cover (the app's own): its topic's line drawing on the
  // topic's colour. A topic that isn't in the list, or a doodle or colour this
  // page doesn't know, gets the general doodle on neutral.
  function cover(kind, topic) {
    const t = topicById(topic);
    const node = el("div", { class: kind + " cover tint-" + (t ? t.tint : "neutral") });
    node.innerHTML = topicSVG(t);
    return node;
  }

  function card(article) {
    return el("a", { class: "card", href: readURL(article.id) }, [
      cover("card-art", article.topic),
      el("div", { class: "card-body" }, [
        chips(article),
        el("h3", { text: article.title }),
        article.dek ? el("p", { text: article.dek }) : null,
      ]),
    ]);
  }

  // ---------- "Download Nami" ----------

  // The same prompts as _includes/get-nami.html, from _data/cta.json
  // (window.NAMI_CTA). Hidden inside the app by the app-only-hide class.
  const CTA = window.NAMI_CTA;

  function ctaNode(kind, topic) {
    if (!CTA) return null;
    const icon = (size) => el("img", { src: SITE + "/assets/nami-icon.png", alt: "", width: size, height: size });
    if (kind === "inline") {
      return el("aside", { class: "get-nami-inline app-only-hide", "aria-label": "Get the Nami app" }, [
        icon(36),
        el("p", { text: CTA.inline }),
        el("a", { class: "get-nami-btn small", href: CTA.store, "data-cta": "inline", text: CTA.short_button }),
      ]);
    }
    return el("aside", { class: "get-nami app-only-hide", "aria-label": "Get the Nami app" }, [
      icon(64),
      el("div", {}, [
        el("h2", { text: CTA.heading }),
        el("p", { text: (has(CTA.topics, topic) && CTA.topics[topic]) || CTA.home }),
        el("a", { class: "get-nami-btn", href: CTA.store, "data-cta": "card", text: CTA.button }),
        el("p", { class: "get-nami-fine", text: CTA.fine }),
      ]),
    ]);
  }

  // The bar along the bottom: shows once the reader is a screen or so in,
  // and stays away for a week after it is closed.
  function sticky() {
    const bar = document.getElementById("getNamiSticky");
    if (!bar || inApp) return;
    let closedAt = 0;
    try {
      closedAt = Number(localStorage.getItem("namiStickyClosed")) || 0;
    } catch (_) {}
    if (Date.now() - closedAt < 7 * 24 * 3600 * 1000) return;
    const onScroll = () => {
      if (window.scrollY > window.innerHeight * 0.8) {
        bar.hidden = false;
        window.removeEventListener("scroll", onScroll);
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    bar.querySelector(".get-nami-close").addEventListener("click", () => {
      bar.hidden = true;
      try {
        localStorage.setItem("namiStickyClosed", String(Date.now()));
      } catch (_) {}
    });
  }

  // ---------- the article ----------

  function articleNode(article, all) {
    const root = el("article", { class: "read" });

    root.append(cover("hero", article.topic));

    const head = el("header", { class: "read-head" }, [
      el("a", { class: "back", href: homeURL() }, ["‹ All articles"]),
      chips(article),
      el("h1", { text: article.title }),
      article.dek ? el("p", { class: "dek", text: article.dek }) : null,
    ]);
    root.append(head);

    const body = el("div", { class: "read-body" });
    const sections = article.sections || [];
    sections.forEach((section, index) => {
      const block = el("section");
      if (section.heading) block.append(el("h2", { class: "section-title", text: section.heading }));
      block.append(markdown(section.text, (article.sources || []).length));
      body.append(block);
      if (index === 1 && sections.length > 2) {
        const inline = ctaNode("inline");
        if (inline) body.append(inline);
      }
    });

    // Footnotes keep each source's place in the list, so [2] is always the
    // second one.
    const sources = article.sources || [];
    const numbered = hasFootnotes(article);
    const foot = el("section", { class: "sources" });
    if (sources.some((s) => s && s.name)) {
      foot.append(el("p", { class: "sources-label", text: numbered ? "Footnotes" : "Sources" }));
      const list = el(numbered ? "ol" : "ul", numbered ? { class: "footnotes" } : {});
      sources.forEach((source, index) => {
        if (!source || !source.name) return;
        const anchor = el("a", { href: source.url || "#", text: source.name });
        fixLink(anchor);
        list.append(el("li", numbered ? { id: "fn-" + (index + 1), value: String(index + 1) } : {}, [anchor]));
      });
      foot.append(list);
    }
    const checked = longDate(article.checked);
    foot.append(
      el("p", {
        class: "stamp",
        text: (checked ? "Checked " + checked + ". " : "") + "General information, not financial advice.",
      })
    );
    body.append(foot);
    const ctaCard = ctaNode("card", article.topic);
    if (ctaCard) body.append(ctaCard);
    root.append(body);

    const related = relatedTo(article, all || []);
    if (related.length) {
      root.append(
        el("aside", { class: "related" }, [
          el("h2", { text: "More articles" }),
          el("div", { class: "cards" }, related.map(card)),
        ])
      );
    }
    return root;
  }

  // The articles the writer named, then the same topic, then the rest; two
  // of them, never the article itself.
  function relatedTo(article, all) {
    const others = all.filter((a) => a.id !== article.id);
    const picked = [];
    const add = (a) => {
      if (a && !picked.includes(a) && picked.length < 2) picked.push(a);
    };
    (article.related || []).forEach((id) => add(others.find((a) => a.id === id)));
    others.filter((a) => a.listed !== false && a.topic === article.topic).forEach(add);
    others.filter((a) => a.listed !== false).forEach(add);
    return picked;
  }

  // ---------- the list ----------

  function listNode(all) {
    const root = el("div", { class: "library" });
    const listed = all.filter((a) => a.listed !== false);
    const group = (title, items) =>
      el("section", { class: "library-group" }, [el("h2", { text: title }), el("div", { class: "cards" }, items.map(card))]);
    for (const topic of topicList) {
      const inTopic = listed.filter((a) => a.topic === topic.id);
      if (inTopic.length) root.append(group(topic.title, inTopic));
    }
    const strays = listed.filter((a) => !topicById(a.topic));
    if (strays.length) root.append(group(MORE_READS, strays));
    const explainers = all.filter((a) => a.listed === false);
    if (explainers.length) {
      const list = el("ul", { class: "explainers" });
      explainers.forEach((a) =>
        list.append(el("li", {}, [el("a", { href: readURL(a.id), text: a.title }), a.dek ? el("span", { text: a.dek }) : null]))
      );
      root.append(el("section", { class: "library-group" }, [el("h2", { text: "Words explained" }), list]));
    }
    return root;
  }

  // ---------- the page ----------

  async function start() {
    sticky();
    const mount = document.getElementById("reads-root");
    if (!mount) return;
    // An article's own page: it is already drawn from the last build.
    // Redraw it only if the article has been edited since.
    const builtId = mount.dataset.id;
    if (builtId) {
      let live;
      try {
        [live] = await Promise.all([publishedArticles(), loadTopics()]);
      } catch (_) {
        return; // The built copy stays.
      }
      const article = live.find((a) => a.id === builtId);
      if (!article) {
        mount.replaceChildren(
          el("div", { class: "notice" }, [
            el("h1", { text: "This article isn\u2019t available" }),
            el("p", { text: "It may have been moved or taken down." }),
            el("p", {}, [el("a", { href: homeURL(), text: "See all articles" })]),
          ])
        );
        return;
      }
      const built = mount.querySelector(".chips .chip:nth-child(2)");
      const topicChanged = !built || built.textContent !== topicTitle(article.topic);
      if (article.updated_at !== mount.dataset.updated || topicChanged) {
        document.title = article.title + " | Nami Articles";
        mount.replaceChildren(articleNode(article, live));
      }
      return;
    }
    const id = params.get("id");
    if (id) {
      document.documentElement.classList.add("is-article");
      mount.replaceChildren(el("p", { class: "loading", text: "Loading…" }));
    }
    let all;
    try {
      [all] = await Promise.all([publishedArticles(), loadTopics()]);
    } catch (error) {
      if (id) {
        mount.replaceChildren(
          el("div", { class: "notice" }, [
            el("h1", { text: "This article didn\u2019t load" }),
            el("p", { text: "Check your connection and try again." }),
            el("p", {}, [el("a", { href: location.href, text: "Try again" })]),
          ])
        );
      }
      return; // The list keeps the copy the site was built with.
    }
    if (id) {
      const article = all.find((a) => a.id === id);
      if (!article) {
        mount.replaceChildren(
          el("div", { class: "notice" }, [
            el("h1", { text: "This article isn\u2019t available" }),
            el("p", { text: "It may have been moved or taken down." }),
            el("p", {}, [el("a", { href: homeURL(), text: "See all articles" })]),
          ])
        );
        return;
      }
      document.title = article.title + " | Nami Articles";
      const description = document.querySelector('meta[name="description"]');
      if (description && article.dek) description.setAttribute("content", article.dek);
      mount.replaceChildren(articleNode(article, all));
      window.scrollTo(0, 0);
    } else {
      const target = document.getElementById("library-root");
      if (!target) return;
      target.replaceChildren(
        all.length
          ? listNode(all)
          : el("div", { class: "notice" }, [el("p", { text: "No articles are published right now. Check back soon." })])
      );
    }
  }

  window.NamiReads = {
    markdown, hasFootnotes, articleNode, listNode, artURL, minutes, words, scene, MADE_ART,
    TOPICS, TINTS, SEED_TOPICS, MORE_READS,
    topics: () => topicList.slice(),
    setTopics, loadTopics, topicById, topicTitle, topicScene, doodleSVG, topicSVG,
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
