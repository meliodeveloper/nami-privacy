// The Writer's desk (/reads/write/): where an outside writer, such as N's
// GrokBot agent, writes a Nami article and sends it to N for review.
//
// The writer signs in with a writer key that N makes in the editor (Writers).
// Everything goes through the article-writer Edge Function, which checks the
// key, reads and checks the pasted article (the same rules every week), makes
// header art, stores the pictures, and saves the draft. A writer can never
// publish: N reads the draft in the editor and presses Publish.
(function () {
  "use strict";

  const CFG = window.NAMI_CONFIG;
  const FN = CFG.supabaseUrl + "/functions/v1/article-writer";
  const KEY_STORE = "nami.writerKey";
  const TEXT_STORE = "nami.writerText";
  // Stands in for a chart in the preview until it's drawn (the preview only
  // shows https pictures). The site's own icon, so nothing else is fetched.
  const PLACEHOLDER = CFG.site.replace(/^http:/, "https:") + "/assets/nami-icon.png#chart-";
  const $ = (id) => document.getElementById(id);

  let key = "";
  let brief = null;

  // The topics the server names (id -> title, any number), so the preview
  // shows a new topic's name; the doodle and colour stay general for one
  // this page has no row for.
  function useBriefTopics() {
    const map = brief && brief.topics;
    if (!map || typeof map !== "object" || !window.NamiReads) return;
    const have = window.NamiReads.topics();
    const rows = Object.entries(map).map(([id, title], i) => {
      const known = have.find((t) => t.id === id);
      return known ? { ...known, title: String(title) } : { id, title: String(title), sort_order: 1000 + i, doodle: "", tint: "neutral" };
    });
    window.NamiReads.setTopics(rows);
  }
  let lastCheck = null; // { draft, issues, ready } for checkedText
  let checkedText = null;
  let art = null; // the picked header art's address
  const chartURLs = new Map(); // a drawn chart's settings -> its uploaded address

  // ---------- small helpers ----------

  function store(kind, name, value) {
    try {
      const s = kind === "session" ? sessionStorage : localStorage;
      if (value === undefined) return s.getItem(name);
      if (value === null) s.removeItem(name);
      else s.setItem(name, value);
    } catch (_) {
      return null;
    }
    return null;
  }

  function show(view) {
    for (const id of ["viewKey", "viewDesk"]) $(id).hidden = id !== view;
    window.scrollTo(0, 0);
  }

  let toastTimer = 0;
  function toast(text) {
    const t = $("toast");
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 2600);
  }

  function setBox(id, text) {
    const box = $(id);
    box.textContent = text || "";
    box.hidden = !text;
  }

  function el(tag, attrs, kids) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === "text") node.textContent = v;
      else if (k === "class") node.className = v;
      else node.setAttribute(k, v);
    }
    for (const kid of kids || []) if (kid != null) node.append(kid);
    return node;
  }

  async function api(action, body) {
    let response;
    try {
      response = await fetch(FN, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: CFG.publishableKey, "x-writer-key": key },
        body: JSON.stringify(Object.assign({ action }, body || {})),
      });
    } catch (_) {
      throw Object.assign(new Error("The desk couldn't reach the server. Check the connection and try again."), { data: null });
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error((data && data.error) || "Something went wrong. Try again.");
      error.status = response.status;
      error.data = data;
      throw error;
    }
    return data;
  }

  function base64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
      reader.onerror = () => reject(new Error("Couldn't read the picture."));
      reader.readAsDataURL(blob);
    });
  }

  // ---------- the key ----------

  async function open(withKey, quiet) {
    key = withKey.trim();
    setBox("keyError", "");
    $("keyButton").disabled = true;
    try {
      brief = await api("brief");
      useBriefTopics();
      store("session", KEY_STORE, key);
      $("who").textContent = "Writing as " + brief.writer;
      $("signOut").hidden = false;
      drawBrief();
      show("viewDesk");
    } catch (error) {
      store("session", KEY_STORE, null);
      if (!quiet) setBox("keyError", error.message);
      show("viewKey");
    } finally {
      $("keyButton").disabled = false;
    }
  }

  $("keyForm").onsubmit = (event) => {
    event.preventDefault();
    open($("writerKey").value);
  };
  $("signOut").onclick = () => {
    store("session", KEY_STORE, null);
    key = "";
    $("who").textContent = "";
    $("signOut").hidden = true;
    $("writerKey").value = "";
    show("viewKey");
  };

  // ---------- step 1: the brief ----------

  function drawBrief() {
    $("guide").innerHTML = window.DOMPurify.sanitize(window.marked.parse(brief.guide || ""));
    const month = new Date(brief.today + "T12:00:00Z").toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
    $("monthName").textContent = month + " and next month";
    $("calendar").replaceChildren(
      el("p", { class: "ed-hint", text: "This month" }),
      el("div", { class: "wd-tags" }, (brief.calendar.this_month || []).map((t) => el("span", { text: t }))),
      el("p", { class: "ed-hint", text: "Next month", style: "margin-top:10px" }),
      el("div", { class: "wd-tags" }, (brief.calendar.next_month || []).map((t) => el("span", { text: t })))
    );

    const topics = brief.topics || {};
    const list = brief.articles || [];
    $("articleCount").textContent = String(list.length);
    $("articles").replaceChildren(
      ...list.map((a) =>
        el("div", {}, [
          el("strong", { text: a.title }),
          el("small", {
            text: [topics[a.topic] || a.topic, "reads/" + a.address, a.published ? "published" : a.yours ? a.review : "draft"].join(" · "),
          }),
          a.headings && a.headings.length ? el("small", { text: a.headings.join(" / ") }) : null,
        ])
      )
    );

    const notes = [];
    for (const a of list.filter((x) => x.yours && !x.published)) {
      if (a.note) notes.push(el("div", { class: "wd-note" }, [el("strong", { text: "N sent back “" + a.title + "”: " }), a.note]));
      else if (a.review === "waiting for N") notes.push(el("div", { class: "ed-ok", text: "“" + a.title + "” is waiting for N to review it." }));
    }
    if ((brief.turned_down || []).length) {
      notes.push(el("p", { class: "ed-hint", text: "N turned these down, so don't write them again: " + brief.turned_down.join("; ") + "." }));
    }
    $("notes").replaceChildren(...notes);
    drawIdeas();
  }

  // ---------- step 2: topic ideas and rule suggestions ----------

  function links(sources) {
    return (sources || []).map((src) => el("a", { href: src.url, target: "_blank", rel: "noopener", text: src.name }));
  }

  function drawIdeas() {
    const ideas = brief.ideas || [];
    $("ideas").replaceChildren(
      ...(ideas.length
        ? ideas.map((idea) => {
            const drop = el("button", { class: "ed-btn small", type: "button", text: "Drop" });
            drop.onclick = async () => {
              drop.disabled = true;
              try {
                await api("drop_note", { id: idea.id });
                await refresh();
              } catch (error) {
                toast(error.message);
                drop.disabled = false;
              }
            };
            return el("li", {}, [
              el("div", {}, [el("strong", { text: idea.question }), el("small", { text: (idea.why_now || "") + " Added " + idea.added + "." }), el("div", {}, links(idea.sources))]),
              drop,
            ]);
          })
        : [el("li", { class: "ed-hint", text: "No ideas yet. Add the first from this week's news." })])
    );
    const pick = $("ideaPick");
    const was = pick.value;
    pick.replaceChildren(new Option("None of them", ""), ...ideas.map((i) => new Option(i.question, i.id)));
    pick.value = ideas.some((i) => i.id === was) ? was : "";
    $("practice").replaceChildren(
      ...(brief.practice_suggestions || []).map((p) => el("li", {}, [el("div", {}, [el("strong", { text: p.rule }), el("small", { text: p.status })])]))
    );
  }

  async function refresh() {
    brief = await api("brief");
      useBriefTopics();
    drawBrief();
  }

  function sourceLines(text) {
    return String(text || "")
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => /^https:\/\//.test(t))
      .map((url) => ({ url }));
  }

  async function addNote(kind) {
    const prefix = kind === "idea" ? "idea" : "practice";
    setBox(prefix + "Error", "");
    if (kind === "practice") setBox("practiceOk", "");
    const button = $(kind === "idea" ? "addIdea" : "addPractice");
    button.disabled = true;
    try {
      const data = await api("add_note", {
        kind,
        title: $(prefix + "Title").value,
        detail: $(prefix + "Detail").value,
        sources: sourceLines($(prefix + "Sources").value),
      });
      for (const f of ["Title", "Detail", "Sources"]) $(prefix + f).value = "";
      await refresh();
      if (kind === "practice") setBox("practiceOk", data.message);
      else toast("Idea added");
    } catch (error) {
      setBox(prefix + "Error", error.message);
    } finally {
      button.disabled = false;
    }
  }
  $("addIdea").onclick = () => addNote("idea");
  $("addPractice").onclick = () => addNote("practice");

  // ---------- step 3: the article ----------

  const TEMPLATE = [
    "Title: A question people ask, in 20 to 60 characters?",
    "Subtitle: One sentence of 70 to 160 characters that answers the title.",
    "Topic: pay_tax",
    "Related: tax-code, payslip",
    "",
    "## A question people type into Google?",
    "The plain answer in one or two sentences, 60 words at most.",
    "",
    "Then the detail.",
    "",
    "```chart",
    "type: bars",
    "title: The point of the chart in a few words",
    "subtitle: What and when, for example 2026 to 2027",
    "caption: One sentence saying what the chart shows",
    "First thing | 1200 | £1,200",
    "Second thing | 800 | £800",
    "```",
    "",
    "## A second question?",
    "The plain answer first.",
    "",
    "## A worked example",
    "Real pound figures for this tax year.",
    "",
    "## Sources",
    "- GOV.UK, Page name: https://www.gov.uk/...",
    "- MoneyHelper, Page name: https://www.moneyhelper.org.uk/...",
  ].join("\n");

  $("templateButton").onclick = () => {
    if ($("articleText").value.trim()) return toast("Clear the box first to start from the template.");
    $("articleText").value = TEMPLATE;
    textChanged();
  };

  let saveTimer = 0;
  function textChanged() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => store("local", TEXT_STORE, $("articleText").value), 600);
    drawState();
  }
  $("articleText").addEventListener("input", textChanged);

  async function check() {
    const text = $("articleText").value;
    if (!text.trim()) return toast("Paste the article first.");
    $("checkButton").disabled = true;
    $("checkButton").textContent = "Checking…";
    setBox("sendError", "");
    try {
      lastCheck = await api("check", { text });
      checkedText = text;
      if (!$("artPrompt").value && lastCheck.draft.title) $("artPrompt").placeholder = "For example, a scene for: " + lastCheck.draft.title;
      drawState();
      await drawPreview();
      $("stepSend").scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (error) {
      setBox("sendError", error.message);
    } finally {
      $("checkButton").disabled = false;
      $("checkButton").textContent = "Check";
    }
  }
  $("checkButton").onclick = check;

  // The issues to show: the server's, plus the art, which the desk asks for.
  function issues() {
    const out = lastCheck ? lastCheck.issues.slice() : [];
    if (!art) out.unshift({ level: "fix", text: "Pick header art (step 4)." });
    return out;
  }

  function drawState() {
    const stale = lastCheck && checkedText !== $("articleText").value;
    const list = $("issues");
    if (!lastCheck) {
      $("checkScore").textContent = "Press Check to see what needs fixing.";
      list.replaceChildren();
      $("sendButton").disabled = true;
      return;
    }
    const all = issues();
    const fixes = all.filter((i) => i.level === "fix");
    const tips = all.filter((i) => i.level === "tip");
    $("checkScore").textContent = stale
      ? "You've changed the article since the last check. Press Check again."
      : fixes.length
      ? fixes.length + (fixes.length === 1 ? " thing to fix" : " things to fix") + " before it can go to N."
      : "Ready to send." + (tips.length ? " A few tips below are worth a look." : "");
    list.replaceChildren(
      ...fixes.map((i) => el("li", { class: "fix", text: i.text })),
      ...tips.map((i) => el("li", { class: "tip", text: i.text })),
      ...(fixes.length || stale ? [] : [el("li", { class: "ok", text: "House rules, search and AI answers checks all pass." })])
    );
    $("sendButton").disabled = stale || fixes.length > 0;
  }

  // The article as it will look, with its charts drawn in place.
  async function drawPreview() {
    if (!lastCheck) return;
    const d = lastCheck.draft;
    let index = 0;
    const sections = d.sections.map((s) => ({
      heading: s.heading,
      text: s.text.replace(/```chart[^\n]*\n[\s\S]*?```/g, () => {
        const chart = d.charts[index];
        const line = "![" + String((chart && chart.caption) || "Chart").replace(/[\[\]]/g, "") + "](" + PLACEHOLDER + index + ")";
        index++;
        return line;
      }),
    }));
    const model = { id: d.id, title: d.title, dek: d.dek, topic: d.topic in (brief.topics || {}) ? d.topic : "saving", art, sections, sources: d.sources, checked: d.checked, listed: true, related: d.related };
    const box = $("preview");
    try {
      box.replaceChildren(window.NamiReads.articleNode(model, []));
    } catch (_) {
      return;
    }
    for (const img of box.querySelectorAll("img")) {
      const src = img.getAttribute("src") || "";
      if (!src.startsWith(PLACEHOLDER)) continue;
      const i = Number(src.slice(PLACEHOLDER.length));
      const chart = d.charts[i];
      if (!chart) continue;
      try {
        const canvas = await window.NamiCharts.draw(chart);
        img.src = canvas.toDataURL("image/jpeg", 0.9);
        img.removeAttribute("loading");
      } catch (_) {}
    }
  }

  // ---------- step 4: header art ----------

  async function generateArt() {
    const prompt = $("artPrompt").value.replace(/\s+/g, " ").trim();
    setBox("artError", "");
    if (!prompt) return setBox("artError", "Describe the scene in a few words.");
    const button = $("artGenerate");
    if (button.disabled) return;
    button.disabled = true;
    button.textContent = "Generating…";
    try {
      const data = await api("art", { prompt });
      drawOptions(data.scenes || []);
    } catch (error) {
      setBox("artError", error.message);
    } finally {
      button.disabled = false;
      button.textContent = "Generate";
    }
  }
  $("artGenerate").onclick = generateArt;
  $("artPrompt").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      generateArt();
    }
  });

  function drawOptions(scenes) {
    const box = $("artOptions");
    box.replaceChildren();
    for (const option of scenes) {
      let canvas;
      try {
        canvas = window.NamiSceneArt.draw(option.scene, 516, 400);
      } catch (_) {
        continue;
      }
      const b = el("button", { type: "button", "aria-label": "Use " + option.name }, [canvas, el("span", { text: option.name + ". Use this" })]);
      b.onclick = () => useScene(option, b);
      box.append(b);
    }
    box.hidden = !box.children.length;
    if (!box.children.length) setBox("artError", "That didn't come out right. Try again, or word it differently.");
  }

  async function useScene(option, button) {
    if (button.getAttribute("aria-busy") === "true") return;
    button.setAttribute("aria-busy", "true");
    setBox("artError", "");
    try {
      toast("Saving the art…");
      const [W, H] = window.NamiSceneArt.FULL;
      const [w, h] = window.NamiSceneArt.THUMB;
      const full = await window.NamiCharts.jpeg(window.NamiSceneArt.draw(option.scene, W, H), 0.82);
      const thumb = await window.NamiCharts.jpeg(window.NamiSceneArt.draw(option.scene, w, h), 0.82);
      const data = await api("upload", { kind: "art", data: await base64(full), thumb: await base64(thumb) });
      art = data.url;
      $("artPickedImg").src = art;
      $("artPicked").hidden = false;
      $("artState").textContent = "Picked: " + option.name + ".";
      for (const b of $("artOptions").children) b.setAttribute("aria-pressed", String(b === button));
      drawState();
      drawPreview();
      toast("Art picked");
    } catch (error) {
      setBox("artError", "The art didn't save. " + error.message);
    } finally {
      button.removeAttribute("aria-busy");
    }
  }

  // ---------- step 5: send ----------

  // Draws and uploads each chart (once), then swaps every ```chart block in
  // the text for its picture.
  async function withPictures(text, charts) {
    const urls = [];
    for (const chart of charts) {
      const id = JSON.stringify([chart.type, chart.title, chart.subtitle, chart.caption, chart.unit, chart.rows]);
      if (!chartURLs.has(id)) {
        const canvas = await window.NamiCharts.draw(chart);
        const blob = await window.NamiCharts.jpeg(canvas, 0.9);
        const data = await api("upload", { kind: "chart", data: await base64(blob) });
        chartURLs.set(id, data.url);
      }
      urls.push(chartURLs.get(id));
    }
    let index = 0;
    return text.replace(/```chart[^\n]*\n[\s\S]*?```/g, (whole) => {
      const chart = charts[index];
      const url = urls[index];
      index++;
      return chart && url ? window.NamiCharts.pictureLine(chart, url) : whole;
    });
  }

  let message = "";

  async function send(forReview) {
    const text = $("articleText").value;
    setBox("sendError", "");
    setBox("sendOk", "");
    $("copyMessage").hidden = true;
    for (const b of ["sendButton", "saveButton"]) $(b).disabled = true;
    try {
      lastCheck = await api("check", { text });
      checkedText = text;
      drawState();
      if (forReview && issues().some((i) => i.level === "fix")) throw new Error("Fix everything in the list first.");
      toast(forReview ? "Drawing the charts…" : "Saving…");
      const ready = forReview ? await withPictures(text, lastCheck.draft.charts) : text;
      const result = await api("submit", { text: ready, art, send: forReview, idea: forReview ? $("ideaPick").value : "" });
      message = forReview ? "New Nami article ready for review: “" + lastCheck.draft.title + "” " + result.review_link : "";
      setBox("sendOk", forReview
        ? "Sent to N for review. Now tell N: “" + message + "”"
        : "Saved as a draft. It isn't sent to N yet.");
      $("copyMessage").hidden = !forReview;
      if (forReview) {
        store("local", TEXT_STORE, null);
        refresh().catch(() => {});
      }
    } catch (error) {
      if (error.data && error.data.issues) {
        lastCheck = error.data;
        drawState();
      }
      setBox("sendError", error.message);
    } finally {
      $("saveButton").disabled = false;
      drawState();
    }
  }
  $("sendButton").onclick = () => send(true);
  $("saveButton").onclick = () => send(false);
  $("copyMessage").onclick = async () => {
    try {
      await navigator.clipboard.writeText(message);
      toast("Copied");
    } catch (_) {
      toast("Select the message and copy it");
    }
  };

  $("togglePreview").onclick = () => {
    const split = $("split");
    split.classList.toggle("show-preview");
    $("togglePreview").textContent = split.classList.contains("show-preview") ? "Write" : "Preview";
    window.scrollTo(0, 0);
  };

  // ---------- marketing log ----------

  $("marketingSend").onclick = async () => {
    setBox("marketingError", "");
    $("marketingOut").hidden = true;
    let body;
    try {
      body = JSON.parse($("marketingIn").value);
    } catch (_) {
      return setBox("marketingError", "That isn't valid JSON. Check the quotes, commas and brackets.");
    }
    if (!body || !/^marketing_/.test(String(body.action))) {
      return setBox("marketingError", "Start with an action: marketing_guide, marketing_link, marketing_post or marketing_numbers.");
    }
    $("marketingSend").disabled = true;
    try {
      $("marketingOut").textContent = JSON.stringify(await api(body.action, body), null, 2);
      $("marketingOut").hidden = false;
    } catch (error) {
      setBox("marketingError", error.message);
    } finally {
      $("marketingSend").disabled = false;
    }
  };

  // ---------- start ----------

  const kept = store("local", TEXT_STORE);
  if (kept) {
    $("articleText").value = kept;
    $("draftSaved").textContent = "Your last unsent text is back.";
  }
  const saved = store("session", KEY_STORE);
  if (saved) open(saved, true);
  else show("viewKey");
})();
