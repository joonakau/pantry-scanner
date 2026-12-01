import React, { useState } from "react";
import { View, Image, Text, StyleSheet } from "react-native";
import { resolveRecipeImageUrl } from "../lib/recipeMedia";

interface RecipeMediaProps {
  imageUrl?: string | null;
  title: string;
  height?: number;
}

export function RecipeMedia({ imageUrl, title, height = 180 }: RecipeMediaProps) {
  const [failed, setFailed] = useState(false);
  const resolvedUrl = !failed ? resolveRecipeImageUrl(imageUrl) : null;

  if (!resolvedUrl) {
    return (
      <View style={[styles.placeholder, { height }]}>
        <Text style={styles.placeholderTitle} numberOfLines={2}>
          {title}
        </Text>
        <Text style={styles.placeholderSub}>Ei kuvaa vielä</Text>
      </View>
    );
  }

  return (
    <Image
      source={{ uri: resolvedUrl }}
      style={[styles.image, { height }]}
      resizeMode="cover"
      onError={() => setFailed(true)}
    />
  );
}

const styles = StyleSheet.create({
  image: {
    width: "100%",
    borderRadius: 12,
    backgroundColor: "#f3f4f6",
  },
  placeholder: {
    width: "100%",
    borderRadius: 12,
    backgroundColor: "#eef2ff",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 16,
  },
  placeholderTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#1e1b4b",
    textAlign: "center",
  },
  placeholderSub: {
    marginTop: 4,
    fontSize: 12,
    color: "#4338ca",
  },
});
