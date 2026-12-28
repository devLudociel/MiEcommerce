// src/store/cartStore.ts
import { atom } from 'nanostores';
import { useStore } from '@nanostores/react';
import { logger } from '../lib/logger';
import { notify } from '../lib/notifications';
import { db } from '../lib/firebase';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { withRetry } from '../lib/resilience';
import { debounce } from '../lib/utils/debounce';
import { klaviyoAddedToCart } from '../lib/klaviyo';
import { safeImageSrc } from '../lib/placeholders';
import { FB, GA4, trackAddToCart } from '../lib/analytics';

export interface CartItem {
  id: string;
  productId?: string;
  slug?: string;
  productSlug?: string;
  name: string;
  price: number;
  quantity: number;
  image: string;
  category?: string;
  variantId?: number;
  variantName?: string;
  /** Unique key encoding product + all attribute selections. Used to distinguish
   *  e.g. "Camiseta Talla M Negro" from "Camiseta Talla L Negro" in the cart. */
  variantKey?: string;
  customization?: {
    customizationId?: string;
    uploadedImage?: string | null;
    // Note: File objects removed - use uploadedImage (URL) and uploadedImagePath instead
    // Files cannot be serialized to localStorage or Firestore
    text?: string;
    textColor?: string;
    textFont?: string;
    textSize?: number;
    backgroundColor?: string;
    selectedColor?: string;
    selectedSize?: string;
    selectedMaterial?: string;
    selectedFinish?: string;
    quantity?: number;
    position?: { x: number; y: number };
    rotation?: number;
    scale?: number;
    [key: string]: string | number | boolean | { x: number; y: number } | null | undefined;
  };
}

export interface CartState {
  items: CartItem[];
  total: number;
}

const CART_STORAGE_PREFIX = 'cart';
const CART_GUEST_KEY = `${CART_STORAGE_PREFIX}:guest`;

const getCartStorageKey = (userId?: string | null) =>
  userId ? `${CART_STORAGE_PREFIX}:${userId}` : CART_GUEST_KEY;

const cleanOptionalString = (value: unknown): string | undefined => {
  const text = String(value ?? '').trim();
  return text || undefined;
};

const sanitizeCartItem = (item: CartItem): CartItem => ({
  ...item,
  id:
    cleanOptionalString(item.id) ||
    cleanOptionalString(item.productId) ||
    cleanOptionalString(item.slug) ||
    '',
  slug: cleanOptionalString(item.slug) || cleanOptionalString(item.productSlug),
  productSlug: cleanOptionalString(item.productSlug) || cleanOptionalString(item.slug),
  image: safeImageSrc(item.image),
});

const sanitizeCartState = (state: Partial<CartState>): CartState => {
  const items = Array.isArray(state.items)
    ? state.items.map((item) => sanitizeCartItem(item as CartItem))
    : [];
  return {
    items,
    total: calculateTotal(items),
  };
};

// Cargar carrito desde localStorage al iniciar
const loadCartFromStorage = (userId?: string | null): CartState => {
  if (typeof window === 'undefined') {
    return { items: [], total: 0 };
  }

  const storageKey = getCartStorageKey(userId);

  try {
    const stored = localStorage.getItem(storageKey);
    if (stored) {
      const parsed = JSON.parse(stored);
      logger.debug('[CartStore] Cart loaded from localStorage', {
        storageKey,
        itemCount: parsed.items?.length || 0,
        total: parsed.total || 0,
      });
      return sanitizeCartState(parsed);
    }
  } catch (e) {
    logger.error('[CartStore] Error loading cart from localStorage', {
      storageKey,
      error: e,
    });
    // No mostrar notificación aquí para no molestar al usuario al cargar la página
  }

  logger.debug('[CartStore] Initialized empty cart', { storageKey });
  return { items: [], total: 0 };
};

