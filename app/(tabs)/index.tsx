import React, {useState, useEffect, useMemo, useRef, useCallback, ComponentRef} from "react";
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  Modal,
  Share,
  Alert,
  Linking,
  PanResponder,
  useWindowDimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { supabase } from "../../lib/supabase";
import { usePantryScanner } from "../../hooks/usePantryScanner";
import { SORT_OPTIONS, SortOption, sortRecipes } from "../../utils/recipeSort";
import { Colors } from "../../theme/colors";

import { RecipeModal, type MetricIngredient, type RecipeItem } from "../../components/RecipeModal";
import { swapRecipeDiet } from "../../lib/dietarySwap";
import { RecipeMedia } from "../../components/RecipeMedia";
const IRREGULAR_FINNISH_FORMS: Record<string, string> = {
  sokeria: "sokeri",
  sokeriin: "sokeri",
  sokerin: "sokeri",
  sokerilla: "sokeri",
  sokerista: "sokeri",
  kananmunaa: "kananmuna",
  kananmunia: "kananmuna",
  kananmunan: "kananmuna",
  kananmunat: "kananmuna",
  kananmunasta: "kananmuna",
  maitoa: "maito",
  maidon: "maito",
  maitoon: "maito",
  maidosta: "maito",
  juustoa: "juusto",
  juuston: "juusto",
  juustosta: "juusto",
  perunaa: "peruna",
  perunoita: "peruna",
  perunan: "peruna",
  perunat: "peruna",
  tomaattia: "tomaatti",
  tomaatteja: "tomaatti",
  sipulia: "sipuli",
  sipuleita: "sipuli",
  valkosipulia: "valkosipuli",
  kanaa: "kana",
  kanan: "kana",
  lohta: "lohi",
  lohen: "lohi",
  voita: "voi",
  voin: "voi",
  kermaa: "kerma",
  kerman: "kerma",
  riisia: "riisi",
  riisin: "riisi",
  pastaa: "pasta",
  pastan: "pasta",
  jauhoja: "jauho",
  jauhon: "jauho",
  suolaa: "suola",
  suolan: "suola",
  pippuria: "pippuri",
  oliivioljya: "oliiviöljy",
  oliiviöljyä: "oliiviöljy",
};

