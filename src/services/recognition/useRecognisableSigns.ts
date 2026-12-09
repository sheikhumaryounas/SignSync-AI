import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { SignVocabularyItem } from '../../types';
import { retiredSignIds } from '../api/recognitionRules';
import { ASL_SIGNS } from './aslSigns';

/**
 * The model's signs without the ones an admin retired (SRS EUC9 rule 2: retired signs stop being
 * recognised, so the app must not offer them either). Re-read whenever the screen comes into view.
 */
export function useRecognisableSigns(): SignVocabularyItem[] {
  const [retired, setRetired] = useState<Set<string>>(new Set());
  useFocusEffect(
    useCallback(() => {
      let live = true;
      retiredSignIds().then((ids) => live && setRetired(ids));
      return () => {
        live = false;
      };
    }, [])
  );
  return ASL_SIGNS.filter((s) => !retired.has(s.id));
}
