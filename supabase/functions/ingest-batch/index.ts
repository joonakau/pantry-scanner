import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite']
const BLOCKED_PHRASES = ['yleinen', 'katso ainesosat sivulta', 'katso valmistusohjeet']

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function isTransientError(status: number, message: string): boolean {
  const lower = message.toLowerCase()
  return (
    status === 429 ||
    status === 503 ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('unavailable') ||
    lower.includes('quota')
  )
}

async function callGemini(apiKey: string, prompt: string) {
  let lastErr = 'Unknown Gemini error'

  for (const model of MODELS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(20000),
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
          }),
        }
      )

      const data = await res.json()
      if (!res.ok || data.error) {
        const msg = data?.error?.message || `HTTP ${res.status}`
        lastErr = `${model}: ${msg}`
        if (attempt === 0 && isTransientError(res.status, msg)) {
          await sleep(1000 + Math.floor(Math.random() * 400))
          continue
        }
        break
      }

      return data
    }
  }

  throw new Error(lastErr)
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY')
    if (!GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is undefined")

    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) throw new Error("Supabase credentials missing")

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)

    let body: any = {}
    try {
      body = await req.json()
    } catch (_) {}

    const batchLimit = typeof body.batchSize === 'number' && body.batchSize > 0 && body.batchSize <= 5
      ? body.batchSize
      : 3

    const { data: queueItems, error: fetchError } = await supabase
      .from('recipe_queue')
      .select('*')
      .eq('processed', false)
      .limit(batchLimit)

    if (fetchError) throw fetchError
    if (!queueItems || queueItems.length === 0) {
      return new Response(JSON.stringify({ message: "No recipes to ingest." }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const results = []

    for (const item of queueItems) {
      const { id, title, raw_content, url } = item

      const prompt = `
Analyze the content below and determine if it is a single concrete recipe (not a roundup/listicle like "10 vinkkiä", restaurant/travel guide, cabin/renovation post, sitemap, or category page).
Extract recipe data into strict JSON:
- Set "is_recipe": true ONLY when a specific dish or recipe with actual food ingredients is present; otherwise set "is_recipe": false.
- For "hero_ingredients":
  * Extract ONLY concrete, searchable food ingredients (3 to 8 core ingredients that define the dish).
  * NEVER include recipe categories, meal types, tags, or non-recipe labels (e.g., NEVER output "yleinen", "Broileri- ja kanaruoat", "Kalaruoat ja äyriäiset", "Lasagnet", "Kastikkeet, tahnat ja marinadit", "Kasvisruoat", "Jälkiruoat", or "Leivonnaiset").
  * Normalize EVERY ingredient to lowercase, singular Finnish base form (nominatiivi), including plant proteins and prose mentions:
    "400 g broilerin fileesuikaleita" -> "broileri"
    "1 tlk (400 g) tomaattimurskaa" -> "tomaattimurska"
    "200 g halloumijuustoa" -> "halloumijuusto"
    "1 kesäkurpitsa" -> "kesäkurpitsa"
    "2 kpl kananmunia" -> "kananmuna"
    "1 prk tonnikalaa" -> "tonnikala"
    "vehnägluteeni / seitan" -> "seitan"
  * Omit basic pantry staples (suola, mustapippuri, vesi, öljy).
  * If no valid food ingredients are found, return [].
- For "ingredients_metric":
  * Extract structured ingredients as { "name": "string", "amount": "string", "unit": "string" }.
  * Always separate numeric/fractional quantities into "amount" (e.g. "400", "1/2", "2-3") and measurement units into "unit" (e.g. "g", "dl", "rkl", "tl", "kpl"), putting only the clean ingredient name in "name" (e.g. "broilerin fileesuikale"). Never put the full line or amount/unit inside "name".
  * Use "" for missing "amount" or "unit".
  * Deduplicate exact repeat entries (same ingredient name, amount, and unit) and avoid redundant duplicate lines. Return [] if none found.
- For "steps":
  * Return an array of clear, actionable preparation step strings in natural Finnish (one action per step; include temperatures, times, and doneness cues when mentioned).
  * Omit promo/paywall/navigation lines or vague "Katso ohje" placeholders. Return [] if no real cooking steps are found.

Content:
Title: ${title || ""}
Body: ${(raw_content || url || "").slice(0, 16000)}

Return ONLY valid JSON:
{
  "is_recipe": boolean,
  "title": "string",
  "prep_minutes": number,
  "hero_ingredients": ["string"],
  "ingredients_metric": [{ "name": "string", "amount": "string", "unit": "string" }],
  "steps": ["string"]
}
`

      let geminiData
      try {
        geminiData = await callGemini(GEMINI_API_KEY, prompt)
      } catch (gemErr: any) {
        console.error("Gemini failed for queue item", id, gemErr?.message)
        continue
      }

      const textResponse = geminiData.candidates?.[0]?.content?.parts?.[0]?.text || '{}'
      let parsedData: {
        is_recipe?: boolean
        title?: string
        prep_minutes?: number
        hero_ingredients?: unknown
        ingredients_metric?: unknown
        steps?: unknown
      } = {
        is_recipe: true,
        title,
        prep_minutes: 30,
        hero_ingredients: [],
        ingredients_metric: [],
        steps: [],
      }

      try {
        const cleanJson = textResponse.replace(/```json/gi, '').replace(/```/g, '').trim()
        const jsonStart = cleanJson.indexOf('{')
        const jsonEnd = cleanJson.lastIndexOf('}')
        if (jsonStart !== -1 && jsonEnd !== -1) {
          parsedData = JSON.parse(cleanJson.substring(jsonStart, jsonEnd + 1))
        }
      } catch (_parseErr) {
        console.error("JSON parse failed:", textResponse)
      }

      let cleanTags = Array.isArray(parsedData.hero_ingredients)
        ? Array.from(
            new Set(
              parsedData.hero_ingredients
                .filter((t): t is string => typeof t === 'string')
                .map((t) => t.toLowerCase().trim())
                .filter((t) => t.length > 0 && !BLOCKED_PHRASES.some((b) => t.includes(b)))
            )
          )
        : []

      const cleanIngredientsMetric = Array.isArray(parsedData.ingredients_metric)
        ? parsedData.ingredients_metric
            .filter((ing: any) => ing && typeof ing.name === 'string' && ing.name.trim().length > 0)
            .map((ing: any) => ({
              name: ing.name.trim(),
              amount: typeof ing.amount === 'string' ? ing.amount.trim() : '',
              unit: typeof ing.unit === 'string' ? ing.unit.trim() : '',
            }))
            .filter((ing: any) => !BLOCKED_PHRASES.some((b) => ing.name.toLowerCase().includes(b)))
        : []

      const seenMetric = new Set<string>()
      const dedupedIngredientsMetric = cleanIngredientsMetric.filter((ing: any) => {
        const key = `${ing.name.toLowerCase().replace(/\s+/g, " ")}|${ing.amount.toLowerCase().replace(/\s+/g, " ")}|${ing.unit.toLowerCase().replace(/\s+/g, " ")}`
        if (seenMetric.has(key)) return false
        seenMetric.add(key)
        return true
      })

      const cleanSteps = Array.isArray(parsedData.steps)
        ? parsedData.steps
            .filter((s): s is string => typeof s === 'string')
            .map((s) => s.trim())
            .filter(
              (s) =>
                s.length > 0 &&
                !/^katso (valmistus)?ohje/i.test(s) &&
                !BLOCKED_PHRASES.some((b) => s.toLowerCase().includes(b))
            )
        : []

      const isRecipe = parsedData.is_recipe !== false && cleanTags.length > 0 && cleanSteps.length >= 2
      if (!isRecipe) {
        const { error: skipUpdateError } = await supabase
          .from('recipe_queue')
          .update({ processed: true })
          .eq('id', id)
        if (skipUpdateError) {
          console.error("Queue skip update error:", skipUpdateError)
        }
        results.push({
          title: (typeof parsedData.title === 'string' && parsedData.title.trim()) || title || 'Untitled',
          skipped_non_recipe: true,
          hero_ingredients: [],
          ingredients_metric_count: 0,
          steps_count: 0,
        })
        continue
      }

      const { error: upsertError } = await supabase
        .from('recipes')
        .upsert(
          {
            title: (typeof parsedData.title === 'string' && parsedData.title.trim()) || title || 'Untitled',
            prep_minutes: typeof parsedData.prep_minutes === 'number' && parsedData.prep_minutes > 0 ? parsedData.prep_minutes : 30,
            hero_ingredients: cleanTags,
            canonical_tags: cleanTags,
            all_ingredients: cleanTags,
            ingredients_metric: dedupedIngredientsMetric,
            steps: cleanSteps,
            url,
          },
          { onConflict: 'url' }
        )

      if (upsertError) {
        console.error("Supabase upsert error:", upsertError)
        continue
      }

      const { error: updateError } = await supabase
        .from('recipe_queue')
        .update({ processed: true })
        .eq('id', id)

      if (updateError) {
        console.error("Queue update error:", updateError)
      }

      results.push({
        title: parsedData.title || title,
        hero_ingredients: cleanTags,
        ingredients_metric_count: dedupedIngredientsMetric.length,
        steps_count: cleanSteps.length,
      })
    }

    return new Response(
      JSON.stringify({ success: true, processed_count: results.length, results }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (err: any) {
    console.error("ingest-batch error:", err?.message || err)
    return new Response(
      JSON.stringify({ error: err?.message || "Unexpected error" }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})