import { useEffect, useState } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { publicCatalog, workshopCategories } from '../../lib/workshopCatalog';
type Index = ReturnType<typeof publicCatalog>;
let pending: Promise<Index> | undefined;
function load() {
  // Share one read across React islands on the same page.
  return (pending ??= getDocs(query(collection(db, 'products'), where('active', '==', true)))
    .then((snap) => publicCatalog(snap.docs.map((d) => d.data())))
    .finally(() => {
      pending = undefined;
    }));
}
export function usePublicCatalog() {
  const [index, setIndex] = useState<Index>({ sections: workshopCategories, products: [] });
  useEffect(() => {
    let mounted = true;
    load()
      .then((data) => {
        if (mounted) setIndex(data);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);
  return index;
}
