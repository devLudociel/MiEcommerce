// src/hooks/react-query/useProducts.ts
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  collection,
  query,
  where,
  limit as firestoreLimit,
  getDocs,
  doc,
  getDoc,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { queryKeys } from '../../lib/react-query/queryClient';
import { logger } from '../../lib/logger';
import { safeImageSrc } from '../../lib/placeholders';

export interface Product {
  id: string;
  name: string;
  description: string;
  price: number;
  basePrice?: number;
  originalPrice?: number;
  image: string;
  images?: string[];
  category: string;
  categoryId?: string;
  badge?: 'new' | 'sale' | 'hot' | 'limited';
  rating: number;
  reviews: number;
  inStock: boolean;
  colors?: string[];
  slug?: string;
  onSale: boolean;
  salePrice?: number;
  active: boolean;
  featured?: boolean;
  isDigital?: boolean;
  readyMade?: boolean;
  variants?: Array<Record<string, unknown>>;
  createdAt?: Date;
}

interface ProductFilters {
  category?: string;
  categoryId?: string;
  featured?: boolean;
  onSale?: boolean;
  limit?: number;
  onlyPhysical?: boolean;
  onlyDigital?: boolean;
  excludeIds?: string[];
  readyMade?: boolean;
  excludeReadyMade?: boolean;
}

function normalizeProductDoc(id: string, raw: Record<string, unknown>): Product {
  const rawImages = Array.isArray(raw.images)
    ? raw.images.filter((img): img is string => typeof img === 'string')
    : [];
  const sanitizedImages = rawImages.map((img) => safeImageSrc(img));
  const rawPrimaryImage =
    typeof raw.image === 'string' && raw.image.trim() ? raw.image : rawImages[0];

  return {
    ...raw,
    name: String(raw.name ?? ''),
    description: String(raw.description ?? ''),
    price: Number(raw.price ?? raw.basePrice ?? 0),
    category: String(raw.category ?? ''),
    rating: Number(raw.rating ?? 0),
    reviews: Number(raw.reviews ?? 0),
    inStock: raw.inStock !== false,
    onSale: raw.onSale === true,
    active: raw.active === true,
    id,
    image: safeImageSrc(rawPrimaryImage),
    images: sanitizedImages,
  };
}

/**
 * Fetch products from Firestore with optional filters
 */
async function fetchProducts(filters: ProductFilters = {}): Promise<Product[]> {
  try {
    logger.debug('[useProducts] Fetching products', { ...filters });

    let q = query(collection(db, 'products'), where('active', '==', true));

    // Filter by category
    if (filters.category) {
      q = query(q, where('category', '==', filters.category));
    }

    // Filter by categoryId
    if (filters.categoryId) {
      q = query(q, where('categoryId', '==', filters.categoryId));
    }

    // Filter by featured
    if (filters.featured !== undefined) {
      q = query(q, where('featured', '==', filters.featured));
    }

    // Filter by onSale
    if (filters.onSale !== undefined) {
      q = query(q, where('onSale', '==', filters.onSale));
    }

    // Filter ready-made (only when true to avoid excluding legacy docs)
    if (filters.readyMade === true) {
      q = query(q, where('readyMade', '==', true));
    }

    // Filter physical/digital
    if (filters.onlyPhysical) {
      q = query(q, where('isDigital', '==', false));
    } else if (filters.onlyDigital) {
      q = query(q, where('isDigital', '==', true));
    }

    // Apply limit
    if (filters.limit) {
      q = query(q, firestoreLimit(filters.limit));
    }

    const snapshot = await getDocs(q);

    let products = snapshot.docs.map((doc) => {
      const data = doc.data() as Record<string, unknown>;
      return {
        ...normalizeProductDoc(doc.id, data),
        createdAt: (data.createdAt as { toDate?: () => Date } | undefined)?.toDate?.(),
      };
    });

    // Exclude specific IDs (client-side filter for related products)
    if (filters.excludeIds && filters.excludeIds.length > 0) {
      products = products.filter((p) => !filters.excludeIds!.includes(p.id));
    }

    if (filters.excludeReadyMade) {
      products = products.filter((p) => p.readyMade !== true);
    }

    logger.debug('[useProducts] Fetched products', { count: products.length });

    return products;
  } catch (error) {
    logger.error('[useProducts] Error fetching products', error);
    throw error;
  }
}

/**
 * Fetch single product by ID or slug
 */
