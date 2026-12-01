import { useCallback, useRef, useState } from 'react';
import { Alert } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { supabase } from '../lib/supabase';

const SCAN_FUNCTION_NAME = 'scan-product';
const CLIENT_TIMEOUT_MS = 18000;

type OnDetected = (items: string[]) => void;

interface ScannerOptions {
  onPhotoCaptured?: () => void;
}

async function extractFunctionErrorMessage(err: any): Promise<string> {
  const ctx = err?.context;
  if (ctx && typeof ctx.text === 'function') {
    try {
      const raw = await ctx.text();
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (parsed?.error) return String(parsed.error);
          if (parsed?.message) return String(parsed.message);
        } catch {
          return raw;
        }
      }
    } catch {
      // ignore body read failure
    }
  }
  return err?.message || 'Tuntematon virhe Edge Function -kutsussa';
}

export function usePantryScanner(onDetected: OnDetected, options?: ScannerOptions) {
  const [scanning, setScanning] = useState(false);

  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  const onPhotoCapturedRef = useRef(options?.onPhotoCaptured);
  onPhotoCapturedRef.current = options?.onPhotoCaptured;

  const busyRef = useRef(false);

  const analyse = useCallback(async (asset: ImagePicker.ImagePickerAsset) => {
    if (!asset?.uri) return;

    setScanning(true);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);

    try {
      const manipulated = await ImageManipulator.manipulateAsync(
        asset.uri,
        [{ resize: { width: 960 } }],
        {
          compress: 0.5,
          format: ImageManipulator.SaveFormat.JPEG,
          base64: true,
        }
      );

      if (!manipulated.base64) {
        Alert.alert('Skannaus epäonnistui', 'Kuvatietoa ei saatu luettua.');
        return;
      }

      const { data, error } = await supabase.functions.invoke(SCAN_FUNCTION_NAME, {
        body: {
          imageBase64: manipulated.base64,
          mimeType: 'image/jpeg',
        },
        signal: controller.signal,
      } as any);

      if (error) {
        const detail = await extractFunctionErrorMessage(error);
        console.error('Pantry scan HTTP error detail:', detail, error);
        Alert.alert('Skannaus epäonnistui', detail);
        return;
      }

      if (data?.error) {
        console.error('scan-product error:', data.error);
        Alert.alert('Skannaus epäonnistui', String(data.error));
        return;
      }

      const items: string[] = Array.isArray(data?.canonical_tags) ? data.canonical_tags : [];
      if (items.length === 0) {
        Alert.alert(
          'Ei tunnistettuja raaka-aineita',
          'Kokeile ottaa lähempi ja valoisampi kuva tuotteesta.'
        );
        return;
      }

      onDetectedRef.current(items);
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        Alert.alert(
          'Aikakatkaisu',
          'Tuotteen tunnistus kesti liian kauan. Kokeile uudelleen.'
        );
        return;
      }
      console.error('Pantry scan error:', err);
      Alert.alert(
        'Skannaus epäonnistui',
        err?.message || 'Jokin meni pieleen kuvaa analysoitaessa.'
      );
    } finally {
      clearTimeout(timeoutId);
      setScanning(false);
    }
  }, []);

  const triggerScan = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;

    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Lupa tarvitaan', 'Salli kameran käyttö tuotteiden skannaamiseen.');
        onPhotoCapturedRef.current?.();
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.6,
      });

      onPhotoCapturedRef.current?.();

      if (!result.canceled && result.assets?.[0]) {
        await analyse(result.assets[0]);
      }
    } finally {
      busyRef.current = false;
    }
  }, [analyse]);

  return { triggerScan, scanning };
}
