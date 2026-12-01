import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const GEMINI_MODELS = ["gemini-3.8-flash", "gemini-3-flash-preview", "gemini-2.5-flash"];

interface MetricIngredient {
  name: string;
  amount: number | null;
  unit: string | null;
}

interface SwapRequestBody {
  recipeId?: string;
  diet: "maidoton" | "gluteeniton" | "vegaaninen" | string;
  title: string;
  ingredients_metric: MetricIngredient[];
  steps: string[];
}

interface GeminiSwapPayload {
  title?: unknown;
  ingredients_metric?: unknown;
  steps?: unknown;
}

function sanitizeIngredients(
  raw: unknown,
  fallback: MetricIngredient[]
): MetricIngredient[] {
  if (!Array.isArray(raw) || raw.length === 0) return fallback;
  return raw.map((item: unknown) => {
    const obj = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const amt = obj.amount;
    return {
      name: typeof obj.name === "string" ? obj.name.trim() : "",
      amount: typeof amt === "number" && !Number.isNaN(amt) ? amt : null,
      unit: typeof obj.unit === "string" && obj.unit.trim() ? obj.unit.trim() : null,
    };
  });
}

async function callGeminiSwap(geminiKey: string, prompt: string): Promise<{ text: string; lastErr?: string }> {
  let lastErr = "";
  for (const model of GEMINI_MODELS) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json" },
        }),
      }
    );
    const json = (await res.json()) as {
      error?: { message?: string };
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    if (res.ok && !json.error) {
      const text = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      if (text.trim()) return { text };
    }
    lastErr = `${model}: ${json.error?.message || `HTTP ${res.status}`}`;
  }
  return { text: "", lastErr };
}

serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const body = (await req.json()) as SwapRequestBody;
    const { recipeId, diet, title, ingredients_metric, steps } = body;
    const geminiKey = Deno.env.get("GEMINI_API_KEY");
    if (!geminiKey) {
      return new Response(JSON.stringify({ error: "Missing GEMINI_API_KEY" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const prompt = `Muokkaa suomalainen resepti ruokavalioon "${diet}".
Korvaa aina ruokavalioon sopimattomat ainekset (esim. maidoton: kerma -> kaurakerma, voi -> maidoton margariini; gluteeniton: vehnäjauho -> gluteeniton jauhoseos; vegaaninen: eläinperäiset tuotteet -> kasvipohjaiset).
Palauta VAIN validi JSON-objekti muodossa:
{
  "title": string,
  "ingredients_metric": [{"name": string, "amount": number | null, "unit": string | null}],
  "steps": string[]
}
Säilytä mittayksiköt ja määrät mahdollisimman tarkasti ja luonnollisina suomeksi.

Alkuperäinen resepti:
${JSON.stringify({ title, ingredients_metric, steps })}`;

    const { text: rawText, lastErr } = await callGeminiSwap(geminiKey, prompt);
    if (!rawText) {
      return new Response(
        JSON.stringify({ error: lastErr || "Gemini returned empty response" }),
        {
          status: 502,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    const cleanedText = rawText.replace(/^```json\s*|```$/g, "").trim();
    const parsed = JSON.parse(cleanedText || "{}") as GeminiSwapPayload;

    const normalizedIngredients = sanitizeIngredients(
      parsed.ingredients_metric,
      ingredients_metric
    );

    const result = {
      id: recipeId,
      title: typeof parsed.title === "string" && parsed.title.trim() ? parsed.title : title,
      ingredients_metric: normalizedIngredients,
      steps: Array.isArray(parsed.steps)
        ? parsed.steps.filter((s): s is string => typeof s === "string")
        : steps,
    };

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (supabaseUrl && serviceRoleKey && recipeId) {
      const supabase = createClient(supabaseUrl, serviceRoleKey);
      await supabase
        .from("recipe_dietary_variants")
        .upsert(
          {
            recipe_id: recipeId,
            diet,
            title: result.title,
            ingredients_metric: result.ingredients_metric,
            steps: result.steps,
          },
          { onConflict: "recipe_id,diet" }
        )
        .select();
    }

    return new Response(JSON.stringify(result), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: unknown) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Swap failed" }),
      {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
