// Marketing (N, 2 January 2027): campaign links, costs and posts, kept in
// Nami's database and passed on to PostHog by it. Uses the article editor's
// sign-in and helpers (window.NamiEditorKit) and the naming rules in
// assets/campaign.js. The database decides who may write
// (public.is_content_editor()).
(function () {
  "use strict";

  const K = window.NamiEditorKit;
  const C = window.NamiCampaign;
  if (!K || !C) return;
  const { sb, $, h, show, toast, plain, ask, SITE } = K;

  const SOURCES = {
    instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", threads: "Threads", facebook: "Facebook", x: "X",
    google: "Google", apple_ads: "Apple Ads", email: "Email", articles: "Nami Articles", website: "Nami's website",
    friend: "A friend or referral", other: "Somewhere else",
  };
  const MEDIUMS = {
    bio: "The link in the bio", social: "A post", story: "A story with a link", paid: "An ad", creator: "A creator's post",
    referral: "A referral", search: "Search", email: "An email", web: "A web page",
  };
  // The kinds that make sense in each place, the usual one first.
  const KINDS = {
    instagram: ["bio", "story", "paid", "creator", "social"], tiktok: ["bio", "paid", "creator", "social"],
    youtube: ["social", "bio", "paid", "creator"], threads: ["social", "bio", "creator"], facebook: ["social", "story", "bio", "paid", "creator"],
    x: ["social", "bio", "paid", "creator"], google: ["paid", "search"], apple_ads: ["paid"], email: ["email"], articles: ["web"],
    website: ["web"], friend: ["referral"], other: ["web", "referral", "creator", "paid"],
  };
  const PLATFORMS = ["instagram", "tiktok", "youtube", "threads", "facebook", "x"];
  const TOOLS = { grokbot: "GrokBot", higgsfield: "Higgsfield", other: "Another tool", by_hand: "By hand" };
  const NUMBERS = {
    reach: "Reach", views: "Views", likes: "Likes", comments: "Comments", shares: "Shares", saves: "Saves",
    profile_visits: "Profile visits", follows: "Follows", link_clicks: "Link taps",
  };
  const REPEATS = { once: "", monthly: " a month", yearly: " a year" };
  const FORMATS = { reel: "Reel or Short", carousel: "Carousel", image: "Image", story: "Story", video: "Longer video", text: "Text" };

  let campaigns = [], posts = [], costs = [];
  let cost = null, post = null; // the row being edited: {} when new

  const pounds = (pence) => (pence / 100).toLocaleString("en-GB", { style: "currency", currency: "GBP" });
  const day = (iso) => new Date(iso + (iso.length === 10 ? "T12:00:00" : "")).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const localDay = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const localMinute = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const empty = (text) => h("li", { class: "mk-empty", text });
  const option = (value, text) => h("option", { value, text });
  const campaignName = (c) => c.title + " (" + SOURCES[c.source] + ", " + MEDIUMS[c.medium].toLowerCase() + ")";

  function fail(error) {
    const text = String((error && (error.message || error.code)) || "");
    $("mkError").textContent = (error && error.code === "42P01") || (error && error.code === "PGRST205") || /marketing_\w+.*(does not exist|not find)/.test(text)
      ? "Marketing isn't switched on in Nami's database yet. Claude is adding it. Try again a little later."
      : error && error.code === "23505" ? "That one is already saved. Look for it in the list."
      : error && error.code === "23514" ? "Something in the form isn't allowed. Check the names, amounts and dates."
      : plain(error);
    $("mkError").hidden = false;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  const clearError = () => ($("mkError").hidden = true);

  async function load() {
    const [a, b, c] = await Promise.all([
      sb.from("marketing_campaigns").select("*").order("created_at", { ascending: false }),
      sb.from("marketing_posts").select("*").order("published_at", { ascending: false }).limit(300),
      sb.from("marketing_costs").select("*").order("starts_on", { ascending: false }),
    ]);
    const error = a.error || b.error || c.error;
    $("mkAll").hidden = !!error;
    if (error) return fail(error);
    clearError();
    campaigns = a.data || [];
    posts = b.data || [];
    costs = c.data || [];
    draw();
  }

  function draw() {
    for (const [id, none] of [["mkCostCampaign", "All of Nami's marketing"], ["mkPostCampaign", "None"]]) {
      const was = $(id).value;
      $(id).replaceChildren(option("", none), ...campaigns.map((c) => option(c.id, campaignName(c))));
      $(id).value = was;
    }

    $("mkCampaigns").replaceChildren(...(campaigns.length ? campaigns.map((c) => {
      const n = posts.filter((p) => p.campaign_id === c.id).length;
      const b = h("button", { type: "button" }, [
        h("span", { class: "hm-row-main" }, [h("strong", { text: c.title }), h("span", { class: "hm-row-meta", text:
          SOURCES[c.source] + ", " + MEDIUMS[c.medium].toLowerCase() + (c.creator ? ", @" + c.creator : "") + (n ? " · " + n + (n === 1 ? " post" : " posts") : "") + (c.made_by === "editor" ? "" : " · made by " + c.made_by) })]),
      ]);
      b.onclick = () => {
        $("mkSource").value = c.source;
        drawKinds(c.medium);
        $("mkCampaign").value = c.campaign;
        $("mkCreator").value = c.creator ? "@" + c.creator : "";
        drawLinks();
        $("mkLinkForm").scrollIntoView({ behavior: "smooth", block: "center" });
      };
      return h("li", {}, [b]);
    }) : [empty("None yet. Copy a link above and its campaign shows here.")]));

    $("mkCosts").replaceChildren(...(costs.length ? costs.map((k) => {
      const c = campaigns.find((x) => x.id === k.campaign_id);
      const b = h("button", { type: "button" }, [
        h("span", { class: "hm-row-main" }, [h("strong", { text: k.name }), h("span", { class: "hm-row-meta", text:
          (k.repeats === "once" ? "Paid " : "Since ") + day(k.starts_on) + (k.ends_on ? ", cancelled " + day(k.ends_on) : "") + (k.nami_percent < 100 ? " · " + k.nami_percent + "% for Nami" : "") + (c ? " · " + c.title : "") })]),
        h("span", { class: "ed-spacer" }), h("span", { class: "mk-amount", text: pounds(k.amount_pence) + REPEATS[k.repeats] }),
      ]);
      b.onclick = () => openCost(k);
      return h("li", {}, [b]);
    }) : [empty("No costs yet. Start with what you pay for GrokBot and Higgsfield.")]));
    const today = localDay(new Date());
    const monthly = costs.filter((k) => k.repeats !== "once" && k.starts_on <= today && (!k.ends_on || k.ends_on >= today))
      .reduce((sum, k) => sum + (k.amount_pence * k.nami_percent) / 100 / (k.repeats === "yearly" ? 12 : 1), 0);
    $("mkCostSum").textContent = monthly
      ? "Nami's marketing subscriptions come to " + pounds(Math.round(monthly)) + " a month."
      : "Subscriptions like GrokBot and Higgsfield, ads and creators. The reports use these to work out what each customer cost.";

    $("mkPosts").replaceChildren(...(posts.length ? posts.map((p) => {
      const seen = ["reach", "profile_visits", "link_clicks"].filter((n) => p[n] !== null).map((n) => p[n].toLocaleString("en-GB") + " " + NUMBERS[n].toLowerCase());
      const b = h("button", { type: "button" }, [
        h("span", { class: "hm-row-main" }, [h("strong", { text: p.title }), h("span", { class: "hm-row-meta", text:
          SOURCES[p.source] + " " + FORMATS[p.format].toLowerCase() + " · " + day(p.published_at) + (seen.length ? " · " + seen.join(", ") : "") })]),
      ]);
      b.onclick = () => openPost(p);
      return h("li", {}, [b]);
    }) : [empty("No posts logged yet.")]));
  }

  // ---------- links ----------

  function drawKinds(pick) {
    const kinds = KINDS[$("mkSource").value];
    const was = pick || $("mkMedium").value;
    const list = pick && !kinds.includes(pick) ? kinds.concat(pick) : kinds;
    $("mkMedium").replaceChildren(...list.map((m) => option(m, MEDIUMS[m])));
    $("mkMedium").value = list.includes(was) ? was : list[0];
  }

  function wanted() {
    const medium = $("mkMedium").value;
    const creator = medium === "creator" ? $("mkCreator").value.trim().replace(/^@/, "") : "";
    const title = $("mkCampaign").value.replace(/\s+/g, " ").trim();
    let campaign = C.slug(title, 24);
    // A creator's own name leads, so each is counted apart.
    const who = C.slug(creator, 12);
    if (who && !(campaign + "-").startsWith(who + "-")) campaign = C.slug(who + "-" + campaign, 24);
    return { source: $("mkSource").value, medium, campaign, title, creator };
  }

  function drawLinks() {
    const c = wanted();
    $("mkCreatorField").hidden = c.medium !== "creator";
    const ready = C.slug(c.title, 24).length >= 2 && (c.medium !== "creator" || c.creator);
    $("mkLinks").hidden = !ready;
    $("mkSaved").textContent = "";
    if (!ready) return;
    $("mkSiteLink").textContent = C.siteLink(c);
    $("mkStoreLink").textContent = C.storeLink(c);
    $("mkCopyStore").disabled = !C.ready;
    $("mkStoreNote").textContent = C.ready
      ? "One tap fewer. Apple counts its downloads, once at least five people have downloaded from it."
      : "Nearly ready. This needs Nami's link code from App Store Connect, which Claude is adding.";
    const there = campaigns.find((x) => x.source === c.source && x.medium === c.medium && x.campaign === c.campaign);
    if (there) $("mkSaved").textContent = "You already have this campaign. These are its links.";
  }

  async function copyLink(link) {
    clearError();
    const c = wanted();
    try {
      await navigator.clipboard.writeText(link);
      toast("Link copied");
    } catch (_) {
      toast("Select the link and copy it");
    }
    if (campaigns.some((x) => x.source === c.source && x.medium === c.medium && x.campaign === c.campaign)) return;
    const { data, error } = await sb.from("marketing_campaigns")
      .insert({ source: c.source, medium: c.medium, campaign: c.campaign, title: c.title.slice(0, 80), creator: c.creator || null }).select().single();
    if (error) return fail(error);
    campaigns.unshift(data);
    draw();
    $("mkSaved").textContent = "Saved to your campaigns.";
  }

  // ---------- costs ----------

  function openCost(k) {
    cost = k || {};
    $("mkCostName").value = cost.name || "";
    $("mkCostKind").value = cost.kind || "tool";
    $("mkCostAmount").value = cost.amount_pence ? (cost.amount_pence / 100).toFixed(2) : "";
    $("mkCostRepeats").value = cost.repeats || "monthly";
    $("mkCostStart").value = cost.starts_on || localDay(new Date());
    $("mkCostEnd").value = cost.ends_on || "";
    const share = cost.nami_percent || 100;
    const shares = [100, 75, 50, 33, 25, 10];
    if (!shares.includes(share)) shares.push(share);
    $("mkCostShare").replaceChildren(...shares.map((n) => option(String(n), n === 100 ? "All of it" : n === 50 ? "Half" : n + "%")));
    $("mkCostShare").value = String(share);
    $("mkCostCampaign").value = cost.campaign_id || "";
    $("mkCostDelete").hidden = !cost.id;
    drawRepeats();
    $("mkCostForm").hidden = false;
    $("mkCostForm").scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function drawRepeats() {
    const once = $("mkCostRepeats").value === "once";
    $("mkCostEndField").hidden = once;
    $("mkCostStartLabel").textContent = once ? "Paid on" : "First paid";
  }

  // "£1,234.50" to pence; null when it isn't an amount.
  function pence(text) {
    const clean = text.replace(/[£,\s]/g, "");
    return /^\d+(\.\d{1,2})?$/.test(clean) ? Math.round(Number(clean) * 100) : null;
  }

  async function saveCost(event) {
    event.preventDefault();
    clearError();
    const amount = pence($("mkCostAmount").value);
    const repeats = $("mkCostRepeats").value;
    const ends = repeats === "once" ? null : $("mkCostEnd").value || null;
    const name = $("mkCostName").value.trim();
    if (!name) return fail(new Error("Say what the cost is for, like Higgsfield."));
    if (!amount) return fail(new Error("Enter the amount in pounds, like 24.00."));
    if (!$("mkCostStart").value) return fail(new Error("Pick the day it was first paid."));
    if (ends && ends < $("mkCostStart").value) return fail(new Error("The cancelled day has to be after it was first paid."));
    const row = {
      name, kind: $("mkCostKind").value, amount_pence: amount, repeats, starts_on: $("mkCostStart").value, ends_on: ends,
      nami_percent: Number($("mkCostShare").value), campaign_id: $("mkCostCampaign").value || null,
    };
    await save("marketing_costs", cost, row, "mkCostForm", "Cost saved");
  }

  // ---------- posts ----------

  function openPost(p) {
    post = p || {};
    $("mkPostTitle").value = post.title || "";
    $("mkPostSource").value = post.source || "instagram";
    $("mkPostFormat").value = post.format || "reel";
    $("mkPostWhen").value = localMinute(post.published_at ? new Date(post.published_at) : new Date());
    $("mkPostUrl").value = post.url || "";
    $("mkPostCampaign").value = post.campaign_id || "";
    $("mkPostCredits").value = post.higgsfield_credits ?? "";
    $("mkPostCost").value = post.production_pence == null ? "" : (post.production_pence / 100).toFixed(2);
    for (const box of $("mkPostTools").querySelectorAll("input")) box.checked = (post.made_with || []).includes(box.value);
    for (const n of Object.keys(NUMBERS)) $("mkN_" + n).value = post[n] ?? "";
    $("mkPostDelete").hidden = !post.id;
    $("mkPostForm").hidden = false;
    $("mkPostForm").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function savePost(event) {
    event.preventDefault();
    clearError();
    const title = $("mkPostTitle").value.replace(/\s+/g, " ").trim();
    const when = new Date($("mkPostWhen").value);
    const url = $("mkPostUrl").value.trim();
    const extra = $("mkPostCost").value.trim();
    const credits = $("mkPostCredits").value.trim();
    if (!title) return fail(new Error("Give the post a title."));
    if (isNaN(when)) return fail(new Error("Pick when it went out."));
    if (url && !/^https:\/\/\S{4,}$/.test(url)) return fail(new Error("The link must be the post's full address, starting https://."));
    if (extra && pence(extra) === null) return fail(new Error("Enter the extra cost in pounds, like 12.50."));
    if (credits && !/^\d+(\.\d+)?$/.test(credits)) return fail(new Error("Enter the Higgsfield credits as a number."));
    const row = {
      title, source: $("mkPostSource").value, format: $("mkPostFormat").value, published_at: when.toISOString(),
      url: url ? (/youtube|youtu\.be/.test(url) ? url : url.replace(/[?#].*$/, "")) : null, campaign_id: $("mkPostCampaign").value || null,
      made_with: [...$("mkPostTools").querySelectorAll("input:checked")].map((b) => b.value),
      higgsfield_credits: credits ? Number(credits) : null, production_pence: extra ? pence(extra) : null,
    };
    let changed = false;
    for (const [n, label] of Object.entries(NUMBERS)) {
      const text = $("mkN_" + n).value.replace(/[,\s]/g, "");
      if (text && !/^\d+$/.test(text)) return fail(new Error(label + " must be a whole number."));
      row[n] = text ? Number(text) : null;
      if (row[n] !== (post[n] ?? null)) changed = true;
    }
    if (changed) row.numbers_at = new Date().toISOString();
    if (!post.id) {
      const base = C.SOURCES[row.source] + "-" + when.toLocaleDateString("en-CA", { timeZone: "Europe/London" }).replace(/-/g, "").slice(2) + "-" + row.format + "-" + (C.slug(title, 30) || "post");
      row.code = base;
      for (let n = 2; posts.some((p) => p.code === row.code); n++) row.code = base + "-" + n;
    }
    await save("marketing_posts", post, row, "mkPostForm", "Post saved");
  }

  async function save(table, was, row, form, done) {
    const button = $(form).querySelector("[type=submit]");
    button.disabled = true;
    const { error } = was.id ? await sb.from(table).update(row).eq("id", was.id) : await sb.from(table).insert(row);
    button.disabled = false;
    if (error) return fail(error);
    $(form).hidden = true;
    toast(done);
    await load();
  }

  async function remove(table, was, form, title, text) {
    if (!(await ask(title, text, "Delete"))) return;
    const { error } = await sb.from(table).delete().eq("id", was.id);
    if (error) return fail(error);
    $(form).hidden = true;
    toast("Deleted");
    await load();
  }

  // ---------- App Store numbers ----------

  // Read by Nami's server with a key that is never on this page: here it is
  // only said whether that works, and what to put right when it doesn't.
  const STORE_NAMES = [
    ["APPLE_REPORTS_KEY", "Everything in the file you downloaded. Open it in TextEdit and copy it all."],
    ["APPLE_REPORTS_KEY_ID", "The Key ID, beside the key's name in App Store Connect."],
    ["APPLE_REPORTS_ISSUER_ID", "The Issuer ID, above the list of keys."],
    ["APPLE_VENDOR_NUMBER", "The number under your company's name, top left in Payments and Financial Reports."],
  ];
  const STORE_STATES = {
    no_key: "Not connected yet. Connect it once and each day's downloads, views and sales go to the dashboard by themselves.",
    key_unreadable: "The key can't be read. Paste everything in the downloaded file into APPLE_REPORTS_KEY again, its first and last lines included.",
    key_refused: "Apple didn't accept the key. Check that APPLE_REPORTS_KEY_ID and APPLE_REPORTS_ISSUER_ID belong to the key you pasted, and that it's still active.",
    key_not_allowed: "Apple says this key can't read reports. Make a new one with Access set to Sales and Reports.",
    wrong_vendor: "Apple doesn't know that vendor number. Check APPLE_VENDOR_NUMBER.",
    report_changed: "Apple's report doesn't look the way Nami expects, so nothing was counted. Ask Claude to look at it.",
    apple_unavailable: "Apple didn't answer. Nami tries again every hour.",
  };

  // Views, sources and campaigns: a second kind of report, which Apple makes only
  // once it has been asked to.
  const REPORT_STATES = {
    not_requested: "Views and campaigns: Apple hasn't been asked to make these yet. Ask Claude to set it up.",
    being_made: "Views and campaigns: Apple is making the first ones. That takes one to two days.",
    stopped: "Views and campaigns: Apple stopped making these because nothing read them for a while. Ask Claude to start them again.",
    key_refused: "Views and campaigns: Apple didn't accept the key. Nami tries again every hour.",
    key_not_allowed: "Views and campaigns: this key isn't allowed to read them. Check that its Access is Sales and Reports.",
    report_changed: "Views and campaigns: Apple's report doesn't look the way Nami expects, so it wasn't counted. Ask Claude to look at it.",
    apple_unavailable: "Views and campaigns: Apple didn't answer. Nami tries again every hour.",
  };

  async function readStore() {
    const since = new Date(Date.now() - 31 * 86400000).toISOString().slice(0, 10);
    const [status, days, seen] = await Promise.all([
      sb.from("app_store_status").select("state, checked_at, reports_state, reports_checked_at").maybeSingle(),
      sb.from("app_store_days").select("day, first_downloads").gte("day", since).order("day", { ascending: false }),
      sb.from("app_store_reports").select("period, rows").eq("report", "engagement").eq("granularity", "daily").gte("period", since).order("period", { ascending: false }),
    ]);
    if (status.error || days.error || seen.error) return null;
    const s = status.data || { state: "no_key" };
    return { state: s.state, at: s.checked_at || "", reports: s.reports_state, reportsAt: s.reports_checked_at || "", days: days.data || [], seen: seen.data || [] };
  }

  const count = (n, one, many) => n.toLocaleString("en-GB") + " " + (n === 1 ? one : many);

  function reportsLine(store) {
    if (store.state !== "working" || !store.reports) return "";
    if (store.reports !== "working") return REPORT_STATES[store.reports] || REPORT_STATES.report_changed;
    if (!store.seen.length) return "Views and campaigns: connected. Apple hasn't sent a day yet.";
    const sum = (name) => store.seen.slice(0, 30).reduce((all, d) => all + d.rows.reduce((n, row) => n + (row[name] || 0), 0), 0);
    return "Seen " + count(sum("impressions"), "time", "times") + " on the App Store, with " + count(sum("page_views"), "page view", "page views") + ", in the 30 days to " + day(store.seen[0].period) + ".";
  }

  function drawStore(store) {
    $("mkStoreCard").hidden = !store;
    if (!store) return;
    const last = store.days[0];
    const n = store.days.slice(0, 30).reduce((sum, d) => sum + d.first_downloads, 0);
    // It checks every hour, so a check this old means the checking itself stopped.
    const quiet = store.at && Date.now() - new Date(store.at) > 6 * 3600000;
    $("mkStoreState").textContent = quiet ? "Nami last checked on " + day(store.at) + " and should check every hour. Press Check now. If that doesn't help, ask Claude to look at it."
      : store.state !== "working" ? STORE_STATES[store.state] || STORE_STATES.report_changed
      : last ? count(n, "first download", "first downloads") + " in the 30 days to " + day(last.day) + ". Apple sends each day's total the day after."
      : "Connected. Apple hasn't sent a day yet.";
    const line = quiet ? "" : reportsLine(store);
    $("mkStoreReports").textContent = line;
    $("mkStoreReports").hidden = !line;
    $("mkStoreSteps").hidden = store.state === "working";
    $("mkStoreSteps").open = store.state !== "working" && store.state !== "apple_unavailable";
  }

  async function checkStore() {
    const button = $("mkStoreCheck");
    const before = await readStore();
    button.disabled = true;
    button.textContent = "Checking\u2026";
    const { error } = await sb.rpc("app_store_check_now");
    let now = null;
    for (let i = 0; !error && i < 20 && !(now && before && now.at !== before.at && now.reportsAt !== before.reportsAt); i++) {
      await new Promise((go) => setTimeout(go, window.NAMI_STORE_WAIT || 2500));
      now = await readStore();
    }
    button.disabled = false;
    button.textContent = "Check now";
    if (!now || !before || now.at === before.at) return toast("No answer yet. Try again in a minute.");
    drawStore(now);
    toast(now.state === "working" ? "It's working." : "Checked. It isn't working yet.");
  }

  // ---------- GrokBot ----------

  const ENDPOINT = window.NAMI_CONFIG.supabaseUrl + "/functions/v1/article-writer";

  function agentText() {
    return [
      "Nami marketing log: add this to your Instagram work for Nami",
      "",
      "Why: N wants to know which posts bring people to Nami, and whether the tools that make them pay for themselves. So every link you share and every post you publish is logged, with the same names everywhere.",
      "",
      "How to send something",
      "Send a POST request with JSON to " + ENDPOINT,
      "Headers: Content-Type: application/json, and x-writer-key: the writer key you already use for Nami articles. Keep the key private. Never put it in a link, a post or a picture.",
      "If you can't send requests yourself, open the Writer's desk (" + SITE + "/reads/write/), find Marketing log, paste the same JSON and press Send.",
      "",
      "1. Read the rules and the list of campaigns (start of each week)",
      '{ "action": "marketing_guide" }',
      "The answer has the words you may use, every campaign so far and the posts you've logged. If it ever differs from this note, follow the answer.",
      "",
      "2. Get a link (before you draft a post, story or bio change)",
      '{ "action": "marketing_link", "source": "instagram", "medium": "story", "campaign": "payday-week", "title": "Payday week" }',
      "medium: bio for the profile link, story for a story's link sticker, social for a normal post, paid for an ad, creator for a creator's post (add \"creator\": \"their handle\", and start the campaign with their name, like mia-payday).",
      "Use website_link from the answer wherever a link can be tapped. A link in an Instagram caption can't be tapped, so say \"link in bio\" there instead.",
      "",
      "3. Log a post (as soon as it's live, after N approved it)",
      '{ "action": "marketing_post", "source": "instagram", "medium": "social", "campaign": "payday-week", "format": "reel", "title": "Three payday habits", "published_at": "2027-01-04T18:30:00Z", "url": "https://www.instagram.com/reel/...", "made_with": ["grokbot", "higgsfield"], "higgsfield_credits": 7.5 }',
      "format: reel, carousel, image, story, video or text. Take the credits from Higgsfield's own history for that piece, tries that weren't used included. Add \"extra_cost_gbp\" only for money spent on this one post. Sending the same url again updates it.",
      "Copy url from the post itself, because it's how the post is matched to Instagram's own numbers. Log stories too, with medium and format both story. The answer has the post's code. Keep it for step 4.",
      "",
      "4. Stories only: send the numbers just before the 24 hours are up",
      '{ "action": "marketing_numbers", "code": "ig-270104-story-payday-poll", "reach": 84, "views": 96, "profile_visits": 3, "link_clicks": 2 }',
      "Instagram drops a story's numbers after a day. Send totals as Instagram shows them and leave out any you can't see. Never guess or round one up. You don't need to do this for reels, pictures or carousels on @trynami.app, because their numbers arrive by themselves. For any other app, send them after 1, 7 and 28 days.",
      "",
      "App Store links",
      "Prefer website_link: someone who arrives by it keeps the campaign when they tap the App Store button. Use app_store_link only where a link should open the App Store directly, and never change it.",
      "Apple shows a campaign only after at least 5 people have installed through it, so a small one reads as nothing at first. That doesn't mean it failed.",
      "",
      "What not to do",
      "- Don't say a post caused downloads or sign ups. Nobody can see which person a download was. The reports show what's proved, what people told us and what is only an estimate.",
      "- Don't make up a source, medium or format. If nothing fits, ask N.",
      "- Nothing here changes N's approval: no post goes live without it.",
    ].join("\n");
  }
  window.NamiMarketingAgentText = agentText;

  // ---------- wiring ----------

  $("mkSource").replaceChildren(...Object.keys(SOURCES).map((s) => option(s, SOURCES[s])));
  $("mkPostSource").replaceChildren(...PLATFORMS.map((s) => option(s, SOURCES[s])));
  $("mkPostTools").replaceChildren(...Object.keys(TOOLS).map((t) => h("label", { class: "hm-check" }, [h("input", { type: "checkbox", value: t }), TOOLS[t]])));
  $("mkPostNumbers").replaceChildren(...Object.keys(NUMBERS).map((n) => h("label", { class: "ed-field" }, [h("span", { text: NUMBERS[n] }), h("input", { class: "ed-input", id: "mkN_" + n, inputmode: "numeric", autocomplete: "off" })])));
  $("mkStoreNames").replaceChildren(...STORE_NAMES.map(([name, what]) => {
    const b = h("button", { class: "ed-btn small", type: "button", text: "Copy name", "aria-label": "Copy " + name });
    b.onclick = async () => {
      try {
        await navigator.clipboard.writeText(name);
        toast("Name copied");
      } catch (_) {
        toast("Select the name and copy it");
      }
    };
    return h("div", { class: "mk-link" }, [h("div", {}, [h("code", { text: name }), h("small", { text: what, style: "margin-bottom:0" })]), b]);
  }));
  drawKinds();

  $("openMarketing").onclick = async () => {
    show("viewMarketing");
    $("mkCostForm").hidden = $("mkPostForm").hidden = true;
    clearError();
    drawLinks();
    await load();
    drawStore(await readStore());
  };
  $("marketingBack").onclick = () => K.backHome();
  $("mkSource").onchange = () => { drawKinds(); drawLinks(); };
  $("mkMedium").onchange = drawLinks;
  $("mkCampaign").oninput = drawLinks;
  $("mkCreator").oninput = drawLinks;
  $("mkLinkForm").onsubmit = (event) => event.preventDefault();
  $("mkCopySite").onclick = () => copyLink($("mkSiteLink").textContent);
  $("mkCopyStore").onclick = () => copyLink($("mkStoreLink").textContent);
  $("mkAddCost").onclick = () => openCost(null);
  $("mkCostCancel").onclick = () => ($("mkCostForm").hidden = true);
  $("mkCostRepeats").onchange = drawRepeats;
  $("mkCostForm").onsubmit = saveCost;
  $("mkCostDelete").onclick = () => remove("marketing_costs", cost, "mkCostForm", "Delete this cost?", "It comes out of the reports too, past months included. If you stopped paying, fill in Cancelled on instead.");
  $("mkAddPost").onclick = () => openPost(null);
  $("mkPostCancel").onclick = () => ($("mkPostForm").hidden = true);
  $("mkPostForm").onsubmit = savePost;
  $("mkPostDelete").onclick = () => remove("marketing_posts", post, "mkPostForm", "Delete this post?", "It comes out of the reports too. The post itself stays where it was published.");
  $("mkStoreCheck").onclick = checkStore;
  $("mkCopyAgent").onclick = async () => {
    try {
      await navigator.clipboard.writeText(agentText());
      toast("Copied. Paste it into GrokBot.");
    } catch (_) {
      toast("Couldn't copy. Try again.");
    }
  };
})();