async function fetchProduct(identifier: string, bySlug: boolean = false): Promise<Product> {
  try {
    logger.debug('[useProduct] Fetching product', { identifier, bySlug });

    let snapshot;

    if (bySlug) {
      // Search by slug
      const q = query(
        collection(db, 'products'),
        where('slug', '==', identifier),
        firestoreLimit(1)
      );
      const querySnapshot = await getDocs(q);

      if (querySnapshot.empty) {
        // Try as ID fallback
        const docRef = doc(db, 'products', identifier);
        snapshot = await getDoc(docRef);
      } else {
        snapshot = querySnapshot.docs[0];
      }
    } else {
      // Search by ID
      const docRef = doc(db, 'products', identifier);
      snapshot = await getDoc(docRef);
    }

    if (!snapshot || !snapshot.exists()) {
      throw new Error(`Product not found: ${identifier}`);
    }

    const snapshotData = snapshot.data() as Record<string, unknown>;
    const product = {
      ...normalizeProductDoc(snapshot.id, snapshotData),
      createdAt: (snapshotData.createdAt as { toDate?: () => Date } | undefined)?.toDate?.(),
    } as Product;

    logger.debug('[useProduct] Fetched product', { identifier, name: product.name });

    return product;
  } catch (error) {
    logger.error('[useProduct] Error fetching product', error);
    throw error;
  }
}

/**
 * Hook: Fetch list of products with caching
 *
 * Benefits:
 * - Automatic caching (5 minutes stale time)
 * - Background refetching
 * - Shared cache across components
 * - Reduced Firebase reads
 *
 * @example
 * const { data: products, isLoading, error } = useProducts({ limit: 10, featured: true });
 */
export function useProducts(filters: ProductFilters = {}) {
  return useQuery({
    queryKey: queryKeys.products.list(filters),
    queryFn: () => fetchProducts(filters),
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 10 * 60 * 1000, // 10 minutes
  });
}

/**
 * Hook: Fetch single product with caching
 *
 * Benefits:
 * - Automatic caching
 * - Deduplication (multiple components share same data)
 * - Background refetching
 * - Supports fetching by ID or slug
 *
 * @example
 * const { data: product, isLoading, error } = useProduct('product-id');
 * const { data: product, isLoading, error } = useProduct('my-product-slug', true);
 */
export function useProduct(identifier: string, bySlug: boolean = false) {
  return useQuery({
    queryKey: bySlug
      ? queryKeys.products.detail(`slug:${identifier}`)
      : queryKeys.products.detail(identifier),
    queryFn: () => fetchProduct(identifier, bySlug),
    enabled: !!identifier, // Only fetch if identifier exists
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 10 * 60 * 1000, // 10 minutes
  });
}

/**
 * Hook: Fetch related products for a given product
 *
 * Benefits:
 * - Automatic caching and deduplication
 * - Fetches products from same category
 * - Excludes current product from results
 * - Only fetches when category is available
 * - Supports both categoryId and category string filters
 *
 * @example
 * const { data: related, isLoading } = useRelatedProducts('general', 'currentProductId', 4);
 */
export function useRelatedProducts(
  categoryOrId?: string,
  excludeProductId?: string,
  limit: number = 4
) {
  return useQuery({
    queryKey: queryKeys.products.related(categoryOrId || '', excludeProductId || ''),
    queryFn: () =>
      fetchProducts({
        // Try both category filters - categoryId first, then category string
        // Most products use category string field (e.g., 'general', 'tech')
        category: categoryOrId,
        excludeIds: excludeProductId ? [excludeProductId] : [],
        limit: limit + 1, // Fetch one extra to ensure we have enough after exclusion
      }),
    enabled: !!categoryOrId, // Only fetch if category exists
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 10 * 60 * 1000, // 10 minutes
    select: (data) => data.slice(0, limit), // Ensure we only return the requested limit
  });
}

/**
 * Hook: Prefetch products (for route prefetching)
 *
 * Use this to prefetch data before navigation
 *
 * @example
 * const prefetchProducts = usePrefetchProducts();
 * prefetchProducts({ category: 'tech', limit: 10 });
 */
export function usePrefetchProducts() {
  const queryClient = useQueryClient();

  return (filters: ProductFilters = {}) => {
    queryClient.prefetchQuery({
      queryKey: queryKeys.products.list(filters),
      queryFn: () => fetchProducts(filters),
      staleTime: 5 * 60 * 1000,
    });
  };
}

/**
 * Hook: Invalidate products cache (for admin updates)
 *
 * Use this after creating/updating/deleting products
 *
 * @example
 * const invalidateProducts = useInvalidateProducts();
 * invalidateProducts(); // Refetch all product queries
 */
export function useInvalidateProducts() {
  const queryClient = useQueryClient();

  return () => {
    queryClient.invalidateQueries({
      queryKey: queryKeys.products.all,
    });
  };
}
