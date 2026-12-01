import { supabase } from "./supabase";
import type { RecipeItem } from "../components/RecipeModal";

export async function swapRecipeDiet(
  recipe: RecipeItem,
  diet: "maidoton" | "gluteeniton" | "vegaaninen"
): Promise<RecipeItem | null> {
  const { data, error } = await supabase.functions.invoke("dietary-swap", {
    body: {
      recipeId: recipe.id,
      diet,
      title: recipe.title,
      ingredients_metric: recipe.ingredients_metric,
      steps: recipe.steps,
    },
  });

  if (error || !data) {
    console.warn("Dietary swap failed:", error);
    return null;
  }

  return {
    ...recipe,
    title: data.title ?? recipe.title,
    ingredients_metric: data.ingredients_metric ?? recipe.ingredients_metric,
    steps: data.steps ?? recipe.steps,
  };
}
