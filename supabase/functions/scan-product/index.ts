import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { normalizeIngredientList } from "../_shared/normalizeIngredient.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const PROMPT_TEXT =
  'Analyze this grocery product image and identify ALL visible food or grocery products in the photo (1 or more items). For every detected product, extract its specific ingredient and base ingredient as lowercase singular FINNISH canonical ingredient tags matching standard Finnish recipe ingredients (e.g., for Valio raejuusto + Mutti Polpa return ["raejuusto", "tomaattimurska", "tomaatti"]; for vadelmahillo return ["vadelmahillo", "vadelma"]). Return 1 to 6 deduplicated tags in canonical_tags. Return ONLY valid JSON: {"product_name": "string", "brand": "string", "products": [{"product_name": "string", "brand": "string", "tags": ["string"]}], "canonical_tags": ["string"]}'

const GEMINI_VISION_MODELS = [
  'gemini-3.8-flash',
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
]

const OPENROUTER_VISION_MODELS = [
  'google/gemma-4-26b-a4b-it:free',
  'google/gemma-4-31b-it:free',
  'qwen/qwen3.8-27b:free',
  'openrouter/free',
]

function normalizeBase64(input: string): string {
  return input.includes(',') ? input.split(',').pop()!.trim() : input.trim()
}

function parseProductJson(rawText: string) {
  const fallback = {
    product_name: 'Unknown Product',
    brand: 'Unknown',
    canonical_tags: [] as string[],
  }
  try {
    const cleaned = String(rawText).replace(/```json/gi, '').replace(/```/g, '').trim()
    const start = cleaned.indexOf('{')
    const end = cleaned.lastIndexOf('}')
    if (start === -1 || end === -1) return fallback
    const parsed = JSON.parse(cleaned.slice(start, end + 1))
    return {
      product_name: typeof parsed.product_name === 'string' && parsed.product_name.trim()
        ? parsed.product_name.trim()
        : 'Unknown Product',
      brand: typeof parsed.brand === 'string' && parsed.brand.trim()
        ? parsed.brand.trim()
        : 'Unknown',
      canonical_tags: (() => {
        const direct = Array.isArray(parsed.canonical_tags) ? parsed.canonical_tags : [];
        const fromProducts = Array.isArray(parsed.products)
          ? parsed.products.flatMap((item: any) => (Array.isArray(item?.tags) ? item.tags : []))
          : [];
        return Array.from(
          new Set([...direct, ...fromProducts].map((t: unknown) => String(t).toLowerCase().trim()).filter(Boolean))
        ).slice(0, 6);
      })(),
    }
  } catch {
    return fallback
  }
}

async function callGeminiVisionCascade(
  apiKey: string,
  imageBase64: string,
  mimeType: string,
  errors: string[]
): Promise<string | null> {
  for (let i = 0; i < GEMINI_VISION_MODELS.length; i++) {
    const model = GEMINI_VISION_MODELS[i]
    const timeoutMs = i === 0 ? 5500 : 4000
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(timeoutMs),
          body: JSON.stringify({
            generationConfig: {
              temperature: 0.1,
              responseMimeType: 'application/json',
            },
            contents: [{
              parts: [
                { text: PROMPT_TEXT },
                { inline_data: { mime_type: mimeType, data: imageBase64 } },
              ],
            }],
          }),
        }
      )

      const data = await res.json().catch(() => ({}))
      if (res.ok && !data?.error) {
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text
        if (text) return text
      }

      const msg = data?.error?.message || `HTTP ${res.status}`
      errors.push(`Gemini(${model}): ${msg.split('\n')[0]}`)
    } catch (err: any) {
      errors.push(`Gemini(${model}): ${err?.name === 'TimeoutError' ? 'timeout' : err?.message}`)
    }
  }
  return null
}

async function callOpenRouterVisionCascade(
  apiKey: string,
  imageBase64: string,
  mimeType: string,
  errors: string[]
): Promise<string | null> {
  for (let i = 0; i < OPENROUTER_VISION_MODELS.length; i++) {
    const model = OPENROUTER_VISION_MODELS[i]
    const timeoutMs = i === 0 ? 5500 : 4000
    try {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'X-Title': 'Keittio AI',
        },
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({
          model,
          temperature: 0.1,
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: PROMPT_TEXT },
                {
                  type: 'image_url',
                  image_url: { url: `data:${mimeType};base64,${imageBase64}` },
                },
              ],
            },
          ],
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
      errors.push(`OpenRouter(${model}): ${err?.name === 'TimeoutError' ? 'timeout' : err?.message}`)
    }
  }
  return null
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const body = await req.json().catch(() => ({}))
    const rawImage = body?.imageBase64 || body?.image
    const mimeType = typeof body?.mimeType === 'string' && body.mimeType.trim()
      ? body.mimeType.trim()
      : 'image/jpeg'

    if (!rawImage) {
      throw new Error('No imageBase64 provided in request body.')
    }

    const imageBase64 = normalizeBase64(String(rawImage))
    const GEMINI_API_KEY = Deno.env.get('GEMINI_API_KEY')
    const OPENROUTER_API_KEY = Deno.env.get('OPENROUTER_API_KEY')

    const errors: string[] = []
    if (!GEMINI_API_KEY) errors.push('GEMINI_API_KEY missing')
    if (!OPENROUTER_API_KEY) errors.push('OPENROUTER_API_KEY missing')

    let rawModelText: string | null = null

    if (GEMINI_API_KEY) {
      rawModelText = await callGeminiVisionCascade(GEMINI_API_KEY, imageBase64, mimeType, errors)
    }

    if (!rawModelText && OPENROUTER_API_KEY) {
      rawModelText = await callOpenRouterVisionCascade(OPENROUTER_API_KEY, imageBase64, mimeType, errors)
    }

    if (!rawModelText) {
      throw new Error(`All vision providers failed (${errors.join(' | ')})`)
    }

    const parsed = parseProductJson(rawModelText)
    const normalizedTags = normalizeIngredientList(parsed.canonical_tags)
    const detected = {
      ...parsed,
      canonical_tags: normalizedTags,
    }

    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      throw new Error('Supabase credentials missing')
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)

    const { data: recipes, error } = normalizedTags.length > 0
      ? await supabase
          .from('recipes')
          .select('*')
          .overlaps('hero_ingredients', normalizedTags)
      : { data: [], error: null }

    if (error) throw error

    return new Response(
      JSON.stringify({
        detected,
        canonical_tags: normalizedTags,
        recipes: recipes || [],
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  } catch (err: any) {
    console.error('scan-product error:', err.message)
    return new Response(
      JSON.stringify({
        error: err.message,
        detected: { product_name: `Err: ${err.message}`, brand: 'Unknown', canonical_tags: [] },
        recipes: [],
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
