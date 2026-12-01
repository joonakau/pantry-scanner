import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'npm:@supabase/supabase-js@2'
import { normalizeIngredientList } from "../_shared/normalizeIngredient.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const GEMINI_TEXT_MODELS = [
  { name: 'gemini-3.5-flash-lite', timeoutMs: 11000 },
  { name: 'gemini-3.8-flash', timeoutMs: 13000 },
]

const OPENROUTER_TEXT_MODELS = [
  'google/gemma-4-26b-a4b-it:free',
  'qwen/qwen3.8-27b:free',
  'openrouter/free',
]

const BLOCKED_TAGS = new Set([
  'yleinen',
  'finnish',
  'recipe',
  'resepti',
  'katso ainesosat sivulta',
  'katso valmistusohjeet',
])

function cleanFinnishTags(raw: unknown, maxItems = 15): string[] {
  if (!Array.isArray(raw)) return []
  return Array.from(
    new Set(
      raw
        .filter((t): t is string => typeof t === 'string')
        .map((t) => t.toLowerCase().trim())
        .filter((t) => t.length > 1 && !BLOCKED_TAGS.has(t))
    )
  ).slice(0, maxItems)
}

function parseJsonObject(rawText: string): Record<string, any> | null {
  try {
    const cleaned = String(rawText).replace(/```json/gi, '').replace(/```/g, '').trim()
    const start = cleaned.indexOf('{')
    const end = cleaned.lastIndexOf('}')
    if (start === -1 || end === -1) return null
    return JSON.parse(cleaned.slice(start, end + 1))
  } catch {
    return null
  }
}

function buildExtractionPrompt(rawText: string, postUrl: string): string {
  return [
    "You are a culinary data ingestion engine for a Finnish recipe app (Keittiö AI).",
    "Analyze this social media post caption/transcript and extract the recipe in Finnish into clean JSON matching this exact structure:",
    "{",
    "  \"is_recipe\": true,",
    "  \"title\": \"Recipe Name in Finnish\",",
    "  \"prep_minutes\": number,",
    "  \"virality_score\": 92,",
    "  \"hero_ingredients\": [\"1-3 main singular Finnish nominative ingredients, e.g. sipuli, kana\"],",
    "  \"all_ingredients\": [\"all singular Finnish nominative ingredient tags, e.g. sipuli, tomaatti, pasta\"],",
    "  \"canonical_tags\": [\"same clean lowercase singular Finnish ingredient tags\"],",
    "  \"ingredients_metric\": [{\"name\": \"ingredient with amount in Finnish\", \"amount\": \"\"}],",
    "  \"steps\": [\"Step 1 in Finnish\", \"Step 2 in Finnish\"]",
    "}",
    "Rules:",
    "- Write \"title\" and every item in \"steps\" in clear, natural Finnish.",
    "- Break cooking into distinct, actionable step-by-step instructions in \"steps\" (include temperatures, times, and doneness cues when mentioned in the text).",
    "- Do NOT write vague placeholders like \"Katso ohje videolta\" or link-in-bio promos; if actual cooking steps are completely missing, set \"is_recipe\": false.",
    "- Use lowercase singular Finnish nominative forms (perusmuoto) for ingredient tags (e.g. \"sokeri\", \"kananmuna\", \"peruna\", \"tomaatti\", \"sipuli\", \"voi\").",
    "- Never include \"yleinen\" or blog/social category tags.",
    "- If quantities are missing, estimate realistic standard metric amounts.",
    "- If the content is clearly not a food recipe, set \"is_recipe\": false.",
    "",
    "Source URL: " + postUrl,
    "Post Content:",
    rawText.slice(0, 4500)
  ].join("\n");
}