// Guardar carrito en localStorage
const saveCartToStorage = (state: CartState, userId?: string | null): void => {
  if (typeof window === 'undefined') return;

  const storageKey = getCartStorageKey(userId);
  const sanitizedState = sanitizeCartState(state);

  try {
    localStorage.setItem(storageKey, JSON.stringify(sanitizedState));
    logger.debug('[CartStore] Cart saved to localStorage', {
      storageKey,
      itemCount: sanitizedState.items.length,
      total: sanitizedState.total,
    });
  } catch (e) {
    logger.error('[CartStore] Error saving cart to localStorage', {
      storageKey,
      error: e,
    });
    logger.warn('[CartStore] Cart changes will not persist across sessions');
    // Mostrar advertencia al usuario si falla el guardado
    notify.warning('No se pudo guardar el carrito. Los cambios pueden perderse.');
  }
};

// Calcular total del carrito
const calculateTotal = (items: CartItem[]): number => {
  return items.reduce((sum: number, item: CartItem) => sum + item.price * item.quantity, 0);
};

// Atom del carrito
const initialCartState = loadCartFromStorage();

export const cartStore = atom<CartState>(initialCartState);
export const cartLoadingStore = atom(false);

// Track current user ID
let currentUserId: string | null = null;
let activeCartSyncs = 0;

const beginCartSync = (): void => {
  activeCartSyncs += 1;
  if (activeCartSyncs === 1) {
    cartLoadingStore.set(true);
  }
};

const endCartSync = (): void => {
  activeCartSyncs = Math.max(0, activeCartSyncs - 1);
  if (activeCartSyncs === 0) {
    cartLoadingStore.set(false);
  }
};

// Save cart to Firestore for authenticated users
const saveCartToFirestore = async (userId: string, state: CartState): Promise<void> => {
  try {
    await withRetry(
      async () => {
        const cartRef = doc(db, 'carts', userId);
        await setDoc(cartRef, {
          items: state.items,
          total: state.total,
          updatedAt: new Date(),
        });
      },
      {
        context: 'Save cart to Firestore',
        maxAttempts: 3,
      }
    );
    logger.debug('[CartStore] Cart saved to Firestore', {
      userId,
      itemCount: state.items.length,
    });
  } catch (error) {
    logger.error('[CartStore] Error saving cart to Firestore', error);
  }
};

// PERFORMANCE: Debounced version to avoid excessive Firestore writes
// Waits 500ms after last cart change before saving to Firestore
const saveCartToFirestoreDebounced = debounce(saveCartToFirestore, 500);

// Load cart from Firestore for authenticated users
const loadCartFromFirestore = async (userId: string): Promise<CartState | null> => {
  try {
    return await withRetry(
      async () => {
        const cartRef = doc(db, 'carts', userId);
        const cartSnap = await getDoc(cartRef);

        if (cartSnap.exists()) {
          const data = cartSnap.data();
          logger.debug('[CartStore] Cart loaded from Firestore', {
            userId,
            itemCount: data.items?.length || 0,
          });
          return sanitizeCartState(data);
        }
        return null;
      },
      {
        context: 'Load cart from Firestore',
        maxAttempts: 3,
      }
    );
  } catch (error) {
    logger.error('[CartStore] Error loading cart from Firestore', error);
    return null;
  }
};

