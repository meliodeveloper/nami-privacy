// Campaign names and links, for the whole articles site.
//
// 1. window.NamiCampaign: the naming rules, used by the editor's Marketing
//    screen. The words and two letter codes are those of marketing_token() in
//    Nami's database and the website's src/nami/campaign.ts.
// 2. Every "Download Nami" link carries a campaign, so Apple's totals say how
//    many downloads the articles bring. A visit that came with utm tags keeps
//    them, here and on the next page of this site, in the address only.
//    Nothing is stored, and no visit is recorded.
(function () {
  "use strict";

  const SOURCES = {
    instagram: "ig", tiktok: "tt", youtube: "yt", threads: "th", facebook: "fb", x: "xx",
    google: "gg", apple_ads: "aa", email: "em", articles: "ar", website: "we", friend: "fr", other: "ot",
  };
  const MEDIUMS = {
    bio: "bi", social: "so", story: "st", search: "se", email: "em", web: "wb",
    paid: "pd", creator: "cr", referral: "rf",
  };
  // Nami's provider token (`pt`), the same in every App Store campaign link.
  // Public. Without it Apple counts nothing, so the link stays plain.
  const PROVIDER_TOKEN = "128625365";
  const STORE = "https://apps.apple.com/app/nami-spending-tracker/id6761417773";
  const WEBSITE = "https://nami.meliolabs.io/";
  const TAGS = ["utm_source", "utm_medium", "utm_campaign", "utm_content"];

  const has = (map, key) => Object.prototype.hasOwnProperty.call(map, key);
  const slug = (raw, max) =>
    String(raw || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f'’]/g, "").replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+/, "").slice(0, max).replace(/-+$/, "");
  const token = (c) => SOURCES[c.source] + "-" + MEDIUMS[c.medium] + "-" + (c.campaign || "general");
  const storeLink = (c) => (PROVIDER_TOKEN ? STORE + "?pt=" + PROVIDER_TOKEN + "&ct=" + token(c) + "&mt=8" : STORE);
  const siteLink = (c, content) => {
    const url = new URL(WEBSITE);
    url.searchParams.set("utm_source", c.source);
    url.searchParams.set("utm_medium", c.medium);
    url.searchParams.set("utm_campaign", c.campaign);
    if (content) url.searchParams.set("utm_content", content);
    return url.toString();
  };

  // This page's campaign: its own tags, or the articles themselves.
  function here() {
    const params = new URLSearchParams(location.search);
    const source = String(params.get("utm_source") || "").toLowerCase();
    const medium = String(params.get("utm_medium") || "").toLowerCase();
    const named = source === "ig" ? "instagram" : source;
    if (!named) return { source: "articles", medium: "web", campaign: "" };
    return {
      source: has(SOURCES, named) ? named : "other",
      medium: has(MEDIUMS, medium) ? medium : "referral",
      campaign: slug(params.get("utm_campaign"), 24),
    };
  }

  window.NamiCampaign = { SOURCES, MEDIUMS, slug, token, storeLink, siteLink, ready: !!PROVIDER_TOKEN };

  // The editor and the writer's desk only need the names.
  if (/^\/reads\/(editor|write)\//.test(location.pathname)) return;

  document.addEventListener("click", function (event) {
    const link = event.target.closest && event.target.closest("a[href]");
    if (!link) return;
    let url;
    try {
      url = new URL(link.href);
    } catch (_) {
      return;
    }
    if (url.hostname === "apps.apple.com" && /\/id6761417773$/.test(url.pathname) && !url.search) {
      if (PROVIDER_TOKEN) link.href = storeLink(here());
    } else if (url.origin === location.origin && url.pathname !== location.pathname) {
      const params = new URLSearchParams(location.search);
      let changed = false;
      for (const tag of TAGS)
        if (params.get(tag) && !url.searchParams.has(tag)) {
          url.searchParams.set(tag, params.get(tag));
          changed = true;
        }
      if (changed) link.href = url.toString();
    }
  }, true);
})();
