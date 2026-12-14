import { useEffect, useState } from 'react';

/**
 * useState dat in localStorage bewaard wordt. Alleen voor status en instellingen, nooit productdata.
 * Met `merge` worden opgeslagen velden over de startwaarde gelegd (handig voor optie-objecten).
 */
export function useStored<T>(key: string, initial: T, merge = false): [T, (v: T | ((p: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return initial;
      const parsed = JSON.parse(raw) as T;
      return merge ? { ...initial, ...parsed } : parsed;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* opslag vol of geblokkeerd: negeren */
    }
  }, [key, value]);
  return [value, setValue];
}