// Sync cart when user logs in or out
export const syncCartWithUser = async (userId: string | null): Promise<void> => {
  if (userId === currentUserId) {
    return;
  }

  beginCartSync();
  try {
    const previousUserId = currentUserId;

    logger.info('[CartStore] Syncing cart with user', { userId, previousUserId });

    if (userId) {
      const storedCart = loadCartFromStorage(userId);
      const guestCart = loadCartFromStorage(null);
      const firestoreCart = await loadCartFromFirestore(userId);

      let source: 'firestore' | 'stored' | 'guest' | 'empty' = 'empty';
      let resolvedCart: CartState = { items: [], total: 0 };

      if (firestoreCart && firestoreCart.items.length > 0) {
        resolvedCart = {
          items: firestoreCart.items,
          total: calculateTotal(firestoreCart.items),
        };
        source = 'firestore';
        logger.info('[CartStore] Using Firestore cart', {
          userId,
          itemCount: resolvedCart.items.length,
        });
      } else if (storedCart.items.length > 0) {
        resolvedCart = {
          items: storedCart.items,
          total: calculateTotal(storedCart.items),
        };
        source = 'stored';
        logger.info('[CartStore] Using locally stored cart for user', {
          userId,
          itemCount: resolvedCart.items.length,
        });
      } else if (guestCart.items.length > 0) {
        resolvedCart = {
          items: guestCart.items,
          total: calculateTotal(guestCart.items),
        };
        source = 'guest';
        logger.info('[CartStore] Promoting guest cart to user cart', {
          userId,
          itemCount: resolvedCart.items.length,
        });
      }

      cartStore.set(resolvedCart);
      saveCartToStorage(resolvedCart, userId);

      if (source === 'guest') {
        saveCartToStorage({ items: [], total: 0 }, null);
      }

      if (source !== 'firestore' && resolvedCart.items.length > 0) {
        await saveCartToFirestore(userId, resolvedCart);
      }
    } else {
      const emptyCart: CartState = { items: [], total: 0 };
      cartStore.set(emptyCart);
      if (previousUserId) {
        saveCartToStorage(emptyCart, previousUserId);
      }
      saveCartToStorage(emptyCart, null);
      logger.info('[CartStore] Cleared cart after logout');
    }

    currentUserId = userId;
  } finally {
    endCartSync();
  }
};

// Get current user ID
export const setCurrentUserId = (userId: string | null): void => {
  currentUserId = userId;
};

// Agregar item al carrito
// Guardar el conjunto completo antes de navegar al carrito de una cuenta.
export async function addFigureSet(items: CartItem[]) {
  for (const item of items) addToCart(item, true);
  FB.trackFBFigureSet('AddToCart', items);
  if (currentUserId) await saveCartToFirestore(currentUserId, cartStore.get());
}

export function addToCart(item: CartItem, batch = false): void {
  const sanitizedItem = sanitizeCartItem(item);
  if (!sanitizedItem.id) {
    logger.warn('[CartStore] Refusing to add item without product id', {
      productName: sanitizedItem.name,
    });
    notify.error('No se pudo agregar el producto al carrito.');
    return;
  }

  const currentState = cartStore.get();
  const existingItemIndex = currentState.items.findIndex((i: CartItem) => {
    // If both items have a variantKey, use it as the discriminator
    if (sanitizedItem.variantKey && i.variantKey) {
      return i.variantKey === sanitizedItem.variantKey;
    }
    // Fallback: match by (id, variantId) for non-configurator items
    return i.id === sanitizedItem.id && i.variantId === sanitizedItem.variantId;
  });

  let newItems: CartItem[];

  if (existingItemIndex > -1) {
    // Si el item ya existe, aumentar cantidad
    newItems = currentState.items.map((i: CartItem, index: number) =>
      index === existingItemIndex ? { ...i, quantity: i.quantity + item.quantity } : i
    );
    logger.info('[CartStore] Item quantity updated', {
      productId: sanitizedItem.id,
      newQuantity: currentState.items[existingItemIndex]!.quantity + sanitizedItem.quantity,
    });
    notify.success(`Cantidad actualizada: ${sanitizedItem.name}`);
  } else {
    // Si no existe, agregarlo
    newItems = [...currentState.items, sanitizedItem];
    logger.info('[CartStore] New item added to cart', {
      productId: sanitizedItem.id,
      productName: sanitizedItem.name,
      price: sanitizedItem.price,
      quantity: sanitizedItem.quantity,
    });
    notify.success(`¡${sanitizedItem.name} agregado al carrito!`);
  }

  const newState: CartState = {
    items: newItems,
    total: calculateTotal(newItems),
  };

  cartStore.set(newState);
  saveCartToStorage(newState, currentUserId);

  // PERFORMANCE: Save to Firestore with debounce (non-blocking)
  if (currentUserId && !batch) {
    saveCartToFirestoreDebounced(currentUserId, newState);
  }

  // Klaviyo event: Added to Cart
  const catalogId = sanitizedItem.slug || sanitizedItem.productSlug || sanitizedItem.id;
  const analyticsItem = {
    id: sanitizedItem.id,
    slug: catalogId,
    productSlug: catalogId,
    name: sanitizedItem.name,
    price: sanitizedItem.price,
    quantity: sanitizedItem.quantity,
    category: sanitizedItem.category,
  };
  if (batch) GA4.trackAddToCart(analyticsItem);
  else trackAddToCart(analyticsItem);

  klaviyoAddedToCart({
    productId: sanitizedItem.id,
    productName: sanitizedItem.name,
    price: sanitizedItem.price,
    quantity: sanitizedItem.quantity,
    imageUrl: sanitizedItem.image,
    productUrl: `https://imprimearte.es/producto/${catalogId}`,
  });
}

