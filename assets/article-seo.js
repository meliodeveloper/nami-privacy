// What makes a Nami article easy to find in search and easy for AI answer
// engines (Google's AI Overviews, ChatGPT, Perplexity, Claude) to quote.
//
// One copy of the rules, used in two places:
//   - the article editor, which shows them as a checklist while writing;
//   - tools/articles/build.mjs, which turns every published article into a
//     static web page with its search description, FAQ answers and
//     structured data.
//
// Works in the browser (window.NamiArticleSEO) and in Node (require/import).
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NamiArticleSEO = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const TITLE_MAX = 60; // Longer titles get cut off in search results.
  const TITLE_MIN = 20;
  const DESC_MIN = 70;
  const DESC_MAX = 160; // Longer descriptions get cut off.
  const ANSWER_MAX_WORDS = 60; // A first paragraph an answer engine can lift whole.
  const MIN_WORDS = 300;

  // Markdown to plain text, for descriptions and FAQ answers.
  function plain(markdown) {
    return String(markdown || "")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "") // pictures
      .replace(/\s?(?<!!)\[\d{1,2}\](?!\()/g, "") // footnotes like [1]
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1") // links keep their words
      .replace(/^#{1,6}\s+/gm, "")
      .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, "")
      .replace(/(\*\*|__)(.*?)\1/g, "$2")
      .replace(/(\*|_)(.*?)\1/g, "$2")
      .replace(/`([^`]*)`/g, "$1")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function wordCount(text) {
    const t = plain(text);
    return t ? t.split(/\s+/).length : 0;
  }

  // Blocks of a section's text, split on blank lines.
  function blocks(markdown) {
    return String(markdown || "")
      .split(/\n\s*\n/)
      .map((b) => b.trim())
      .filter(Boolean);
  }

  function isQuestion(heading) {
    return /\?\s*$/.test(String(heading || "").trim());
  }

  // The answer that follows a question: the first paragraph (or list) under
  // it, as plain text.
  function answerAfter(markdownBlocks) {
    const first = markdownBlocks.find((b) => !/^!\[/.test(b) && !/^#{1,6}\s/.test(b));
    return first ? plain(first) : "";
  }

  // Every question in the article with its answer: section headings that end
  // in "?", and ### sub-headings inside a section that end in "?".
  function faq(article) {
    const out = [];
    for (const section of (article && article.sections) || []) {
      const parts = blocks(section.text);
      if (isQuestion(section.heading)) {
        const answer = answerAfter(parts);
        if (answer) out.push({ question: String(section.heading).trim(), answer });
      }
      parts.forEach((block, i) => {
        const m = /^#{2,6}\s+(.+)$/.exec(block.split("\n")[0]);
        if (!m || !isQuestion(m[1])) return;
        const rest = block.split("\n").slice(1).join("\n").trim();
        const answer = rest ? plain(rest) : answerAfter(parts.slice(i + 1));
        if (answer) out.push({ question: m[1].trim(), answer });
      });
    }
    return out;
  }

  // The search description: the subtitle, or failing that the opening of the
  // article, trimmed at a word near 155 characters.
  function description(article) {
    let text = plain(article && article.dek);
    if (!text) {
      const first = ((article && article.sections) || []).map((s) => answerAfter(blocks(s.text))).find(Boolean);
      text = first || "";
    }
    if (text.length <= DESC_MAX) return text;
    const cut = text.slice(0, DESC_MAX - 1);
    return cut.slice(0, cut.lastIndexOf(" ")).replace(/[,;:.\s]+$/, "") + "…";
  }

  function words(article) {
    return ((article && article.sections) || []).reduce((sum, s) => sum + wordCount(s.text), 0);
  }

  // Links in the words to other Nami articles, by id.
  function internalLinks(article) {
    const ids = new Set();
    const re = /\]\((?:https?:\/\/(?:namiarticles\.meliolabs\.io|meliodeveloper\.github\.io\/nami-privacy))?\/reads\/(?:\?id=)?([a-z0-9-]+)/g;
    for (const s of (article && article.sections) || []) {
      let m;
      while ((m = re.exec(String(s.text || "")))) if (m[1] !== article.id) ids.add(m[1]);
    }
    return [...ids];
  }

  function pictures(article) {
    const out = [];
    for (const s of (article && article.sections) || []) {
      const re = /!\[([^\]]*)\]\(([^)]*)\)/g;
      let m;
      while ((m = re.exec(String(s.text || "")))) out.push({ alt: m[1].trim(), src: m[2] });
    }
    return out;
  }

  function monthsSince(iso, now) {
    if (!iso) return Infinity;
    const then = new Date(String(iso).slice(0, 10) + "T12:00:00Z");
    if (isNaN(then)) return Infinity;
    return ((now || new Date()) - then) / (1000 * 60 * 60 * 24 * 30.4);
  }

  // The checklist the editor shows. Each item: { ok, label, tip }.
  // Nothing here stops an article being published; it says what would help.
  function checks(article, now) {
    const a = article || {};
    const title = String(a.title || "").trim();
    const dek = plain(a.dek);
    const sections = a.sections || [];
    const questions = sections.filter((s) => isQuestion(s.heading));
    const qa = faq(a);
    const longAnswers = questions.filter((s) => wordCount(answerAfter(blocks(s.text))) > ANSWER_MAX_WORDS);
    const links = internalLinks(a).length + ((a.related || []).filter(Boolean).length);
    const pics = pictures(a);
    const count = words(a);
    const isExplainer = a.listed === false;

    return [
      {
        ok: title.length >= TITLE_MIN && title.length <= TITLE_MAX,
        label: "Title between " + TITLE_MIN + " and " + TITLE_MAX + " characters",
        tip: title.length > TITLE_MAX
          ? "It's " + title.length + ". Search results cut it off after about " + TITLE_MAX + "."
          : "Say what the reader will learn, with the words they'd search for, like “What your tax code means”.",
      },
      {
        ok: dek.length >= DESC_MIN && dek.length <= DESC_MAX,
        label: "Subtitle between " + DESC_MIN + " and " + DESC_MAX + " characters",
        tip: "The subtitle is the line under the title in Google. It's " + dek.length + " now. Answer the title in one sentence.",
      },
      {
        ok: questions.length >= (isExplainer ? 1 : 2),
        label: isExplainer ? "At least one heading is a question" : "At least two headings are questions people ask",
        tip: "Write headings the way people type into search or ask an assistant, ending in “?”, like “How much student loan comes off my pay?”. Those become the article's FAQ answers.",
      },
      {
        ok: questions.length > 0 && longAnswers.length === 0,
        label: "Each question is answered in its first paragraph",
        tip: longAnswers.length
          ? "Shorten the first paragraph under “" + longAnswers[0].heading + "” to " + ANSWER_MAX_WORDS + " words or fewer: the plain answer first, detail after."
          : "Open each question with the plain answer in one or two sentences, then the detail.",
      },
      {
        ok: links > 0,
        label: "Links to another Nami article",
        tip: "Add a link in the words (the “Read” button) or name one under In the app, Related reads.",
      },
      {
        ok: (a.sources || []).some((s) => s && s.name && /^https:\/\//.test(s.url || "")),
        label: "At least one source",
        tip: "Official sources first, such as GOV.UK or the FCA.",
      },
      (() => {
        // Footnotes like [1] each point at a source, and every source is used.
        const count = (a.sources || []).length;
        const used = new Set();
        for (const s of a.sections || []) for (const m of String(s.text || "").matchAll(/(?<!!)\[(\d{1,2})\](?!\()/g)) used.add(Number(m[1]));
        const wrong = [...used].filter((n) => n < 1 || n > count);
        const unused = used.size ? (a.sources || []).map((_, i) => i + 1).filter((n) => !used.has(n)) : [];
        return {
          ok: wrong.length === 0 && unused.length === 0,
          label: "Footnotes match the sources",
          tip: wrong.length
            ? "Footnote [" + wrong[0] + "] has no source. Sources are numbered in the order of the list, 1 to " + count + "."
            : "Source " + unused.join(", ") + " isn't a footnote anywhere. Put [" + unused[0] + "] after the fact it backs up, or remove it.",
        };
      })(),
      {
        ok: monthsSince(a.checked, now) <= 12,
        label: "Facts checked in the last year",
        tip: "Set “Facts checked on”. Search engines and AI answers prefer content with a recent checked date.",
      },
      {
        ok: isExplainer ? count >= 120 : count >= MIN_WORDS,
        label: isExplainer ? "At least 120 words" : "At least " + MIN_WORDS + " words",
        tip: "It's " + count + " words. Short pages rarely rank. A worked example with real numbers helps.",
      },
      {
        ok: pics.every((p) => p.alt && !/Describe the picture/.test(p.alt)),
        label: "Every picture has a description",
        tip: "The description is read aloud by screen readers and tells search engines what the picture shows.",
      },
    ].map((item) => Object.assign(item, { tip: item.ok ? "" : item.tip }));
  }

  return {
    TITLE_MAX,
    DESC_MAX,
    plain,
    wordCount,
    words,
    blocks,
    isQuestion,
    faq,
    description,
    internalLinks,
    pictures,
    checks,
  };
});
