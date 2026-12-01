import React, { useMemo, useState, useEffect } from "react";
import {
  Modal,
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
} from "react-native";
import { RecipeMedia } from "./RecipeMedia";

export interface MetricIngredient {
  name: string;
  amount: number | null;
  unit: string | null;
}

export interface RecipeItem {
  id: string;
  title: string;
  servings?: number;
  image_url?: string | null;
  ingredients_metric: MetricIngredient[];
  steps: string[];
  dietary_tags?: string[];
}

interface RecipeModalProps {
  visible: boolean;
  recipe: RecipeItem | null;
  pantryNormalizedSet: Set<string>;
  normalizeFinnishIngredient: (input: string) => string;
  renderHighlightedStepText: (step: string, scale: number) => React.ReactNode;
  onClose: () => void;
  onAddMissingToShoppingList: (missing: MetricIngredient[]) => void;
  onApplyDietarySwap?: (
    recipe: RecipeItem,
    diet: "maidoton" | "gluteeniton" | "vegaaninen"
  ) => Promise<RecipeItem | null>;
}

const MULTIPLIERS = [0.5, 1, 1.5, 2];
const DIETS: { key: "maidoton" | "gluteeniton" | "vegaaninen"; label: string }[] = [
  { key: "maidoton", label: "Maidoton" },
  { key: "gluteeniton", label: "Gluteeniton" },
  { key: "vegaaninen", label: "Vegaaninen" },
];

