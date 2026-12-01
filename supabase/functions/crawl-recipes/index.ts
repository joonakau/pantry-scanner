import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const TARGET_SOURCES = [
  { name: "Liemessä", url: "https://liemessa.fi/feed/", type: "rss" },
  { name: "Chocochili", url: "https://chocochili.net/feed/", type: "rss" },
  { name: "Hellapoliisi", url: "https://hellapoliisi.fi/feed/", type: "rss" },
  { name: "Bella Table", url: "https://www.bellatable.fi/sitemap.xml", type: "sitemap", filter: "/reseptit/" },
  { name: "Viimeistä murua myöten", url: "https://viimeistamuruamyoten.com/reseptit/", type: "html_list" },
  { name: "Yhteishyvä", url: "https://yhteishyva.fi/recipe-sitemap.xml", type: "sitemap", filter: "/reseptit/" },
]

const BROWSER_HEADERS = {
  'User-Agent': 'KeittioAI-Crawler/1.0 (+https://example.fi)',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'fi-FI,fi;q=0.9,en-US;q=0.7',
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#8211;|&ndash;/gi, '–')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractTitle(html: string, fallbackUrl: string): string {
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)
  if (h1Match) {
    const cleanH1 = stripHtmlToText(h1Match[1])
    if (cleanH1) return cleanH1.slice(0, 200)
  }
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  if (titleMatch) {
    return stripHtmlToText(titleMatch[1]).slice(0, 200)
  }
  return fallbackUrl
}

async function fetchWithTimeout(url: string, timeoutMs = 10000) {
  return await fetch(url, {
    headers: BROWSER_HEADERS,
    signal: AbortSignal.timeout(timeoutMs),
  })
}

function discoverUrls(source: any, textContent: string): string[] {
  let urls: string[] = []

  if (source.type === "rss") {
    const itemMatches = textContent.match(/<item>([\s\S]*?)<\/item>/gi) || []
    for (const item of itemMatches) {
      const linkMatch = item.match(/<link>([\s\S]*?)<\/link>/i)
      if (!linkMatch?.[1]) continue
      const cleanUrl = linkMatch[1].replace('<![CDATA[', '').replace(']]>', '').trim().split('?')[0]
      const isJunk =
        /\/(tag|category|kategoria|author|haku|login|cart)\//i.test(cleanUrl) ||
        cleanUrl.includes('viikon-ruokalista') ||
        /^https?:\/\/[^/]+\/?$/i.test(cleanUrl)

      if (cleanUrl.startsWith('http') && !isJunk) {
        urls.push(cleanUrl)
      }
    }
  } else if (source.type === "sitemap") {
    const locMatches = [...textContent.matchAll(/<loc>([\s\S]*?)<\/loc>/gi)].map((m) => m[1].trim())
    urls = locMatches.filter(
      (u) => (!source.filter || u.includes(source.filter)) && !/(sivu|page)/i.test(u)
    )
  } else if (source.type === "html_list") {
    const domain = new URL(source.url).origin
    const hrefMatches = [...textContent.matchAll(/href="([^"]+)"/gi)].map((m) => m[1])
    urls = hrefMatches
      .map((raw) => {
        let u = raw.split('?')[0].trim()
        if (u.startsWith('/')) u = domain + u
        return u
      })
      .filter(
        (u) =>
          u.startsWith(domain) &&
          /(resepti|reseptit|recipe)/i.test(u) &&
          u !== source.url &&
          u !== source.url + '/' &&
          !u.endsWith('/reseptit') &&
          !u.endsWith('/reseptit/') &&
          !/(wp-json|pinterest\.com|\/tag\/|\/category\/)/i.test(u)
      )
  }

  return Array.from(new Set(urls))
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error("Supabase environment variables are missing")
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey)

    let body: any = {}
    try {
      body = await req.json()
    } catch (_) {}

    const offset = typeof body.offset === 'number' && body.offset >= 0 ? body.offset : 0
    const perSourceLimit = typeof body.perSourceLimit === 'number' && body.perSourceLimit > 0 ? body.perSourceLimit : 3
    const maxTotalQueued = typeof body.maxTotalQueued === 'number' && body.maxTotalQueued > 0 ? body.maxTotalQueued : 12

    const queued: Array<{ source: string; url: string; title: string }> = []

    for (const source of TARGET_SOURCES) {
      if (queued.length >= maxTotalQueued) break

      try {
        const res = await fetchWithTimeout(source.url, 10000)
        if (!res.ok) {
          console.warn(`[crawl-recipes] ${source.name} returned ${res.status}`)
          continue
        }

        const xmlOrHtml = await res.text()
        const discovered = discoverUrls(source, xmlOrHtml).slice(offset, offset + perSourceLimit)

        for (const recipeUrl of discovered) {
          if (queued.length >= maxTotalQueued) break

          const { data: existingQueue } = await supabase
            .from('recipe_queue')
            .select('id')
            .eq('url', recipeUrl)
            .maybeSingle()

          if (existingQueue) continue

          const pageRes = await fetchWithTimeout(recipeUrl, 10000)
          if (!pageRes.ok) continue

          const pageHtml = await pageRes.text()
          const pageTitle = extractTitle(pageHtml, recipeUrl)
          const rawContent = stripHtmlToText(pageHtml).slice(0, 12000)

          if (rawContent.length < 150) continue

          const { error: insertError } = await supabase
            .from('recipe_queue')
            .upsert(
              {
                title: pageTitle,
                url: recipeUrl,
                raw_content: rawContent,
                processed: false,
              },
              { onConflict: 'url', ignoreDuplicates: true }
            )

          if (!insertError) {
            queued.push({ source: source.name, url: recipeUrl, title: pageTitle })
          }
        }
      } catch (err: any) {
        console.error(`[crawl-recipes] Error on ${source.name}:`, err?.message || err)
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        queued_count: queued.length,
        pagination: { offset, perSourceLimit, maxTotalQueued },
        queued,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (err: any) {
    console.error("[crawl-recipes] Fatal error:", err?.message || err)
    return new Response(
      JSON.stringify({ success: false, error: err?.message || "Unexpected error" }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
