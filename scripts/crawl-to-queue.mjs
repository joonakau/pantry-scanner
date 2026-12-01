import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "fi-FI,fi;q=0.9,en-US;q=0.8,en;q=0.7",
  "Cache-Control": "no-cache",
};

function getTargetSources(page = 1) {
  return [
    { name: "Liemessä", url: `https://liemessa.fi/feed/?paged=${page}`, type: "rss" },
    { name: "Chocochili", url: `https://chocochili.net/feed/?paged=${page}`, type: "rss" },
    { name: "Hellapoliisi", url: `https://hellapoliisi.fi/feed/?paged=${page}`, type: "rss" },
    { name: "Bella Table", url: "https://www.bellatable.fi/reseptit", type: "html_list" },
    { name: "Viimeistä murua myöten", url: "https://viimeistamuruamyoten.com/reseptit/", type: "html_list" },
    { name: "Yhteishyvä", url: "https://yhteishyva.fi/sitemap.xml", type: "sitemap", filter: "/recipe-" },
  ];
}

function decodeEntitiesAndStripHtml(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<nav[\s\S]*?<\/nav>/gi, " ")
    .replace(/<footer[\s\S]*?<\/footer>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#8211;|&ndash;/gi, "–")
    .replace(/&#8212;|&mdash;/gi, "—")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, "\"")
    .replace(/&#039;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTitle(html, fallbackUrl) {
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  if (h1Match) {
    const cleanH1 = decodeEntitiesAndStripHtml(h1Match[1]);
    if (cleanH1) return cleanH1.slice(0, 200);
  }
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch) {
    return decodeEntitiesAndStripHtml(titleMatch[1]).slice(0, 200);
  }
  return fallbackUrl;
}

function extractRecipeText(html) {
  const jsonLdMatches = [
    ...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi),
  ];

  for (const match of jsonLdMatches) {
    try {
      const parsed = JSON.parse(match[1].trim());
      const items = Array.isArray(parsed) ? parsed : parsed["@graph"] || [parsed];
      const recipeObj = items.find((item) => {
        const t = item?.["@type"];
        return Array.isArray(t) ? t.includes("Recipe") : t === "Recipe";
      });

      if (recipeObj && recipeObj.name) {
        const ing = Array.isArray(recipeObj.recipeIngredient)
          ? recipeObj.recipeIngredient.join("\n")
          : "";
        const steps = Array.isArray(recipeObj.recipeInstructions)
          ? recipeObj.recipeInstructions
              .map((s) => (typeof s === "string" ? s : s?.text || s?.name || ""))
              .filter(Boolean)
              .join("\n")
          : "";

        const combined = `Resepti: ${recipeObj.name}\nAinekset:\n${ing}\nOhjeet:\n${steps}`.trim();
        if (combined.length > 80) {
          return {
            title: decodeEntitiesAndStripHtml(String(recipeObj.name)).slice(0, 200),
            content: combined.slice(0, 15000),
          };
        }
      }
    } catch {}
  }

  return {
    title: extractTitle(html, ""),
    content: decodeEntitiesAndStripHtml(html).slice(0, 15000),
  };
}

function discoverUrls(source, textContent) {
  let discovered = [];

  if (source.type === "rss") {
    const itemMatches = textContent.match(/<item>([\s\S]*?)<\/item>/g) || [];
    for (const item of itemMatches) {
      const linkMatch = item.match(/<link>([\s\S]*?)<\/link>/i);
      if (linkMatch?.[1]) {
        const cleanUrl = linkMatch[1]
          .replace(/<!\[CDATA\[|\]\]>/g, "")
          .trim()
          .split("?")[0];

        const isJunk =
          cleanUrl.endsWith(".fi") ||
          cleanUrl.endsWith(".fi/") ||
          cleanUrl.endsWith(".net") ||
          cleanUrl.endsWith(".net/") ||
          cleanUrl.includes("/tag/") ||
          cleanUrl.includes("/category/") ||
          cleanUrl.includes("viikon-ruokalista");

        if (cleanUrl.startsWith("http") && !isJunk) {
          discovered.push(cleanUrl);
        }
      }
    }
  } else if (source.type === "sitemap") {
    const locMatches = [...textContent.matchAll(/<loc>([\s\S]*?)<\/loc>/gi)].map((m) =>
      m[1].replace(/<!\[CDATA\[|\]\]>/g, "").trim()
    );
    discovered = locMatches.filter(
      (u) => source.filter && u.includes(source.filter) && !u.includes("sivu") && !u.includes("page")
    );
  } else if (source.type === "html_list") {
    const origin = new URL(source.url).origin;
    const hrefMatches = [...textContent.matchAll(/href=["']([^"']+)["']/gi)];
    discovered = hrefMatches
      .map((m) => {
        let u = (m[1] || "").split("?")[0].trim();
        if (u.startsWith("/")) u = origin + u;
        return u;
      })
      .filter(
        (u) =>
          u.startsWith(origin) &&
          (u.includes("/resepti") ||
            u.includes("/recipe") ||
            u.includes("/reseptit/") ||
            u.includes("/recipe-")) &&
          u !== source.url &&
          u !== `${source.url}/` &&
          !u.endsWith("/reseptit") &&
          !u.endsWith("/reseptit/") &&
          !u.includes("wp-json") &&
          !u.includes("pinterest.com") &&
          !u.includes("/tag/") &&
          !u.includes("/category/")
      );
  }

  return Array.from(new Set(discovered));
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runCrawl({ page = 1, maxPerSource = 10 } = {}) {
  const sources = getTargetSources(page);
  let queuedCount = 0;

  for (const source of sources) {
    try {
      console.log(`[Discovery] ${source.name} (page ${page})`);
      const res = await fetch(source.url, { headers: BROWSER_HEADERS });
      if (!res.ok) {
        console.warn(`[Skip] ${source.name} returned HTTP ${res.status}`);
        continue;
      }

      const indexBody = await res.text();
      const urls = discoverUrls(source, indexBody).slice(0, maxPerSource);
      console.log(`[Found] ${source.name}: ${urls.length} candidate URLs`);

      for (const recipeUrl of urls) {
        const [{ data: inQueue }, { data: inRecipes }] = await Promise.all([
          supabase.from("recipe_queue").select("id").eq("url", recipeUrl).maybeSingle(),
          supabase.from("recipes").select("id").eq("url", recipeUrl).maybeSingle(),
        ]);

        if (inQueue || inRecipes) continue;

        const pageRes = await fetch(recipeUrl, { headers: BROWSER_HEADERS });
        if (!pageRes.ok) continue;

        const html = await pageRes.text();
        const extracted = extractRecipeText(html);
        const finalTitle = extracted.title || recipeUrl;

        if (!extracted.content || extracted.content.length < 100) continue;

        const { error } = await supabase.from("recipe_queue").upsert(
          {
            title: finalTitle,
            url: recipeUrl,
            raw_content: extracted.content,
            processed: false,
          },
          { onConflict: "url", ignoreDuplicates: true }
        );

        if (!error) {
          queuedCount++;
          console.log(`[Queued] ${source.name}: ${finalTitle}`);
        }

        await sleep(300);
      }
    } catch (err) {
      console.error(`[Error] ${source.name}:`, err.message);
    }
  }

  console.log(`Done. Queued ${queuedCount} new items into recipe_queue.`);
}

runCrawl({ page: 1, maxPerSource: 100 });