function formatScaledAmount(amount: number | null, scale: number): string {
  if (amount == null || Number.isNaN(amount)) return "";
  const scaled = amount * scale;
  const rounded = Math.round(scaled * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function RecipeModal({
  visible,
  recipe,
  pantryNormalizedSet,
  normalizeFinnishIngredient,
  renderHighlightedStepText,
  onClose,
  onAddMissingToShoppingList,
  onApplyDietarySwap,
}: RecipeModalProps) {
  const [scale, setScale] = useState<number>(1);
  const [checkedSteps, setCheckedSteps] = useState<Record<number, boolean>>({});
  const [activeRecipe, setActiveRecipe] = useState<RecipeItem | null>(recipe);
  const [swappingDiet, setSwappingDiet] = useState<string | null>(null);

  useEffect(() => {
    setActiveRecipe(recipe);
    setScale(1);
    setCheckedSteps({});
  }, [recipe]);

  const ingredientRows = useMemo(() => {
    if (!activeRecipe) return [];
    return activeRecipe.ingredients_metric.map((ing) => {
      const norm = normalizeFinnishIngredient(ing.name);
      const inPantry = norm.length > 0 && pantryNormalizedSet.has(norm);
      const scaledAmountNum =
        ing.amount != null ? Math.round(ing.amount * scale * 100) / 100 : null;
      return {
        original: ing,
        scaled: {
          name: ing.name,
          amount: scaledAmountNum,
          unit: ing.unit,
        },
        displayAmount: formatScaledAmount(ing.amount, scale),
        inPantry,
      };
    });
  }, [activeRecipe, scale, pantryNormalizedSet, normalizeFinnishIngredient]);

  const missingIngredients = useMemo(
    () => ingredientRows.filter((r) => !r.inPantry).map((r) => r.scaled),
    [ingredientRows]
  );

  if (!activeRecipe) return null;

  const baseServings = activeRecipe.servings ?? 4;
  const scaledServings = Math.round(baseServings * scale * 10) / 10;

  const toggleStep = (idx: number) => {
    setCheckedSteps((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const handleDietPress = async (diet: "maidoton" | "gluteeniton" | "vegaaninen") => {
    if (!onApplyDietarySwap || swappingDiet) return;
    setSwappingDiet(diet);
    try {
      const updated = await onApplyDietarySwap(activeRecipe, diet);
      if (updated) {
        setActiveRecipe(updated);
        setCheckedSteps({});
      }
    } finally {
      setSwappingDiet(null);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.title} numberOfLines={2}>
            {activeRecipe.title}
          </Text>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Text style={styles.closeText}>Sulje</Text>
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.content}>
          <RecipeMedia imageUrl={activeRecipe.image_url} title={activeRecipe.title} />

          <Text style={styles.sectionTitle}>
            Annoskoko: {scaledServings} annosta ({scale}x)
          </Text>
          <View style={styles.row}>
            {MULTIPLIERS.map((m) => {
              const selected = scale === m;
              return (
                <TouchableOpacity
                  key={m}
                  onPress={() => setScale(m)}
                  style={[styles.chip, selected && styles.chipActive]}
                >
                  <Text style={[styles.chipText, selected && styles.chipTextActive]}>
                    {m}x
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {onApplyDietarySwap ? (
            <>
              <Text style={styles.sectionTitle}>Ruokavaliomuokkaus (AI)</Text>
              <View style={styles.row}>
                {DIETS.map((d) => {
                  const busy = swappingDiet === d.key;
                  return (
                    <TouchableOpacity
                      key={d.key}
                      onPress={() => handleDietPress(d.key)}
                      disabled={Boolean(swappingDiet)}
                      style={styles.dietBtn}
                    >
                      <Text style={styles.dietBtnText}>
                        {busy ? "Muokataan..." : d.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </>
          ) : null}

          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Ainekset</Text>
            {missingIngredients.length > 0 ? (
              <TouchableOpacity
                onPress={() => onAddMissingToShoppingList(missingIngredients)}
                style={styles.shopBtn}
              >
                <Text style={styles.shopBtnText}>
                  + Ostoslistalle ({missingIngredients.length})
                </Text>
              </TouchableOpacity>
            ) : (
              <Text style={styles.allInPantry}>Kaikki kaapissa</Text>
            )}
          </View>

          {ingredientRows.map((row, i) => (
            <View key={`${row.original.name}-${i}`} style={styles.ingRow}>
              <Text style={styles.ingText}>
                {[row.displayAmount, row.original.unit, row.original.name]
                  .filter(Boolean)
                  .join(" ")}
              </Text>
              <Text style={row.inPantry ? styles.badgeOk : styles.badgeMissing}>
                {row.inPantry ? "Kaapissa" : "Puuttuu"}
              </Text>
            </View>
          ))}

          <Text style={styles.sectionTitle}>Valmistusohjeet</Text>
          {activeRecipe.steps.map((step, idx) => {
            const done = Boolean(checkedSteps[idx]);
            return (
              <TouchableOpacity
                key={idx}
                onPress={() => toggleStep(idx)}
                style={[styles.stepCard, done && styles.stepDone]}
              >
                <Text style={styles.stepNum}>Vaihe {idx + 1}</Text>
                <Text style={styles.stepBody}>
                  {renderHighlightedStepText(step, scale)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#fff" },
  header: {
    paddingTop: 54,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderColor: "#eee",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
  },
  title: { fontSize: 20, fontWeight: "700", flex: 1 },
  closeBtn: { paddingVertical: 6, paddingHorizontal: 10 },
  closeText: { fontSize: 16, fontWeight: "600", color: "#0066cc" },
  content: { padding: 16, paddingBottom: 48 },
  sectionTitle: { fontSize: 16, fontWeight: "700", marginTop: 16, marginBottom: 8 },
  sectionHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 16,
    marginBottom: 8,
  },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: "#f0f2f5",
  },
  chipActive: { backgroundColor: "#111827" },
  chipText: { fontWeight: "600", color: "#111827" },
  chipTextActive: { color: "#fff" },
  dietBtn: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#d1d5db",
    backgroundColor: "#f9fafb",
  },
  dietBtnText: { fontWeight: "600", color: "#1f2937" },
  shopBtn: {
    backgroundColor: "#0f766e",
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  shopBtnText: { color: "#fff", fontWeight: "600", fontSize: 13 },
  allInPantry: { color: "#15803d", fontWeight: "600", fontSize: 13 },
  ingRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderColor: "#f3f4f6",
  },
  ingText: { fontSize: 15, flex: 1, paddingRight: 8 },
  badgeOk: { fontSize: 12, fontWeight: "700", color: "#15803d" },
  badgeMissing: { fontSize: 12, fontWeight: "700", color: "#b45309" },
  stepCard: {
    padding: 12,
    borderRadius: 10,
    backgroundColor: "#f9fafb",
    marginBottom: 10,
  },
  stepDone: { opacity: 0.55 },
  stepNum: { fontSize: 12, fontWeight: "700", color: "#6b7280", marginBottom: 4 },
  stepBody: { fontSize: 15, lineHeight: 22, color: "#111827" },
});