// Actualizar cantidad de un item
export function updateCartItemQuantity(
  itemId: string,
  variantId: number | undefined,
  quantity: number,
  variantKey?: string
): void {
  const currentState = cartStore.get();

  const newItems = currentState.items.map((item: CartItem) => {
    const matches =
      variantKey && item.variantKey
        ? item.variantKey === variantKey
        : item.id === itemId && item.variantId === variantId;
    return matches ? { ...item, quantity: Math.max(1, quantity) } : item;
  });

  const newState: CartState = {
    items: newItems,
    total: calculateTotal(newItems),
  };

  cartStore.set(newState);
  saveCartToStorage(newState, currentUserId);

  // PERFORMANCE: Save to Firestore with debounce (non-blocking)
  if (currentUserId) {
    saveCartToFirestoreDebounced(currentUserId, newState);
  }
}

// Remover item del carrito
export function removeFromCart(itemId: string, variantId?: number, variantKey?: string): void {
  const currentState = cartStore.get();

  const matcher = (item: CartItem) =>
    variantKey && item.variantKey
      ? item.variantKey === variantKey
      : item.id === itemId && item.variantId === variantId;

  const removedItem = currentState.items.find(matcher);
  const group = removedItem?.customization?.groupId;
  const sameDesign = (item: CartItem) =>
    !!group && item.id === itemId && item.customization?.groupId === group;
  if (
    group &&
    currentState.items.filter(sameDesign).length > 1 &&
    typeof window !== 'undefined' &&
    !window.confirm(
      removedItem?.customization?.option_tamano
        ? '¿Eliminar todas las figuras de este conjunto?'
        : 'Estas tallas forman un pedido con precio conjunto. ¿Eliminar todas las tallas de este diseño?'
    )
  )
    return;
  const newItems = currentState.items.filter((item) => !matcher(item) && !sameDesign(item));

  const newState: CartState = {
    items: newItems,
    total: calculateTotal(newItems),
  };

  cartStore.set(newState);
  saveCartToStorage(newState, currentUserId);

  if (removedItem) {
    logger.info('[CartStore] Item removed from cart', { productId: itemId });
    notify.info(`${removedItem.name} eliminado del carrito`);
  }

  // PERFORMANCE: Save to Firestore with debounce (non-blocking)
  if (currentUserId) {
    saveCartToFirestoreDebounced(currentUserId, newState);
  }
}

// Limpiar carrito
export async function clearCart(): Promise<void> {
  const currentState = cartStore.get();
  const itemCount = currentState.items.length;

  const newState: CartState = { items: [], total: 0 };
  cartStore.set(newState);
  saveCartToStorage(newState, currentUserId);

  // Save to Firestore if user is authenticated (WAIT for it to complete)
  if (currentUserId) {
    await saveCartToFirestore(currentUserId, newState);
    logger.info('[CartStore] Cart cleared in Firestore', { userId: currentUserId });
  }

  if (itemCount > 0) {
    logger.info('[CartStore] Cart cleared', { itemCount });
    notify.info('Carrito vaciado');
  }
}

// Hook para usar el carrito en React
export function useCart(): CartState {
  return useStore(cartStore);
}

// Obtener cantidad total de items
export function getCartItemCount(): number {
  const state = cartStore.get();
  return state.items.reduce((sum: number, item: CartItem) => sum + item.quantity, 0);
}

// Verificar si un producto está en el carrito
export function isInCart(productId: string, variantId?: number): boolean {
  const state = cartStore.get();
  return state.items.some(
    (item: CartItem) => item.id === productId && item.variantId === variantId
  );
}