function normalizeFinnishIngredient(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[.,!?;:()"]/g, "")
    .replace(/\s+/g, " ");
  if (!cleaned) return "";
  if (IRREGULAR_FINNISH_FORMS[cleaned]) return IRREGULAR_FINNISH_FORMS[cleaned];
  if (cleaned.length > 5 && cleaned.endsWith("ia")) return cleaned.slice(0, -2) + "i";
  if (cleaned.length > 4 && (cleaned.endsWith("a") || cleaned.endsWith("ä"))) {
    return cleaned.slice(0, -1);
  }
  return cleaned;
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function formatMetricIngredient(item: any): string {
  if (typeof item === "string") {
    return item.trim().split(/\s+/).filter(Boolean).join(" ");
  }
  const amount = typeof item?.amount === "string" ? item.amount.trim().split(/\s+/).filter(Boolean).join(" ") : "";
  const unit = typeof item?.unit === "string" ? item.unit.trim().split(/\s+/).filter(Boolean).join(" ") : "";
  let name = typeof item?.name === "string" ? item.name.trim().split(/\s+/).filter(Boolean).join(" ") : "";
  if (!name) return [amount, unit].filter(Boolean).join(" ");

  const prefix = [amount, unit].filter(Boolean).join(" ");
  if (prefix && name.toLowerCase().startsWith(prefix.toLowerCase() + " ")) {
    name = name.slice(prefix.length).trim();
  } else if (amount) {
    const unitEsc = unit.replace(/[.*+?^${}()|[\]\\]/g,(m:string)=> `\\${m}`);
    const re = unitEsc
      ? new RegExp("^(?:\\d+(?:[.,/\\s-]\\d+)?|½|¼|¾)\\s*" + unitEsc + "\\b\\s*", "i")
      : new RegExp("^(?:\\d+(?:[.,/\\s-]\\d+)?|½|¼|¾)\\s+", "i");
    if (re.test(name)) {
      name = name.replace(re, "").trim();
    } else if (name.toLowerCase().startsWith(amount.toLowerCase() + " ")) {
      name = name.slice(amount.length).trim();
    }
  }

  return [amount, unit, name].filter(Boolean).join(" ");
}

function parseSingleQuantity(raw: string): number | null {
  const s = raw.trim().replace(",", ".");
  if (!s) return null;
  if (s === "½") return 0.5;
  if (s === "¼") return 0.25;
  if (s === "¾") return 0.75;
  const mixedMatch = s.match(/^(\d+)\s+(?:(\d+)\/(\d+)|(½|¼|¾))$/);
  if (mixedMatch) {
    const whole = Number(mixedMatch[1]);
    if (mixedMatch[2] && mixedMatch[3]) {
      const denom = Number(mixedMatch[3]);
      return denom ? whole + Number(mixedMatch[2]) / denom : null;
    }
    const fracVal = mixedMatch[4] === "½" ? 0.5 : mixedMatch[4] === "¼" ? 0.25 : 0.75;
    return whole + fracVal;
  }
  const fracMatch = s.match(/^(\d+)\/(\d+)$/);
  if (fracMatch) {
    const denom = Number(fracMatch[2]);
    return denom ? Number(fracMatch[1]) / denom : null;
  }
  const num = Number(s);
  return Number.isFinite(num) ? num : null;
}

function formatScaledNumber(val: number): string {
  const rounded = Math.round(val * 100) / 100;
  if (Math.abs(rounded - Math.round(rounded)) < 0.01) {
    return String(Math.round(rounded));
  }
  const nearestQuarter = Math.round(rounded * 4) / 4;
  if (Math.abs(rounded - nearestQuarter) < 0.02) {
    const whole = Math.floor(nearestQuarter);
    const rem = nearestQuarter - whole;
    if (Math.abs(rem - 0.5) < 0.02) return whole > 0 ? `${whole} ½` : "½";
    if (Math.abs(rem - 0.25) < 0.02) return whole > 0 ? `${whole} ¼` : "¼";
    if (Math.abs(rem - 0.75) < 0.02) return whole > 0 ? `${whole} ¾` : "¾";
  }
  return String(Math.round(rounded * 10) / 10).replace(".", ",");
}

function scaleAmountString(rawAmount: string, factor: number): string {
  const trimmed = rawAmount.trim();
  if (!trimmed || factor === 1) return trimmed;
  const rangeParts = trimmed.split(/\s*[-–]\s*/);
  if (rangeParts.length === 2) {
    const a = parseSingleQuantity(rangeParts[0]);
    const b = parseSingleQuantity(rangeParts[1]);
    if (a !== null && b !== null) {
      return `${formatScaledNumber(a * factor)}–${formatScaledNumber(b * factor)}`;
    }
  }
  const single = parseSingleQuantity(trimmed);
  if (single !== null) {
    return formatScaledNumber(single * factor);
  }
  return trimmed;
}

function formatScaledMetricIngredient(item: any, factor: number): string {
  if (typeof item === "string") {
    return item.trim().split(/\s+/).filter(Boolean).join(" ");
  }
  const rawAmount = typeof item?.amount === "string" ? item.amount.trim().split(/\s+/).filter(Boolean).join(" ") : "";
  const amount = scaleAmountString(rawAmount, factor);
  const unit = typeof item?.unit === "string" ? item.unit.trim().split(/\s+/).filter(Boolean).join(" ") : "";
  let name = typeof item?.name === "string" ? item.name.trim().split(/\s+/).filter(Boolean).join(" ") : "";
  if (!name) return [amount, unit].filter(Boolean).join(" ");

  const prefix = [rawAmount, unit].filter(Boolean).join(" ");
  if (prefix && name.toLowerCase().startsWith(prefix.toLowerCase() + " ")) {
    name = name.slice(prefix.length).trim();
  } else if (rawAmount) {
    const unitEsc = unit.replace(/[.*+?^${}()|[\]\\]/g,(m:string)=> `\\${m}`);
    const re = unitEsc
      ? new RegExp("^(?:\\d+(?:[.,/\\s-]\\d+)?|½|¼|¾)\\s*" + unitEsc + "\\b\\s*", "i")
      : new RegExp("^(?:\\d+(?:[.,/\\s-]\\d+)?|½|¼|¾)\\s+", "i");
    if (re.test(name)) {
      name = name.replace(re, "").trim();
    } else if (name.toLowerCase().startsWith(rawAmount.toLowerCase() + " ")) {
      name = name.slice(rawAmount.length).trim();
    }
  }

  return [amount, unit, name].filter(Boolean).join(" ");
}

function renderHighlightedStepText(text: string, done: boolean, textStyle: any, highlightStyle: any) {
  const tokenRe = /(\b\d+(?:[.,]\d+)?\s*(?:min|minuuttia|minuutin|h|tuntia|tunnin|°C|astetta)\b)/gi;
  const parts = text.split(tokenRe);
  return (
    <Text style={[textStyle, done && styles.stepTextDone]}>
      {parts.map((part, i) =>
        tokenRe.test(part) ? (
          <Text key={i} style={[highlightStyle, done && styles.stepTextDone]}>
            {part}
          </Text>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        )
      )}
    </Text>
  );
}


function getRecipeTags(recipe: any): string[] {
  if (Array.isArray(recipe?.all_ingredients) && recipe.all_ingredients.length > 0) {
    return recipe.all_ingredients;
  }
  if (Array.isArray(recipe?.hero_ingredients) && recipe.hero_ingredients.length > 0) {
    return recipe.hero_ingredients;
  }
  return [];
}

function matchesAnyTerm(recipe: any, terms: string[]): boolean {
  if (!terms.length) return false;
  const tags = getRecipeTags(recipe).map((t) => normalizeFinnishIngredient(String(t)));
  const titleNorm = normalizeFinnishIngredient(String(recipe?.title || ""));
  return terms.some(
    (term) =>
      tags.some((tag) => tag.includes(term) || term.includes(tag)) ||
      titleNorm.includes(term)
  );
}

export default function HomeSwipeScreen() {
  const { width } = useWindowDimensions();
  const pagerRef = useRef<ComponentRef<typeof ScrollView> | null>(null);

  const [pantryItems, setPantryItems] = useState<string[]>([]);
  const [recipes, setRecipes] = useState<any[]>([]);
  const [loadingRecipes, setLoadingRecipes] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [sortBy, setSortBy] = useState<SortOption>(SORT_OPTIONS[0].key);
  const [selectedRecipe, setSelectedRecipe] = useState<any | null>(null);
  const [servings, setServings] = useState<number>(4);
  const [checkedSteps, setCheckedSteps] = useState<Record<number, boolean>>({});
  const openRecipeModal = useCallback((recipe: any) => {
    const base = Number(recipe?.servings);
    setServings(Number.isFinite(base) && base > 0 ? Math.round(base) : 4);
    setCheckedSteps({});
    setSelectedRecipe(recipe);
  }, []);
  const [pagerScrollEnabled, setPagerScrollEnabled] = useState(true);

  const [allRecipes, setAllRecipes] = useState<any[]>([]);
  const [loadingAllRecipes, setLoadingAllRecipes] = useState(false);
  const [allSearchQuery, setAllSearchQuery] = useState("");
  const [allSortBy, setAllSortBy] = useState<SortOption>(SORT_OPTIONS[0].key);

  const addIngredients = useCallback((rawItems: string[]) => {
    setPantryItems((prev) => {
      const normalized = rawItems
        .flatMap((part) => part.split(","))
        .map((item) => normalizeFinnishIngredient(item))
        .filter((item) => item.length > 0 && item !== "yleinen");
      return Array.from(new Set([...prev, ...normalized]));
    });
  }, []);

  const goToHomeRef = useRef<() => void>(() => {});

  const { triggerScan, scanning } = usePantryScanner(
    (detectedTags) => {
      addIngredients(detectedTags);
    },
    {
      onPhotoCaptured: () => {
        goToHomeRef.current();
      },
    }
  );

  const handlePullToRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      setRefreshNonce((n) => n + 1);
    } finally {
      setTimeout(() => setRefreshing(false), 350);
    }
  }, []);

  const loadAllRecipes = useCallback(async () => {
    setLoadingAllRecipes(true);
    try {
      const { data, error } = await supabase
        .from("recipes")
        .select("*")
        .not("all_ingredients", "cs", '{"yleinen"}');
      if (error) throw error;
      setAllRecipes(data || []);
    } catch (err) {
      console.error("Error loading all recipes:", err);
    } finally {
      setLoadingAllRecipes(false);
    }
  }, []);

  useEffect(() => {
    loadAllRecipes();
  }, [loadAllRecipes]);

  useEffect(() => {
    let active = true;
    async function fetchRecipes() {
      setLoadingRecipes(true);
      try {
        if (pantryItems.length === 0) {
          const { data, error } = await supabase
            .from("recipes")
            .select("*")
            .not("all_ingredients", "cs", '{"yleinen"}')
            .limit(100);
          if (error) throw error;
          if (active) setRecipes(shuffleArray(data || []).slice(0, 15));
          return;
        }

        const candidateTerms = Array.from(
          new Set(pantryItems.map((item) => normalizeFinnishIngredient(item)).filter(Boolean))
        );

        const [{ data: overlapData, error: overlapError }, { data: poolData, error: poolError }] =
          await Promise.all([
            supabase
              .from("recipes")
              .select("*")
              .overlaps("all_ingredients", candidateTerms)
              .not("all_ingredients", "cs", '{"yleinen"}'),
            supabase
              .from("recipes")
              .select("*")
              .not("all_ingredients", "cs", '{"yleinen"}')
              .limit(200),
          ]);

        if (overlapError) throw overlapError;
        if (poolError) throw poolError;

        const merged = new Map<string, any>();
        for (const r of overlapData || []) merged.set(String(r.id || r.url || r.title), r);
        for (const r of poolData || []) {
          if (matchesAnyTerm(r, candidateTerms)) {
            merged.set(String(r.id || r.url || r.title), r);
          }
        }
        if (active) setRecipes(Array.from(merged.values()));
      } catch (err) {
        console.error("Error fetching recipes:", err);
      } finally {
        if (active) setLoadingRecipes(false);
      }
    }
    fetchRecipes();
    return () => {
      active = false;
    };
  }, [pantryItems, refreshNonce]);

  const sortedHomeRecipes = useMemo(() => {
    const terms = pantryItems.map((i) => normalizeFinnishIngredient(i)).filter(Boolean);
    return sortRecipes(recipes, sortBy, terms);
  }, [recipes, sortBy, pantryItems]);

  const filteredSortedAllRecipes = useMemo(() => {
    const q = allSearchQuery.trim().toLowerCase();
    const norm = normalizeFinnishIngredient(allSearchQuery);
    const filtered = allRecipes.filter((r) => {
      if (!q) return true;
      const inTitle = String(r.title || "").toLowerCase().includes(q);
      const tags = getRecipeTags(r);
      const inTags = tags.some(
        (t) =>
          String(t || "").toLowerCase().includes(q) ||
          (norm && normalizeFinnishIngredient(String(t)).includes(norm))
      );
      return inTitle || inTags;
    });
    return sortRecipes(filtered, allSortBy, norm ? [norm] : []);
  }, [allRecipes, allSearchQuery, allSortBy]);

  const scanStateRef = useRef({ scanning: false, modalOpen: false });
  scanStateRef.current.scanning = Boolean(scanning);
  scanStateRef.current.modalOpen = Boolean(selectedRecipe);
  const triggerScanRef = useRef(triggerScan);
  triggerScanRef.current = triggerScan;

  const swipeLeftTriggeredRef = useRef(false);

  const homeSwipeRightResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_evt, gestureState) => {
        if (scanStateRef.current.scanning || scanStateRef.current.modalOpen) return false;
        const { dx, dy } = gestureState;
        const isLeftSwipe = dx < -18 && Math.abs(dx) > Math.abs(dy) * 1.35;
        if (isLeftSwipe) {
          swipeLeftTriggeredRef.current = false;
          setPagerScrollEnabled(false);
        }
        return isLeftSwipe;
      },
      onPanResponderMove: (_evt, gestureState) => {
        if (scanStateRef.current.scanning || scanStateRef.current.modalOpen) return;
        if (swipeLeftTriggeredRef.current) return;
        const { dx, vx } = gestureState;
        if (dx < -80 || vx < -0.7) {
          swipeLeftTriggeredRef.current = true;
          triggerScanRef.current();
        }
      },
      onPanResponderRelease: () => {
        swipeLeftTriggeredRef.current = false;
        setPagerScrollEnabled(true);
      },
      onPanResponderTerminate: () => {
        swipeLeftTriggeredRef.current = false;
        setPagerScrollEnabled(true);
      },
    })
  ).current;

  const goToCamera = useCallback(() => {
    pagerRef.current?.scrollTo({ x: 0, animated: true });
  }, []);

  const goToHome = useCallback(() => {
    pagerRef.current?.scrollTo({ x: width, animated: true });
  }, [width]);

  goToHomeRef.current = goToHome;

  const goToAllRecipes = useCallback(() => {
    pagerRef.current?.scrollTo({ x: width * 2, animated: true });
  }, [width]);

  useEffect(() => {
    if (width > 0) {
      const timer = setTimeout(() => {
        pagerRef.current?.scrollTo({ x: width, animated: false });
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [width]);

  return (
    <View style={styles.pagerRoot}>
      <ScrollView
        ref={pagerRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        style={{ width }}
        keyboardShouldPersistTaps="handled"
        onMomentumScrollEnd={(e) => {
          const pageIndex = Math.round(e.nativeEvent.contentOffset.x / Math.max(width, 1));
          if (pageIndex === 0 && !scanStateRef.current.scanning && !scanStateRef.current.modalOpen) {
            triggerScanRef.current();
          }
        }}
      >
        {/* PAGE 0: Kamera (left of Keittiö) */}
        <View style={[styles.page, { width, justifyContent: "center", alignItems: "center", padding: 24 }]}>
          <Ionicons name="camera-outline" size={48} color={Colors.primary} />
          <Text style={[styles.title, { marginTop: 12, textAlign: "center" }]}>Kamera & Skannaus</Text>
          <Text style={[styles.subtitle, { marginTop: 6, marginBottom: 20, textAlign: "center" }]}>
            {scanning ? "Analysoidaan kuvaa..." : "Pyyhkäise tai napauta avataksesi kameran suoraan"}
          </Text>
          <TouchableOpacity
            onPress={() => triggerScan()}
            disabled={scanning}
            style={[styles.hintChip, { paddingHorizontal: 18, paddingVertical: 12 }]}
            activeOpacity={0.8}
          >
            <Text style={styles.hintChipText}>{scanning ? "Skannataan..." : "Avaa kamera"}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={goToHome} style={{ marginTop: 18 }} activeOpacity={0.8}>
            <Text style={styles.subtitle}>← Takaisin Keittiöön</Text>
          </TouchableOpacity>
        </View>

        {/* PAGE 1: Keittiö */}
        <View style={[styles.page, { width }]}>
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>Keittiö AI 🍳</Text>
              <Text style={styles.subtitle}>Pyyhkäise oikealle: kamera • vasemmalle: kaikki</Text>
            </View>
            <TouchableOpacity onPress={goToAllRecipes} style={styles.hintChip} activeOpacity={0.8}>
              <Text style={styles.hintChipText}>Kaikki →</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.pantryContainer}>
            {pantryItems.length === 0 ? (
              <Text style={styles.emptyText}>
                Satunnaisia reseptejä — vedä alas päivittääksesi tai lisää raaka-aineita.
              </Text>
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.pillScroll}>
                {pantryItems.map((item, idx) => (
                  <View key={`${item}-${idx}`} style={styles.pill}>
                    <Text style={styles.pillText}>{item}</Text>
                    <TouchableOpacity
                      onPress={() => setPantryItems((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Ionicons
                        name="close"
                        size={14}
                        color={Colors.textSecondary}
                        style={{ marginLeft: 4 }}
                      />
                    </TouchableOpacity>
                  </View>
                ))}
              </ScrollView>
            )}
          </View>

          <View style={styles.recipeHeaderRow}>
            <Text style={styles.recipeHeader}>
              {pantryItems.length === 0
                ? `${String(sortedHomeRecipes.length)} SATUNNAISTA RESEPTIÄ`
                : `${String(sortedHomeRecipes.length)} OSUVAA RESEPTIÄ`}
            </Text>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.sortScroll}
            contentContainerStyle={styles.sortRow}
          >
            {SORT_OPTIONS.map((opt) => {
              const active = sortBy === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  activeOpacity={0.8}
                  style={[styles.sortPill, active && styles.sortPillActive]}
                  onPress={() => setSortBy(opt.key)}
                >
                  <Text
                    numberOfLines={1}
                    style={[styles.sortPillText, active && styles.sortPillTextActive]}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <ScrollView
            contentContainerStyle={styles.recipeList}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={handlePullToRefresh}
                tintColor={Colors.primary}
                colors={[Colors.primary]}
              />
            }
          >
            {loadingRecipes ? (
              <ActivityIndicator size="large" color={Colors.primary} style={{ marginTop: 20 }} />
            ) : (
              sortedHomeRecipes.map((recipe) => {
                const tags = getRecipeTags(recipe);
                return (
                  <TouchableOpacity
                    key={recipe.id || recipe.url || recipe.title}
                    style={styles.recipeCard}
                    activeOpacity={0.82}
                    onPress={() => openRecipeModal(recipe)}
                  >
                    <RecipeMedia
                      imageUrl={recipe.image_url || recipe.imageUrl || recipe.image || null}
                      title={recipe.title || "Resepti"}
                      height={132}
                    />
                    <View style={{ height: 10 }} />
                    <View style={styles.cardTopRow}>
                      <Text style={styles.recipeTitle}>{recipe.title}</Text>
                      <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
                    </View>
                    <Text style={styles.recipeIngredients} numberOfLines={2}>
                      Ainekset: {tags.join(", ")}
                    </Text>
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>
        </View>

        {/* PAGE 2: Kaikki reseptit */}
        <View style={[styles.page, { width }]}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Kaikki reseptit</Text>
              <Text style={styles.subtitle}>{String(filteredSortedAllRecipes.length)} reseptiä</Text>
            </View>
            <TouchableOpacity onPress={goToHome} style={styles.hintChip} activeOpacity={0.8}>
              <Text style={styles.hintChipText}>← Keittiö</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.searchRow}>
            <Ionicons name="search-outline" size={18} color={Colors.textSecondary} />
            <TextInput
              style={styles.searchInput}
              placeholder="Hae reseptiä tai raaka-ainetta..."
              placeholderTextColor={Colors.textSecondary}
              value={allSearchQuery}
              onChangeText={setAllSearchQuery}
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.sortScroll}
            contentContainerStyle={styles.sortRow}
          >
            {SORT_OPTIONS.map((opt) => {
              const active = allSortBy === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  activeOpacity={0.8}
                  style={[styles.sortPill, active && styles.sortPillActive]}
                  onPress={() => setAllSortBy(opt.key)}
                >
                  <Text
                    numberOfLines={1}
                    style={[styles.sortPillText, active && styles.sortPillTextActive]}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <ScrollView contentContainerStyle={styles.recipeList}>
            {loadingAllRecipes ? (
              <ActivityIndicator size="large" color={Colors.primary} style={{ marginTop: 20 }} />
            ) : (
              filteredSortedAllRecipes.map((recipe) => {
                const tags = getRecipeTags(recipe);
                return (
                  <TouchableOpacity
                    key={recipe.id || recipe.url || recipe.title}
                    style={styles.recipeCard}
                    activeOpacity={0.82}
                    onPress={() => openRecipeModal(recipe)}
                  >
                    <RecipeMedia
                      imageUrl={recipe.image_url || recipe.imageUrl || recipe.image || null}
                      title={recipe.title || "Resepti"}
                      height={132}
                    />
                    <View style={{ height: 10 }} />
                    <View style={styles.cardTopRow}>
                      <Text style={styles.recipeTitle}>{recipe.title}</Text>
                      <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
                    </View>
                    <Text style={styles.recipeIngredients} numberOfLines={2}>
                      Ainekset: {tags.join(", ")}
                    </Text>
                  </TouchableOpacity>
                );
              })
            )}
          </ScrollView>
        </View>
      </ScrollView>

      <RecipeModal
        visible={Boolean(selectedRecipe)}
        recipe={selectedRecipe as RecipeItem | null}
        pantryNormalizedSet={
          new Set(
            pantryItems
              .map((item: string) => normalizeFinnishIngredient(item))
              .filter(Boolean)
          )
        }
        normalizeFinnishIngredient={normalizeFinnishIngredient}
        renderHighlightedStepText={(step: string, scale: number) => {
          const scaledStep =
            scale !== 1
              ? step.replace(/(\d+(?:[.,]\d+)?)/g, (num: string) =>
                  scaleAmountString(num, scale)
                )
              : step;
          return renderHighlightedStepText(
            scaledStep,
            false,
            styles.stepText,
            styles.stepHighlight
          );
        }}
        onClose={() => setSelectedRecipe(null)}
        onAddMissingToShoppingList={async (missing: MetricIngredient[]) => {
          if (!missing.length) return;
          const lines = missing.map((m) =>
            [m.amount != null ? scaleAmountString(String(m.amount), 1) : "", m.unit, m.name]
              .filter(Boolean)
              .join(" ")
          );
          const message = [
            `Ostoslista – ${selectedRecipe?.title || "Resepti"}`,
            ...lines.map((l) => `• ${l}`),
          ].join("\n");
          try {
            await Share.share({ message });
          } catch {
            Alert.alert("Ostoslista", message);
          }
        }}
        onApplyDietarySwap={async (recipe: RecipeItem, diet) => {
          const updated = await swapRecipeDiet(recipe, diet);
          if (updated) {
            setSelectedRecipe((prev: any) => (prev ? { ...prev, ...updated } : updated));
            setRecipes((prev: any[]) =>
              prev.map((r) => (r.id === updated.id ? { ...r, ...updated } : r))
            );
            setAllRecipes((prev: any[]) =>
              prev.map((r) => (r.id === updated.id ? { ...r, ...updated } : r))
            );
          }
          return updated;
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  pagerRoot: { flex: 1, backgroundColor: Colors.background },
  page: { flex: 1, backgroundColor: Colors.background, paddingTop: 48, paddingHorizontal: 16 },
  modalContainer: { flex: 1, backgroundColor: Colors.background, paddingTop: 24, paddingHorizontal: 16 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12, gap: 8 },
  title: { fontSize: 24, fontWeight: "700", color: Colors.textPrimary },
  subtitle: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  hintChip: { backgroundColor: Colors.surface, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999 },
  hintChipText: { fontSize: 12, fontWeight: "600", color: Colors.primary },
  iconButton: { padding: 6 },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.surface,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
    marginBottom: 10,
    gap: 8,
  },
  searchInput: { flex: 1, color: Colors.textPrimary, fontSize: 15 },
  addButton: {
    backgroundColor: Colors.primary,
    borderRadius: 8,
    width: 30,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  pantryContainer: { marginBottom: 10, minHeight: 32 },
  emptyText: { fontSize: 13, color: Colors.textSecondary },
  pillScroll: { flexGrow: 0 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.surface,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginRight: 8,
  },
  pillText: { fontSize: 13, color: Colors.textPrimary, fontWeight: "500" },
  recipeHeaderRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 },
  recipeHeader: { fontSize: 12, fontWeight: "700", color: Colors.textSecondary, letterSpacing: 0.5 },
  sortScroll: {
    height: 42,
    minHeight: 42,
    maxHeight: 42,
    marginBottom: 10,
    flexGrow: 0,
    flexShrink: 0,
  },
  sortRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  sortPill: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: Colors.surface },
  sortPillActive: { backgroundColor: Colors.primary },
  sortPillText: { fontSize: 13, fontWeight: "600", color: Colors.textSecondary },
  sortPillTextActive: { color: Colors.textOnAccent },
  recipeList: { paddingBottom: 32, gap: 10 },
  recipeCard: { backgroundColor: Colors.surface, borderRadius: 14, padding: 14 },
  cardTopRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  recipeTitle: { fontSize: 16, fontWeight: "700", color: Colors.textPrimary, flex: 1 },
  recipeIngredients: { fontSize: 13, color: Colors.textSecondary, marginTop: 6 },
  modalScrollContent: { paddingBottom: 40, gap: 14 },
  metaText: { color: Colors.textSecondary, fontSize: 13, fontWeight: "600" },
  sectionBox: { backgroundColor: Colors.surface, borderRadius: 14, padding: 14, gap: 8 },
  sectionTitle: { fontSize: 16, fontWeight: "700", color: Colors.textPrimary, marginBottom: 2 },
  ingredientItem: { color: Colors.textPrimary, fontSize: 14, lineHeight: 21 },
  stepRow: { flexDirection: "row", alignItems: "flex-start", gap: 10, marginTop: 4 },
  stepBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: Colors.primary,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  stepBadgeText: { color: Colors.textOnAccent, fontSize: 12, fontWeight: "700" },
  stepText: { flex: 1, color: Colors.textPrimary, fontSize: 14, lineHeight: 21 },
  linkText: { color: Colors.primary, fontSize: 14, marginBottom: 4 },
  bodyText: { color: Colors.textPrimary, fontSize: 15, lineHeight: 22 },
  metaBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    flexWrap: "wrap",
  },
  stepperBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.surface,
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 4,
    gap: 8,
  },
  stepperBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.background,
  },
  stepperValue: { fontSize: 13, fontWeight: "700", color: Colors.textPrimary },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  shoppingChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: Colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  shoppingChipText: { color: Colors.textOnAccent, fontSize: 12, fontWeight: "700" },
  ingredientRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  pantryMatchBadge: {
    fontSize: 11,
    fontWeight: "700",
    color: Colors.primary,
    backgroundColor: Colors.background,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  stepRowDone: { opacity: 0.55 },
  stepBadgeDone: { opacity: 0.75 },
  stepTextDone: { textDecorationLine: "line-through" },
  stepHighlight: { color: Colors.primary, fontWeight: "700" },
});
