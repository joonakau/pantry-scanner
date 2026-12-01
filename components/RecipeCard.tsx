import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';

interface RecipeCardProps {
  title: string;
  sourceBlog?: string;
  prepMinutes?: number;
  matchScore?: string;
  onPress?: () => void;
}

export default function RecipeCard({ title, sourceBlog, prepMinutes, matchScore, onPress }: RecipeCardProps) {
  return (
    <TouchableOpacity style={styles.card} onPress={onPress} activeOpacity={0.8}>
      <View style={styles.headerRow}>
        <Text style={styles.sourceTag}>{sourceBlog || 'Instagram / Reel'}</Text>
        {matchScore && <Text style={styles.matchBadge}>{matchScore}</Text>}
      </View>
      <Text style={styles.title} numberOfLines={2}>{title}</Text>
      {prepMinutes && <Text style={styles.metaText}>Prep time: {prepMinutes} mins</Text>}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
    borderWidth: 1,
    borderColor: '#eee',
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  sourceTag: {
    fontSize: 11,
    fontWeight: '700',
    color: '#666',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  matchBadge: {
    fontSize: 11,
    fontWeight: '700',
    color: '#0f766e',
    backgroundColor: '#ccfbf1',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: '#111',
    marginBottom: 6,
  },
  metaText: {
    fontSize: 13,
    color: '#777',
  },
});