async function callGeminiTextCascade(
  apiKey: string,
  prompt: string,
  errors: string[]
): Promise<string | null> {
  for (const cfg of GEMINI_TEXT_MODELS) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${cfg.name}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(cfg.timeoutMs),
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
          }),
        }
      )

      const data = await res.json().catch(() => ({}))
      if (res.ok && !data?.error) {
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text
        if (typeof text === 'string' && text.trim()) return text
      }

      const msg = data?.error?.message || `HTTP ${res.status}`
      errors.push(`Gemini(${cfg.name}): ${msg.split('\n')[0]}`)
    } catch (err: any) {
      errors.push(`Gemini(${cfg.name}): ${err?.name === 'TimeoutError' ? 'timeout' : (err?.message || String(err))}`)
    }
  }
  return null
}

async function callOpenRouterTextCascade(
  apiKey: string,
  prompt: string,
  errors: string[]
): Promise<string | null> {
  for (const model of OPENROUTER_TEXT_MODELS) {
    try {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'X-Title': 'Keittio AI',
        },
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify({
          model,
          temperature: 0.2,
          messages: [{ role: 'user', content: prompt }],
        }),
      })

      const data = await res.json().catch(() => ({}))
      if (res.ok && !data?.error) {
        const content = data?.choices?.[0]?.message?.content
        const text = Array.isArray(content)
          ? content.map((p: any) => p?.text || '').join('\n')
          : String(content || '')
        if (text.trim()) return text
      }

      const msg = data?.error?.message || `HTTP ${res.status}`
      errors.push(`OpenRouter(${model}): ${msg}`)
    } catch (err: any) {
      errors.push(`OpenRouter(${model}): ${err?.name === 'TimeoutError' ? 'timeout' : (err?.message || String(err))}`)
    }
  }
  return null
}

