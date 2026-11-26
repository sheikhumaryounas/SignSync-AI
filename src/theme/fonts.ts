import { useFonts } from 'expo-font';
import {
  NotoNastaliqUrdu_400Regular,
  NotoNastaliqUrdu_600SemiBold,
} from '@expo-google-fonts/noto-nastaliq-urdu';

// Loads the bundled Urdu faces. Latin text uses the phone's own font, which needs no loading.
// Returns [loaded, error].
export function useAppFonts() {
  return useFonts({
    NotoNastaliqUrdu_400Regular,
    NotoNastaliqUrdu_600SemiBold,
  });
}
