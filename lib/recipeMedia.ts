import { supabase } from "./supabase";

export function resolveRecipeImageUrl(
  imageUrlOrPath?: string | null,
  bucket = "recipe-images"
): string | null {
  if (!imageUrlOrPath) return null;
  const trimmed = imageUrlOrPath.trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("file://")
  ) {
    return trimmed;
  }
  const { data } = supabase.storage.from(bucket).getPublicUrl(trimmed);
  return data?.publicUrl ?? null;
}