async function fetchDatasetItems(datasetId: string): Promise<any[]> {
  const token = Deno.env.get('APIFY_API_TOKEN') || Deno.env.get('APIFY_API_KEY')
  if (!token) return []
  try {
    const res = await fetch(
      `https://api.apify.com/v2/datasets/${encodeURIComponent(datasetId)}/items?token=${encodeURIComponent(token)}&clean=true&limit=25`,
      { signal: AbortSignal.timeout(12000) }
    )
    if (res.ok) {
      const data = await res.json()
      return Array.isArray(data) ? data : []
    }
  } catch (e) {
    console.error("Failed to fetch Apify dataset:", e)
  }
  return []
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? ''
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      throw new Error("Supabase credentials are missing.")
    }

    const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY')
    const OPENROUTER_API_KEY = Deno.env.get('OPENROUTER_API_KEY')
    if (!GEMINI_API_KEY && !OPENROUTER_API_KEY) {
      throw new Error("Neither GEMINI_API_KEY nor OPENROUTER_API_KEY is configured.")
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
    const payload = await req.json().catch(() => ({}))
    console.log("Received webhook payload:", JSON.stringify(payload).substring(0, 500))

    let itemsToProcess: any[] = []
    if (Array.isArray(payload)) {
      itemsToProcess = payload
    } else if (Array.isArray(payload?.items)) {
      itemsToProcess = payload.items
    } else if (payload?.eventData?.defaultDatasetId) {
      itemsToProcess = await fetchDatasetItems(String(payload.eventData.defaultDatasetId))
    } else if (payload?.resource?.defaultDatasetId) {
      itemsToProcess = await fetchDatasetItems(String(payload.resource.defaultDatasetId))
    } else if (payload && typeof payload === 'object' && Object.keys(payload).length > 0) {
      itemsToProcess = [payload]
    }

    const boundedItems = itemsToProcess.slice(0, 15)
    let insertedCount = 0
    let skippedCount = 0
    const errors: string[] = []

    for (let i = 0; i < boundedItems.length; i++) {
      const item = boundedItems[i] || {}
      const extraNotes = [
        item.transcript,
        item.videoTranscript,
        item.subtitles,
        item.alt,
        item.accessibilityCaption,
      ]
        .filter((v: unknown) => typeof v === "string" && v.trim().length > 0)
        .map((v: string) => v.trim());

      const baseCaption = String(
        item.caption || item.text || item.description || item.title || ""
      ).trim();

      const rawText = [baseCaption, ...extraNotes]
        .filter(Boolean)
        .join("\n\nLisätiedot / transkriptio:\n")
        .trim()

      const postUrl = String(
        item.url ||
          item.postUrl ||
          item.inputUrl ||
          item.permalink ||
          (item.shortCode ? `https://www.instagram.com/p/${item.shortCode}/` : '') ||
          `https://social.keittio.local/item/${encodeURIComponent(String(item.id || i))}`
      ).trim()

      if (rawText.length < 15) {
        skippedCount++
        continue
      }

      const prompt = buildExtractionPrompt(rawText, postUrl)
      const providerErrors: string[] = []
      let rawModelText: string | null = null

      if (GEMINI_API_KEY) {
        rawModelText = await callGeminiTextCascade(GEMINI_API_KEY, prompt, providerErrors)
      }

      if (!rawModelText && OPENROUTER_API_KEY) {
        rawModelText = await callOpenRouterTextCascade(OPENROUTER_API_KEY, prompt, providerErrors)
      }

      if (!rawModelText) {
        const msg = `All text providers failed for ${postUrl} (${providerErrors.join(' | ')})`
        console.error(msg)
        errors.push(msg)
        continue
      }

      const parsed = parseJsonObject(rawModelText)
      if (!parsed || parsed.is_recipe === false || !parsed.title) {
        skippedCount++
        continue
      }

      const allIngredients = normalizeIngredientList(
        cleanFinnishTags(
          parsed.all_ingredients ?? parsed.canonical_tags ?? parsed.hero_ingredients,
          15
        )
      )
      const heroIngredients = normalizeIngredientList(
        cleanFinnishTags(
          parsed.hero_ingredients ?? allIngredients.slice(0, 3),
          5
        )
      )
      const canonicalTags = cleanFinnishTags(
        parsed.canonical_tags ?? allIngredients,
        15
      )

      if (allIngredients.length === 0) {
        skippedCount++
        continue
      }

      const ingredientsMetric = Array.isArray(parsed.ingredients_metric)
        ? parsed.ingredients_metric
            .filter((ing: any) => ing && (ing.name || ing.ingredient))
            .map((ing: any) => ({
              name: String(ing.name || ing.ingredient).trim(),
              amount: String(ing.amount || '').trim(),
            }))
        : []

      const steps = Array.isArray(parsed.steps)
        ? parsed.steps
            .map((s: any) => String(s).trim())
            .filter((s: string) => s.length > 0 && !/^katso (valmistus)?ohje/i.test(s))
        : []

      if (steps.length < 2) {
        skippedCount++
        continue
      }

      const recipeRow: Record<string, any> = {
        title: String(parsed.title).trim(),
        url: postUrl,
        source_video_url: typeof item.videoUrl === 'string'
          ? item.videoUrl
          : (typeof item.url === 'string' ? item.url : null),
        prep_minutes: Number.isFinite(Number(parsed.prep_minutes))
          ? Number(parsed.prep_minutes)
          : 20,
        virality_score: Number.isFinite(Number(parsed.virality_score))
          ? Number(parsed.virality_score)
          : 92,
        hero_ingredients: normalizeIngredientList(heroIngredients),
        all_ingredients: normalizeIngredientList(allIngredients),
        canonical_tags: canonicalTags,
        ingredients_metric: ingredientsMetric,
        steps,
      }

      const { error } = await supabase
        .from('recipes')
        .upsert([recipeRow], { onConflict: 'url' })

      if (!error) {
        insertedCount++
      } else {
        console.error("Supabase upsert error:", error)
        errors.push(`${postUrl}: ${error.message}`)
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        received: itemsToProcess.length,
        processed: insertedCount,
        skipped: skippedCount,
        errors,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (err: any) {
    console.error("Function error:", err.message)
    return new Response(JSON.stringify({ success: false, error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
