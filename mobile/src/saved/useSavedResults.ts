// The saved readings for a screen (D8), read again whenever the screen comes into focus (a reading
// saved, renamed or deleted elsewhere shows up when you come back).
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { deleteSaved, listSaved, type SavedResult } from './savedResults';

export function useSavedResults() {
  const [saved, setSaved] = useState<SavedResult[]>([]);
  const reload = useCallback(() => setSaved(listSaved()), []);
  useFocusEffect(reload);
  const remove = useCallback((id: string) => {
    deleteSaved(id);
    setSaved(listSaved());
  }, []);
  return { saved, remove };
}
