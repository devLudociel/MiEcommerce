import { getAnalyticsConsent } from '../../lib/analytics/consent';
import { acceptsShippingCoupon, deliverySummary } from '../../lib/deliveryRates';
import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useStore } from '@nanostores/react';
import {
  cartStore,
  cartLoadingStore,
  clearCart,
  updateCartItemQuantity,
  removeFromCart,
} from '../../store/cartStore';
import type { CartItem } from '../../store/cartStore';
import { safeImageSrc } from '../../lib/placeholders';
import '../checkout/checkout.css';
import { shippingInfoSchema } from '../../lib/validation/schemas';
import { useFormValidation } from '../../hooks/useFormValidation';
import { notify } from '../../lib/notifications';
import { logger } from '../../lib/logger';
import { withRetry } from '../../lib/resilience';
import { lookupZipES, autocompleteStreetES, debounce } from '../../utils/address';
import type { AddressSuggestion } from '../../utils/address';
import { useAuth } from '../hooks/useAuth';
import { useSecureCardPayment } from '../checkout/SecureCardPayment';
import type { Address } from '../../lib/userProfile';
import CustomizationDetails from '../cart/CustomizationDetails';
import { BagItem, groupCart } from '../cart/Bag';
import { Trash2, Plus, Minus, Gift, ShoppingBag, ArrowDown, LockKeyhole, X } from 'lucide-react';
// Analytics tracking
import {
  ANALYTICS_READY_EVENT,
  trackAddPaymentInfo,
  trackBeginCheckout,
} from '../../lib/analytics';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
// Shipping system
import ShippingSelector, { euro, useDelivery } from '../checkout/ShippingSelector';
import { getCanaryIslandProvince, isCanaryIslandsPostalCode } from '../../lib/shipping';
// Bundle discounts
import { useBundleDiscounts } from '../../lib/bundleDiscounts';
import { klaviyoIdentify, klaviyoPlacedOrder, klaviyoStartedCheckout } from '../../lib/klaviyo';

interface ShippingInfo {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  zipCode: string;
  country: string;
  notes?: string;
}

interface BillingInfo {
  fiscalName: string;
  nifCif: string;
  address: string;
  city: string;
  state: string;
  zipCode: string;
  country: string;
}

interface PaymentInfo {
  method: 'card' | 'bizum';
  // Card data removed - now handled securely by Stripe Elements
  // No card data in state = PCI-DSS compliant ✓
}

interface AppliedCoupon {
  id: string;
  code: string;
  description: string;
  type: 'percentage' | 'fixed' | 'free_shipping';
  value: number;
  discountAmount: number;
  freeShipping: boolean;
}

const CHECKOUT_TOKEN_KEY = 'checkout:token';
const CHECKOUT_SIG_KEY = 'checkout:signature';

const buildCheckoutSignature = (data: {
  items: Array<{ id: string; variantId?: number; quantity: number }>;
  couponId?: string | null;
  couponCode?: string | null;
  useWallet: boolean;
  paymentMethod: PaymentInfo['method'];
  shippingMethodId?: string | null;
  shippingZoneId?: string | null;
  shippingInfo: ShippingInfo;
  billingInfo: BillingInfo;
}) => {
  try {
    return JSON.stringify(data);
  } catch {
    return String(Date.now());
  }
};

const getCheckoutToken = (signature: string) => {
  if (typeof window === 'undefined') {
    return `checkout_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  }
  try {
    const storedSig = sessionStorage.getItem(CHECKOUT_SIG_KEY);
    const storedToken = sessionStorage.getItem(CHECKOUT_TOKEN_KEY);
    if (storedSig === signature && storedToken) {
      return storedToken;
    }
  } catch {
    // Ignore storage errors
  }
  const newToken = `checkout_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
  try {
    sessionStorage.setItem(CHECKOUT_SIG_KEY, signature);
    sessionStorage.setItem(CHECKOUT_TOKEN_KEY, newToken);
  } catch {
    // Ignore storage errors
  }
  return newToken;
};

const clearCheckoutToken = () => {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(CHECKOUT_SIG_KEY);
    sessionStorage.removeItem(CHECKOUT_TOKEN_KEY);
  } catch {
    // Ignore storage errors
  }
};

// Canary Islands only - shipping is currently restricted to these provinces
const CANARY_PROVINCES = ['Las Palmas', 'Santa Cruz de Tenerife'];

export default function Checkout() {
  const cart = useStore(cartStore);
  const isCartSyncing = useStore(cartLoadingStore);
  const { user, loading: authLoading } = useAuth();
  const [isProcessing, setIsProcessing] = useState(false);

  // Accessible confirmation dialog
  const { confirm, ConfirmDialog } = useConfirmDialog();

  // Coupon state
  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<AppliedCoupon | null>(null);
  const [validatingCoupon, setValidatingCoupon] = useState(false);

  // Wallet state
  const [walletBalance, setWalletBalance] = useState(0);
  const [walletPromoBalance, setWalletPromoBalance] = useState(0);
  const [walletPromoMinPurchase, setWalletPromoMinPurchase] = useState(50);
  const [useWallet, setUseWallet] = useState(false);

  // Saved addresses state
  const [savedAddresses, setSavedAddresses] = useState<Address[]>([]);
  const [showAddressSelector, setShowAddressSelector] = useState(false);

  // Bundle discounts calculation
  const bundleDiscounts = useBundleDiscounts(cart.items);

  // Address autocomplete state
  const [citySuggestions, setCitySuggestions] = useState<string[]>([]);
  const [zipLoading, setZipLoading] = useState(false);
  const [streetSuggestions, setStreetSuggestions] = useState<AddressSuggestion[]>([]);

  const [shippingInfo, setShippingInfo] = useState<ShippingInfo>({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    address: '',
    city: '',
    state: '',
    zipCode: '',
    country: 'España',
    notes: '',
  });

  // Billing info state
  const [useSameAddress, setUseSameAddress] = useState(true);
  const [billingInfo, setBillingInfo] = useState<BillingInfo>({
    fiscalName: '',
    nifCif: '',
    address: '',
    city: '',
    state: '',
    zipCode: '',
    country: 'España',
  });

  const [paymentInfo, setPaymentInfo] = useState<PaymentInfo>({
    method: 'card',
    // Card fields removed - Stripe Elements handles them securely
  });

  const [acceptTerms, setAcceptTerms] = useState(false);

  // Order tracking for Stripe Elements payments
  const [orderId, setOrderId] = useState<string | null>(null);
  const [orderAccessToken, setOrderAccessToken] = useState<string | null>(null);

  // Validación con Zod para el formulario de envío
  const shippingValidation = useFormValidation(shippingInfoSchema, {
    validateOnChange: false,
    validateOnBlur: true,
    showToastOnError: false,
    formName: 'Checkout-Shipping',
  });

  const addressField = (field: keyof ShippingInfo) => ({
    'data-address': field,
    'aria-invalid': Boolean(shippingValidation.errors[field]),
    'aria-describedby': shippingValidation.errors[field] ? 'error-' + field : undefined,
    onInput: () => {
      if (shippingValidation.errors[field]) shippingValidation.clearFieldError(field);
    },
  });
  const fieldError = (field: keyof ShippingInfo) =>
    shippingValidation.errors[field] && (
      <p className="text-sm text-red-800 mt-2" id={'error-' + field}>
        {shippingValidation.errors[field]}
      </p>
    );

  // Track flags keep GA4 and Klaviyo independent. GA4 may initialize later
  // when the shopper grants analytics consent on this page.
  const checkoutAnalyticsTracked = React.useRef(false);
  const klaviyoCheckoutTracked = React.useRef(false);
  const klaviyoEmailIdentified = React.useRef<string | null>(null);
  const klaviyoIdentifyTimer = React.useRef<number | null>(null);

  // Track begin_checkout when checkout page loads with items
  useEffect(() => {
    if (authLoading || isCartSyncing || cart.items.length === 0) return;

    const analyticsItems = cart.items.map((item) => ({
      id: item.id,
      slug: item.slug,
      productSlug: item.productSlug,
      name: item.name,
      price: item.price,
      unitPrice: item.price,
      quantity: item.quantity,
      category: item.category || 'General',
    }));

    const tryTrackCheckout = () => {
      if (checkoutAnalyticsTracked.current) return;
      if (trackBeginCheckout(analyticsItems, cart.total)) {
        checkoutAnalyticsTracked.current = true;
      }
    };

    tryTrackCheckout();
    window.addEventListener(ANALYTICS_READY_EVENT, tryTrackCheckout);

    if (!klaviyoCheckoutTracked.current) {
      klaviyoCheckoutTracked.current = true;
      const itemCount = cart.items.reduce((sum, item) => sum + item.quantity, 0);
      klaviyoStartedCheckout({
        items: cart.items.map((item) => ({
          ProductID: item.id,
          ProductName: item.name,
          Quantity: item.quantity,
          ItemPrice: item.price,
          ImageURL: item.image,
          ProductURL: `https://imprimearte.es/producto/${item.slug || item.productSlug || item.id}`,
        })),
        totalPrice: cart.total,
        itemCount,
      });
    }

    return () => {
      window.removeEventListener(ANALYTICS_READY_EVENT, tryTrackCheckout);
    };
  }, [authLoading, isCartSyncing, cart.items, cart.total]);

  // Load wallet balance when user is authenticated
  useEffect(() => {
    if (!user) {
      setWalletBalance(0);
      setUseWallet(false);
      return;
    }

    const loadWalletBalance = async () => {
      try {
        logger.info('[Checkout] Loading wallet balance', { userId: user.uid });

        const token = await user.getIdToken();
        if (!token) {
          throw new Error('No se pudo obtener el token de autenticación');
        }

        const response = await fetch(`/api/get-wallet-balance?userId=${user.uid}`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (!response.ok) {
          throw new Error('Error al cargar el saldo');
        }

        const data = await response.json();
        const balance = data.balance || 0;
        const promoBalance = data.promoBalance || 0;
        const promoMinPurchase = Number(data.promoMinPurchase || 50);
        setWalletBalance(balance);
        setWalletPromoBalance(promoBalance);
        setWalletPromoMinPurchase(promoMinPurchase);
        logger.info('[Checkout] Wallet balance loaded', { balance, promoBalance });
      } catch (error) {
        logger.error('[Checkout] Error loading wallet balance', error);
        setWalletBalance(0);
        setWalletPromoBalance(0);
      }
    };

    loadWalletBalance();
  }, [user]);

  // Helper function to fill shipping form from saved address
  const fillAddressFromSaved = useCallback(
    (address: Address, onlyIfEmpty = false) => {
      const [firstName, ...lastNameParts] = (address.fullName || '').split(' ');
      setShippingInfo((prev) =>
        onlyIfEmpty && (prev.firstName || prev.zipCode)
          ? prev
          : {
              ...prev,
              firstName: firstName || '',
              lastName: lastNameParts.join(' ') || '',
              email: prev.email || user?.email || '', // Keep existing email or use user's
              phone: address.phone || '',
              address: address.line1 || '',
              city: address.city || '',
              state: address.state || '',
              zipCode: address.zip || '',
              country: address.country || 'España',
            }
      );
      if (!onlyIfEmpty) {
        setShowAddressSelector(false);
        notify.success('Dirección cargada correctamente');
      }
    },
    [user?.email]
  );

  // Load saved addresses and auto-fill with default shipping address
  useEffect(() => {
    if (!user) {
      setSavedAddresses([]);
      return;
    }

    let cancelled = false;
    const loadSavedAddresses = async () => {
      try {
        logger.info('[Checkout] Loading saved addresses', { userId: user.uid });
        const token = await user.getIdToken();
        const response = await fetch('/api/addresses', {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (!response.ok) {
          throw new Error('Error al cargar direcciones');
        }

        const data = await response.json();
        const addresses: Address[] = data?.addresses ?? [];

        if (cancelled) return;
        setSavedAddresses(addresses);

        const defaultShipping = addresses.find((addr) => addr.isDefaultShipping);
        if (defaultShipping) fillAddressFromSaved(defaultShipping, true);
      } catch (error) {
        logger.error('[Checkout] Error loading saved addresses', error);
      }
    };

    void loadSavedAddresses();
    return () => {
      cancelled = true;
    };
  }, [user, fillAddressFromSaved]);

  // Auto-fill email for logged-in users
  useEffect(() => {
    if (user?.email) {
      setShippingInfo((prev) => (prev.email ? prev : { ...prev, email: user.email || '' }));
    }
  }, [user]);

  // Identify user in Klaviyo when email is available
  useEffect(() => {
    const email = shippingInfo.email?.trim();
    if (!email) return;
    if (klaviyoEmailIdentified.current === email) return;
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) return;

    if (typeof window !== 'undefined') {
      if (klaviyoIdentifyTimer.current) {
        window.clearTimeout(klaviyoIdentifyTimer.current);
      }
      klaviyoIdentifyTimer.current = window.setTimeout(() => {
        klaviyoIdentify(
          email,
          shippingInfo.firstName || undefined,
          shippingInfo.lastName || undefined
        );
        klaviyoEmailIdentified.current = email;
      }, 600);
    }

    return () => {
      if (typeof window !== 'undefined' && klaviyoIdentifyTimer.current) {
        window.clearTimeout(klaviyoIdentifyTimer.current);
      }
    };
  }, [shippingInfo.email, shippingInfo.firstName, shippingInfo.lastName]);

  // ZIP code lookup effect
  useEffect(() => {
    const zip = shippingInfo.zipCode;
    if (!/^\d{5}$/.test(zip)) {
      setCitySuggestions([]);
      setZipLoading(false);
      return;
    }

    let cancelled = false;
    setCitySuggestions([]);
    setZipLoading(true);

    lookupZipES(zip)
      .then((info) => {
        if (cancelled || !info) return;

        logger.debug('[Checkout] ZIP lookup result', info);

        // Set city suggestions
        if (info.cities.length > 0) {
          setCitySuggestions(info.cities);

          // Auto-fill city if there's only one option
          if (info.cities.length === 1) {
            setShippingInfo((prev) => ({ ...prev, city: prev.city || info.cities[0] || '' }));
          }
        }
      })
      .catch((error) => {
        logger.warn('[Checkout] ZIP lookup failed', error);
      })
      .finally(() => {
        if (!cancelled) setZipLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [shippingInfo.zipCode]);

  // Debounced street autocomplete
  const handleStreetAutocomplete = useMemo(
    () =>
      debounce(async (text: string) => {
        if (text.length < 3) {
          setStreetSuggestions([]);
          return;
        }

        try {
          const suggestions = await autocompleteStreetES(text, {
            postcode: shippingInfo.zipCode,
            city: shippingInfo.city,
          });

          logger.debug('[Checkout] Street autocomplete results', { count: suggestions.length });
          setStreetSuggestions(suggestions);
        } catch (error) {
          logger.warn('[Checkout] Street autocomplete failed', String(error));
          setStreetSuggestions([]);
        }
      }, 350),
    [shippingInfo.zipCode, shippingInfo.city]
  );

  const subtotal = cart.total;
  const delivery = useDelivery(shippingInfo.zipCode, shippingInfo.state, subtotal);
  const selectedShippingQuote = delivery.selectedQuote;
  const hasProvince = CANARY_PROVINCES.includes(shippingInfo.state);
  const showFinalTotal = !!selectedShippingQuote && hasProvince;
  const itemCount = cart.items.reduce((count, item) => count + item.quantity, 0);
  const couponDiscount = appliedCoupon?.discountAmount || 0;
  const bundleDiscount = bundleDiscounts.totalDiscount || 0;

  const shippingCoupon =
    appliedCoupon?.freeShipping && acceptsShippingCoupon(selectedShippingQuote?.methodName);
  const activeCoupon = appliedCoupon?.freeShipping && !shippingCoupon ? null : appliedCoupon;
  const shippingCost = shippingCoupon ? 0 : (selectedShippingQuote?.price ?? 0);

  // PERFORMANCE: Memoize tax calculation
  const taxInfo = useMemo(() => {
    const province = shippingInfo.state;

    // Canarias: IGIC exempt (0% - not registered for IGIC)
    if (province === 'Las Palmas' || province === 'Santa Cruz de Tenerife') {
      return { rate: 0, name: 'IGIC', label: 'IGIC (Exento)' };
    }

    // Ceuta y Melilla: IPSI (exempt for most products, we'll use 0%)
    if (province === 'Ceuta' || province === 'Melilla') {
      return { rate: 0, name: 'IPSI', label: 'IPSI (Exento)' };
    }

    // Rest of Spain: IVA 21%
    return { rate: 0.21, name: 'IVA', label: 'IVA (21%)' };
  }, [shippingInfo.state]);

  // Apply bundle discount first, then coupon discount
  const subtotalAfterBundle = subtotal - bundleDiscount;
  const subtotalAfterDiscount = subtotalAfterBundle - couponDiscount;
  const tax = subtotalAfterDiscount * taxInfo.rate;

  // Calculate wallet discount
  const totalBeforeWallet = subtotalAfterDiscount + shippingCost + tax;
  const eligibleWalletBalance =
    totalBeforeWallet >= walletPromoMinPurchase
      ? walletBalance
      : Math.max(0, walletBalance - walletPromoBalance);
  const walletDiscount = useWallet ? Math.min(eligibleWalletBalance, totalBeforeWallet) : 0;
  const walletMinPurchaseApplies =
    walletPromoBalance > 0 && totalBeforeWallet < walletPromoMinPurchase;

  useEffect(() => {
    if (useWallet && eligibleWalletBalance <= 0) {
      setUseWallet(false);
    }
  }, [useWallet, eligibleWalletBalance]);

  // Total includes: subtotal - bundle discount - coupon discount + shipping + tax - wallet discount
  const total = totalBeforeWallet - walletDiscount;

  const clearCartAndStorage = useCallback(async () => {
    logger.info('[Checkout] Starting cart clear process...');

    // Wait for cart to clear in both localStorage AND Firestore
    await clearCart();

    if (typeof window === 'undefined') {
      return;
    }

    try {
      localStorage.removeItem('cart:guest');
      if (user?.uid) {
        localStorage.removeItem(`cart:${user.uid}`);
      }

      // Force a final check to ensure cart is empty
      const finalState = cartStore.get();
      if (finalState.items.length > 0) {
        logger.warn('[Checkout] Cart still has items after clear, forcing empty state');
        cartStore.set({ items: [], total: 0 });
      }

      logger.info('[Checkout] Cart storage cleared successfully');
    } catch (storageError) {
      logger.warn('[Checkout] Failed to clear cart storage', String(storageError));
    }
  }, [user]);

  // Stripe Elements - PCI-DSS Compliant Payment
  const securePayment = useSecureCardPayment({
    orderId: orderId ?? '',
    orderTotal: total,
    orderAccessToken,
    billingDetails: {
      name: `${shippingInfo.firstName} ${shippingInfo.lastName}`.trim(),
      email: shippingInfo.email,
      phone: shippingInfo.phone,
      address: {
        line1: shippingInfo.address,
        city: shippingInfo.city,
        postal_code: shippingInfo.zipCode,
        state: shippingInfo.state,
        country: 'ES',
      },
    },
    getAuthToken: async () => (user ? await user.getIdToken() : null),
    onPaymentIntentCreated: () => {
      trackAddPaymentInfo(
        cart.items.map((item) => ({
          id: item.id,
          slug: item.slug,
          productSlug: item.productSlug,
          name: item.name,
          price: item.price,
          unitPrice: item.price,
          quantity: item.quantity,
          category: item.category || 'General',
        })),
        total
      );
    },
    onSuccess: async (paymentIntentId, completedOrderId) => {
      logger.info('[Checkout] Payment successful', {
        paymentIntentId,
        orderId: completedOrderId,
      });

      // Klaviyo event: Placed Order
      try {
        const itemCount = cart.items.reduce((sum, item) => sum + item.quantity, 0);
        klaviyoPlacedOrder({
          orderId: completedOrderId,
          items: cart.items.map((item) => ({
            ProductID: item.id,
            ProductName: item.name,
            Quantity: item.quantity,
            ItemPrice: item.price,
            ImageURL: item.image,
            ProductURL: `https://imprimearte.es/producto/${item.slug || item.productSlug || item.id}`,
          })),
          totalPrice: total,
          itemCount,
          paymentMethod: paymentInfo.method === 'card' ? 'Stripe' : paymentInfo.method,
        });
      } catch (klaviyoError) {
        logger.warn('[Checkout] Klaviyo placed order tracking failed', String(klaviyoError));
      }

      // Execute post-payment actions (wallet debit, coupon tracking, cashback, email)
      try {
        logger.info('[Checkout] Executing post-payment actions...', {
          orderId: completedOrderId,
          paymentIntentId,
        });

        // Get authentication token
        const token = user ? await user.getIdToken() : null;
        if (!token) {
          logger.warn('[Checkout] No authentication token available for finalize-order');
        }

        await withRetry(
          async () => {
            const finalizeResponse = await fetch('/api/finalize-order', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
              },
              body: JSON.stringify({
                orderId: completedOrderId,
                paymentIntentId,
              }),
            });

            if (!finalizeResponse.ok) {
              const errorData = await finalizeResponse.json().catch(() => ({}));
              logger.error('[Checkout] Failed to execute post-payment actions', errorData);
              // Continue anyway - webhook will handle it
              notify.warning('El pedido se completó pero algunas acciones están pendientes');
              const error = new Error('Finalize order failed') as Error & { status?: number };
              error.status = finalizeResponse.status;
              throw error;
            } else {
              logger.info('[Checkout] Post-payment actions completed successfully');
            }
          },
          {
            context: 'Finalize order post-payment',
            maxAttempts: 3,
            backoffMs: 1000,
          }
        );
      } catch (finalizeError) {
        logger.error('[Checkout] Error calling finalize-order endpoint', finalizeError);
        // Continue anyway - webhook will handle it
      }

      // Update stored order status
      if (typeof window !== 'undefined') {
        const storedOrder = sessionStorage.getItem('checkout:lastOrder');
        if (storedOrder) {
          try {
            const parsed = JSON.parse(storedOrder);
            if (parsed?.id === completedOrderId) {
              parsed.status = 'paid';
              parsed.paymentStatus = 'paid';
              sessionStorage.setItem('checkout:lastOrder', JSON.stringify(parsed));
            }
          } catch (storageError) {
            logger.warn('[Checkout] Failed to update stored order status', String(storageError));
          }
        }
      }

      // Show success notification
      notify.success('¡Pago completado con éxito!');

      // Clear cart with timeout protection
      try {
        logger.info('[Checkout] Clearing cart...');
        await Promise.race([
          clearCartAndStorage(),
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error('Cart clear timeout')), 3000)
          ),
        ]);
        logger.info('[Checkout] Cart cleared successfully');
      } catch (clearError) {
        logger.error('[Checkout] Error clearing cart (continuing anyway)', clearError);
      }

      // Redirect to confirmation page (ensure this always happens)
      logger.info('[Checkout] Redirecting to confirmation page...', { orderId: completedOrderId });
      const redirectUrl = `/confirmacion?orderId=${completedOrderId}`;

      // Use both methods to ensure redirect works
      if (typeof window !== 'undefined') {
        // Try navigation first, then fallback to location.href
        setTimeout(() => {
          try {
            window.location.href = redirectUrl;
          } catch (redirectError) {
            logger.error('[Checkout] Redirect failed, trying alternative method', redirectError);
            window.location.assign(redirectUrl);
          }
        }, 500);
      }
    },
    onError: (errorMessage) => {
      logger.error('[Checkout] Payment failed', { error: errorMessage });
      notify.error(errorMessage);
      setIsProcessing(false);
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem('checkout:lastOrder');
      }
    },
  });

  const cancelPendingOrder = useCallback(
    async (orderIdToCancel: string, key: string) => {
      if (!orderIdToCancel || !key) {
        return;
      }

      try {
        const token = user ? await user.getIdToken() : null;
        const response = await fetch('/api/cancel-order', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            orderId: orderIdToCancel,
            idempotencyKey: key,
            reason: 'payment_failed',
          }),
        });

        if (!response.ok) {
          const errorText = await response.text();
          logger.warn('[Checkout] Failed to auto-cancel pending order', {
            orderId: orderIdToCancel,
            status: response.status,
            body: errorText,
          });
        } else {
          logger.info('[Checkout] Pending order cancelled after payment failure', {
            orderId: orderIdToCancel,
          });
        }
      } catch (error) {
        logger.error('[Checkout] Error cancelling pending order', error);
      }
    },
    [user]
  );

  // PERFORMANCE: Memoize coupon handlers
  const handleApplyCoupon = useCallback(async () => {
    if (!couponCode.trim()) {
      notify.warning('Introduce un código de cupón');
      return;
    }

    setValidatingCoupon(true);
    logger.info('[Checkout] Validating coupon', { code: couponCode });

    try {
      const response = await fetch('/api/validate-coupon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: couponCode.trim(),
          userId: user?.uid || 'guest',
          cartTotal: subtotal,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.valid) {
        logger.warn('[Checkout] Coupon validation failed', data);
        notify.error(data.error || 'Cupón no válido');
        return;
      }

      logger.info('[Checkout] Coupon applied successfully', data.coupon);
      setAppliedCoupon(data.coupon);
      notify.success(`¡Cupón ${data.coupon.code} aplicado!`);
      setCouponCode('');
    } catch (error) {
      logger.error('[Checkout] Error validating coupon', error);
      notify.error('Error al validar el cupón. Intenta de nuevo.');
    } finally {
      setValidatingCoupon(false);
    }
  }, [couponCode, subtotal, user?.uid]);

  // Los cupones se validan para un importe concreto. Evita reutilizarlos tras editar el carrito.
  const quotedSubtotal = React.useRef(subtotal);
  useEffect(() => {
    if (subtotal !== quotedSubtotal.current && appliedCoupon) {
      setAppliedCoupon(null);
      setCouponCode(appliedCoupon.code);
      notify.info('El importe ha cambiado. Vuelve a aplicar el cupón.');
    }
    quotedSubtotal.current = subtotal;
  }, [subtotal, appliedCoupon]);

  const handleRemoveCoupon = useCallback(() => {
    logger.info('[Checkout] Removing coupon');
    setAppliedCoupon(null);
    notify.success('Cupón eliminado');
  }, []);

  // Handler for removing cart items with confirmation
  const handleRemoveCartItem = useCallback(
    async (item: CartItem) => {
      const confirmed = await confirm({
        title: '¿Eliminar del carrito?',
        message: `¿Estás seguro de que quieres eliminar "${item.name}" del carrito?`,
        type: 'warning',
        confirmText: 'Eliminar',
        cancelText: 'Cancelar',
      });
      if (confirmed) {
        removeFromCart(item.id, item.variantId, item.variantKey);
      }
    },
    [confirm]
  );

  // PERFORMANCE: Memoize order placement handler
  const handlePlaceOrder = useCallback(async () => {
    if (!acceptTerms) {
      notify.warning('Debes aceptar los términos y condiciones');
      return;
    }

    // Validate Canary Islands postal code
    if (!isCanaryIslandsPostalCode(shippingInfo.zipCode)) {
      notify.error(
        'Lo sentimos, actualmente solo realizamos envíos a las Islas Canarias (códigos postales 35000-35999 y 38000-38999)'
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    // Validate shipping method selected
    if (!selectedShippingQuote) {
      notify.error('Selecciona un método de envío');
      return;
    }

    // Validate shipping info
    logger.debug('[Checkout] Validating shipping info');
    const result = await shippingValidation.validate(shippingInfo);

    if (!result.success) {
      const firstError = Object.values(result.errors!)[0];
      notify.error(firstError || 'Por favor, corrige los errores en el formulario de envío');
      logger.warn('[Checkout] Validation failed', result.errors);
      const [invalidField] = Object.keys(result.errors ?? {});
      if (invalidField) {
        document.querySelector<HTMLElement>(`[data-address="${invalidField}"]`)?.focus();
      }
      return;
    }

    // Validate payment method
    if (!paymentInfo.method) {
      notify.error('Selecciona un método de pago');
      return;
    }

    logger.info('[Checkout] Placing order', { total, itemCount: cart.items.length });
    setIsProcessing(true);

    let cleanupOrderId: string | null = null;
    let cleanupIdempotency: string | null = null;

    try {
      const resolvedBillingInfo = useSameAddress
        ? {
            fiscalName: `${shippingInfo.firstName} ${shippingInfo.lastName}`,
            nifCif: billingInfo.nifCif || '',
            address: shippingInfo.address,
            city: shippingInfo.city,
            state: shippingInfo.state,
            zipCode: shippingInfo.zipCode,
            country: 'España',
          }
        : {
            fiscalName: billingInfo.fiscalName,
            nifCif: billingInfo.nifCif,
            address: billingInfo.address,
            city: billingInfo.city,
            state: billingInfo.state,
            zipCode: billingInfo.zipCode,
            country: billingInfo.country,
          };

      const checkoutSignature = buildCheckoutSignature({
        items: cart.items.map((item) => ({
          id: item.id,
          variantId: item.variantId,
          quantity: item.quantity,
        })),
        couponId: activeCoupon?.id || null,
        couponCode: activeCoupon?.code || null,
        useWallet,
        paymentMethod: paymentInfo.method,
        shippingMethodId: selectedShippingQuote?.methodId || null,
        shippingZoneId: selectedShippingQuote?.zoneId || null,
        shippingInfo,
        billingInfo: resolvedBillingInfo,
      });
      const checkoutId = getCheckoutToken(checkoutSignature);
      const idempotencyKey = checkoutId;
      logger.info('[Checkout] Using checkoutId:', checkoutId);

      const orderData = {
        idempotencyKey,
        checkoutId,
        items: cart.items.map((item) => ({
          productId: item.id,
          productSlug: item.slug || item.productSlug,
          name: item.name,
          quantity: item.quantity,
          price: item.price,
          image: item.image,
          variantId: item.variantId,
          variantName: item.variantName,
          customization: item.customization,
        })),
        userId: user?.uid || 'guest',
        customerEmail: shippingInfo.email,
        shippingInfo: {
          fullName: `${shippingInfo.firstName} ${shippingInfo.lastName}`,
          email: shippingInfo.email,
          address: shippingInfo.address,
          city: shippingInfo.city,
          state: shippingInfo.state,
          zipCode: shippingInfo.zipCode,
          country: 'España',
          phone: shippingInfo.phone,
          // Dynamic shipping method from Firestore
          shippingMethodId: selectedShippingQuote?.methodId,
          shippingMethodName: selectedShippingQuote?.methodName,
          shippingZoneId: selectedShippingQuote?.zoneId,
          shippingZoneName: selectedShippingQuote?.zoneName,
          estimatedDays: selectedShippingQuote?.estimatedDays,
        },
        billingInfo: resolvedBillingInfo,
        paymentMethod: paymentInfo.method,
        subtotal,
        bundleDiscount,
        bundleDiscountDetails: bundleDiscounts.appliedDiscounts.map((d) => ({
          bundleId: d.bundleId,
          bundleName: d.bundleName,
          savedAmount: d.savedAmount,
        })),
        couponDiscount,
        couponCode: activeCoupon?.code,
        couponId: activeCoupon?.id,
        shippingCost,
        tax,
        taxType: taxInfo.name,
        taxRate: taxInfo.rate,
        taxLabel: taxInfo.label,
        walletDiscount: useWallet ? walletDiscount : 0,
        usedWallet: useWallet,
        total,
        status: 'pending',
      };

      const token = user ? await user.getIdToken() : null;
      const response = await fetch('/api/save-order', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ ...orderData, analyticsConsent: getAnalyticsConsent() === 'granted' }),
      });

      if (!response.ok) {
        throw new Error('Error al guardar la orden');
      }

      const {
        orderId: newOrderId,
        totals,
        orderAccessToken: newOrderAccessToken,
      } = await response.json();
      const resolvedOrderAccessToken =
        typeof newOrderAccessToken === 'string' ? newOrderAccessToken : null;
      const resolvedTotals = totals || {
        subtotal: orderData.subtotal,
        shippingCost: orderData.shippingCost,
        tax: orderData.tax,
        taxLabel: orderData.taxLabel,
        total: orderData.total,
      };
      setOrderId(newOrderId);
      setOrderAccessToken(resolvedOrderAccessToken);
      cleanupOrderId = newOrderId;
      cleanupIdempotency = idempotencyKey;

      if (typeof window !== 'undefined') {
        const fallbackOrder = {
          id: newOrderId,
          date: new Date().toISOString(),
          items: orderData.items,
          shippingInfo: orderData.shippingInfo,
          billingInfo: orderData.billingInfo,
          paymentInfo: { method: orderData.paymentMethod },
          subtotal: Number(resolvedTotals.subtotal || 0),
          shipping: Number(resolvedTotals.shippingCost || 0),
          tax: Number(resolvedTotals.tax || 0),
          taxLabel: resolvedTotals.taxLabel || orderData.taxLabel,
          total: Number(resolvedTotals.total || 0),
          status: orderData.status,
          paymentStatus: 'pending',
          userId: orderData.userId,
          accessKey: resolvedOrderAccessToken || null,
        };
        sessionStorage.setItem('checkout:lastOrder', JSON.stringify(fallbackOrder));
      }

      logger.info('[Checkout] Order saved', { orderId: newOrderId });

      if (paymentInfo.method === 'card') {
        logger.info('[Checkout] Processing card payment...');
        const paymentResult = await securePayment.processPayment(
          newOrderId,
          totals?.total,
          resolvedOrderAccessToken
        );

        if (!paymentResult.success) {
          await cancelPendingOrder(newOrderId, idempotencyKey);
          cleanupOrderId = null;
          cleanupIdempotency = null;
          throw new Error(paymentResult.error || 'Error procesando pago');
        }
        clearCheckoutToken();
        cleanupOrderId = null;
        cleanupIdempotency = null;
        // El onSuccess del hook maneja el resto (notificación, carrito y redirección)
      } else {
        clearCheckoutToken();
        notify.success('Pedido recibido. Falta el pago por Bizum.');
        await clearCartAndStorage();
        setTimeout(() => {
          window.location.href = `/confirmacion?orderId=${newOrderId}`;
        }, 500);
      }
    } catch (error) {
      logger.error('[Checkout] Error placing order', error);
      const errorMessage =
        error instanceof Error && error.message
          ? error.message
          : 'Hubo un error al procesar tu pedido. Por favor, intenta de nuevo.';
      notify.error(errorMessage);
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem('checkout:lastOrder');
      }
      if (cleanupOrderId && cleanupIdempotency) {
        await cancelPendingOrder(cleanupOrderId, cleanupIdempotency);
        cleanupOrderId = null;
        cleanupIdempotency = null;
      }
    } finally {
      setIsProcessing(false);
    }
  }, [
    acceptTerms,
    total,
    cart.items,
    user,
    user?.uid,
    shippingInfo,
    billingInfo,
    useSameAddress,
    activeCoupon,
    useWallet,
    walletDiscount,
    paymentInfo,
    subtotal,
    bundleDiscount,
    couponDiscount,
    bundleDiscounts.appliedDiscounts,
    shippingCost,
    tax,
    taxInfo,
    selectedShippingQuote,
    clearCartAndStorage,
    shippingValidation,
    securePayment,
    cancelPendingOrder,
  ]);

  if (authLoading || isCartSyncing) {
    return (
      <div className="shop-checkout min-h-[50vh] flex items-center justify-center">
        <div className="text-center">
          <div className="w-16 h-16 border-4 border-[#bd1454] border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-gray-600 font-medium">Cargando carrito...</p>
        </div>
      </div>
    );
  }

  if (cart.items.length === 0) {
    if (isProcessing || orderId)
      return (
        <p className="p-12 text-center" role="status">
          Comprobando tu pedido…
        </p>
      );
    return (
      <section className="bag-empty my-12">
        <ShoppingBag size={40} />
        <h1>Tu carrito está vacío</h1>
        <p>Elige una pieza para empezar tu pedido.</p>
        <a className="ia-cta" href="/productos">
          Explorar el catálogo
        </a>
      </section>
    );
  }

  return (
    <div className="shop-checkout">
      <div className="mx-auto max-w-6xl">
        <a className="checkout-return" href="/cart">
          ← Volver a mi carrito
        </a>
        <div className="checkout-heading">
          <div>
            <h1>Finalizar compra</h1>
            {!user && <p>Puedes comprar como invitado, sin crear una cuenta.</p>}
          </div>
          <a className="checkout-jump" href="#pedido">
            <ShoppingBag size={18} aria-hidden="true" />
            Ver mi pedido · {itemCount} {itemCount === 1 ? 'artículo' : 'artículos'}
            <ArrowDown size={16} aria-hidden="true" />
          </a>
        </div>

        <nav className="checkout-index" aria-label="Secciones de la compra">
          <a href="#entrega">
            <b>1</b> Entrega
          </a>
          <a href="#datos">
            <b>2</b> Tus datos
          </a>
          <a href="#pago">
            <b>3</b> Pago
          </a>
        </nav>
        <div className="checkout-grid">
          <div className="checkout-main">
            <div className="checkout-panel" id="entrega">
              <div className="flex flex-wrap gap-2 items-center justify-between mb-5">
                <h2>Entrega</h2>
                {savedAddresses.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowAddressSelector(!showAddressSelector)}
                    className="text-sm font-medium text-[#bd1454] hover:underline transition-colors"
                  >
                    {showAddressSelector ? 'Ocultar direcciones' : 'Usar dirección guardada'}
                  </button>
                )}
              </div>

              {/* Saved Addresses Selector */}
              {showAddressSelector && savedAddresses.length > 0 && (
                <div className="mb-6 p-4 bg-[#fff4f8] rounded-lg border border-[#e8d0d9]">
                  <p className="text-sm font-medium text-gray-700 mb-3">
                    Selecciona una dirección:
                  </p>
                  <div className="space-y-2">
                    {savedAddresses.map((addr) => (
                      <button
                        key={addr.id}
                        type="button"
                        onClick={() => fillAddressFromSaved(addr)}
                        className="w-full text-left p-3 rounded-lg border border-gray-200 hover:border-[#bd1454] hover:bg-white transition-all"
                      >
                        <div className="font-medium text-gray-900">{addr.fullName}</div>
                        <div className="text-sm text-gray-600">
                          {addr.line1}, {addr.city}, {addr.state} {addr.zip}
                        </div>
                        {addr.isDefaultShipping && (
                          <span className="text-xs font-medium text-[#bd1454]">
                            Dirección predeterminada
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <p className="mb-4 text-sm text-gray-600">Envíos a Canarias · {deliverySummary}</p>
              <div className="grid gap-4 sm:grid-cols-2 mb-5">
                <div className="relative">
                  <label
                    className="block text-sm font-medium text-gray-700 mb-2"
                    htmlFor="shipping-zip"
                  >
                    Código postal *
                  </label>
                  <input
                    id="shipping-zip"
                    {...addressField('zipCode')}
                    autoComplete="shipping postal-code"
                    type="text"
                    value={shippingInfo.zipCode}
                    inputMode="numeric"
                    maxLength={5}
                    onChange={(e) => {
                      const zipCode = e.target.value.replace(/\D/g, '');
                      setShippingInfo((prev) => ({
                        ...prev,
                        zipCode,
                        state: getCanaryIslandProvince(zipCode) || '',
                      }));
                    }}
                    className="checkout-field"
                    placeholder="38760"
                    required
                  />
                  {fieldError('zipCode')}
                  {zipLoading && (
                    <div className="absolute right-3 top-10">
                      <div className="w-5 h-5 border-2 border-[#bd1454] border-t-transparent rounded-full animate-spin"></div>
                    </div>
                  )}
                </div>

                <div>
                  <label
                    className="block text-sm font-medium text-gray-700 mb-2"
                    htmlFor="shipping-state"
                  >
                    Provincia *
                  </label>
                  <select
                    id="shipping-state"
                    {...addressField('state')}
                    autoComplete="shipping address-level1"
                    value={shippingInfo.state}
                    onChange={(e) => setShippingInfo({ ...shippingInfo, state: e.target.value })}
                    className="checkout-field"
                    required
                  >
                    <option value="">Selecciona una provincia</option>
                    {CANARY_PROVINCES.map((province) => (
                      <option key={province} value={province}>
                        {province}
                      </option>
                    ))}
                  </select>
                  {fieldError('state')}
                </div>
              </div>
              <ShippingSelector delivery={delivery} freeShipping={appliedCoupon?.freeShipping} />
            </div>

            <div className="checkout-panel" id="datos">
              <h2 className="mb-5">Tus datos</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label
                    className="block text-sm font-medium text-gray-700 mb-2"
                    htmlFor="shipping-first-name"
                  >
                    Nombre *
                  </label>
                  <input
                    id="shipping-first-name"
                    {...addressField('firstName')}
                    autoComplete="shipping given-name"
                    type="text"
                    value={shippingInfo.firstName}
                    onChange={(e) =>
                      setShippingInfo({ ...shippingInfo, firstName: e.target.value })
                    }
                    className="checkout-field"
                    placeholder="Tu nombre"
                    required
                  />
                  {fieldError('firstName')}
                </div>

                <div>
                  <label
                    className="block text-sm font-medium text-gray-700 mb-2"
                    htmlFor="shipping-last-name"
                  >
                    Apellidos *
                  </label>
                  <input
                    id="shipping-last-name"
                    {...addressField('lastName')}
                    autoComplete="shipping family-name"
                    type="text"
                    value={shippingInfo.lastName}
                    onChange={(e) => setShippingInfo({ ...shippingInfo, lastName: e.target.value })}
                    className="checkout-field"
                    placeholder="Tus apellidos"
                    required
                  />
                  {fieldError('lastName')}
                </div>

                <div>
                  <label
                    className="block text-sm font-medium text-gray-700 mb-2"
                    htmlFor="shipping-email"
                  >
                    Correo electrónico *
                  </label>
                  <input
                    id="shipping-email"
                    {...addressField('email')}
                    autoComplete="shipping email"
                    type="email"
                    value={shippingInfo.email}
                    onChange={(e) => setShippingInfo({ ...shippingInfo, email: e.target.value })}
                    className="checkout-field"
                    placeholder="tu@email.com"
                    required
                  />
                  {fieldError('email')}
                </div>

                <div>
                  <label
                    className="block text-sm font-medium text-gray-700 mb-2"
                    htmlFor="shipping-phone"
                  >
                    Teléfono *
                  </label>
                  <input
                    id="shipping-phone"
                    {...addressField('phone')}
                    autoComplete="shipping tel"
                    type="tel"
                    value={shippingInfo.phone}
                    onChange={(e) => setShippingInfo({ ...shippingInfo, phone: e.target.value })}
                    className="checkout-field"
                    placeholder="+34 600 000 000"
                    required
                  />
                  {fieldError('phone')}
                </div>

                <div className="md:col-span-2 relative">
                  <label
                    className="block text-sm font-medium text-gray-700 mb-2"
                    htmlFor="shipping-address"
                  >
                    Dirección *
                  </label>
                  <input
                    id="shipping-address"
                    {...addressField('address')}
                    autoComplete="shipping street-address"
                    type="text"
                    value={shippingInfo.address}
                    onChange={(e) => {
                      setShippingInfo({ ...shippingInfo, address: e.target.value });
                      handleStreetAutocomplete(e.target.value);
                    }}
                    className="checkout-field"
                    placeholder="Calle, número, piso..."
                    required
                  />
                  {fieldError('address')}
                  {/* Street Autocomplete Suggestions */}
                  {streetSuggestions.length > 0 && (
                    <div className="absolute z-10 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-60 overflow-y-auto">
                      {streetSuggestions.map((suggestion, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            setShippingInfo({ ...shippingInfo, address: suggestion.label });
                            setStreetSuggestions([]);
                          }}
                          className="w-full text-left px-4 py-2 hover:bg-[#fff4f8] transition-colors"
                        >
                          <div className="font-medium text-gray-900">{suggestion.label}</div>
                          {suggestion.postcode && (
                            <div className="text-sm text-gray-500">CP: {suggestion.postcode}</div>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="relative">
                  <label
                    className="block text-sm font-medium text-gray-700 mb-2"
                    htmlFor="shipping-city"
                  >
                    Ciudad *
                  </label>
                  <input
                    id="shipping-city"
                    {...addressField('city')}
                    autoComplete="shipping address-level2"
                    type="text"
                    value={shippingInfo.city}
                    onChange={(e) => setShippingInfo({ ...shippingInfo, city: e.target.value })}
                    className="checkout-field"
                    placeholder="Los Llanos de Aridane"
                    required
                  />
                  {fieldError('city')}
                  {/* City Suggestions */}
                  {citySuggestions.length > 1 && (
                    <div className="absolute z-10 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg">
                      {citySuggestions.map((city, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            setShippingInfo({ ...shippingInfo, city });
                            setCitySuggestions([]);
                          }}
                          className="w-full text-left px-4 py-2 hover:bg-[#fff4f8] transition-colors"
                        >
                          {city}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <label
                    className="block text-sm font-medium text-gray-700 mb-2"
                    htmlFor="shipping-country"
                  >
                    País *
                  </label>
                  <input
                    id="shipping-country"
                    {...addressField('country')}
                    autoComplete="shipping country-name"
                    type="text"
                    value={shippingInfo.country}
                    onChange={(e) => setShippingInfo({ ...shippingInfo, country: e.target.value })}
                    className="checkout-field"
                    required
                  />
                  {fieldError('country')}
                </div>

                <div className="md:col-span-2">
                  <label
                    className="block text-sm font-medium text-gray-700 mb-2"
                    htmlFor="shipping-notes"
                  >
                    Notas adicionales (opcional)
                  </label>
                  <textarea
                    id="shipping-notes"
                    maxLength={500}
                    {...addressField('notes')}
                    value={shippingInfo.notes || ''}
                    onChange={(e) => setShippingInfo({ ...shippingInfo, notes: e.target.value })}
                    className="checkout-field"
                    rows={3}
                    placeholder="Instrucciones especiales de entrega..."
                  />
                  {fieldError('notes')}
                </div>
              </div>
            </div>

            {/* Billing Information */}
            <div className="checkout-panel">
              <h2 className="mb-4">Facturación</h2>

              <div className="mb-4">
                <label
                  className="flex items-center space-x-3 cursor-pointer"
                  htmlFor="billing-same-as-shipping"
                >
                  <input
                    id="billing-same-as-shipping"
                    type="checkbox"
                    checked={useSameAddress}
                    onChange={(e) => setUseSameAddress(e.target.checked)}
                    className="w-5 h-5 text-[#bd1454] border-gray-300 rounded focus:ring-2 focus:ring-[#bd1454]"
                  />
                  <span className="text-sm font-medium text-gray-700">
                    Usar la dirección de mis datos
                  </span>
                </label>
              </div>

              {!useSameAddress && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
                  <div className="md:col-span-2">
                    <label
                      className="block text-sm font-medium text-gray-700 mb-2"
                      htmlFor="billing-fiscal-name"
                    >
                      Nombre fiscal
                    </label>
                    <input
                      id="billing-fiscal-name"
                      type="text"
                      value={billingInfo.fiscalName}
                      onChange={(e) =>
                        setBillingInfo({ ...billingInfo, fiscalName: e.target.value })
                      }
                      className="checkout-field"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label
                      className="block text-sm font-medium text-gray-700 mb-2"
                      htmlFor="billing-address"
                    >
                      Dirección
                    </label>
                    <input
                      id="billing-address"
                      type="text"
                      value={billingInfo.address}
                      onChange={(e) => setBillingInfo({ ...billingInfo, address: e.target.value })}
                      className="checkout-field"
                    />
                  </div>

                  <div>
                    <label
                      className="block text-sm font-medium text-gray-700 mb-2"
                      htmlFor="billing-zip"
                    >
                      Código Postal
                    </label>
                    <input
                      id="billing-zip"
                      type="text"
                      value={billingInfo.zipCode}
                      onChange={(e) => setBillingInfo({ ...billingInfo, zipCode: e.target.value })}
                      className="checkout-field"
                    />
                  </div>

                  <div>
                    <label
                      className="block text-sm font-medium text-gray-700 mb-2"
                      htmlFor="billing-city"
                    >
                      Ciudad
                    </label>
                    <input
                      id="billing-city"
                      type="text"
                      value={billingInfo.city}
                      onChange={(e) => setBillingInfo({ ...billingInfo, city: e.target.value })}
                      className="checkout-field"
                    />
                  </div>

                  <div>
                    <label
                      className="block text-sm font-medium text-gray-700 mb-2"
                      htmlFor="billing-state"
                    >
                      Provincia
                    </label>
                    <select
                      id="billing-state"
                      value={billingInfo.state}
                      onChange={(e) => setBillingInfo({ ...billingInfo, state: e.target.value })}
                      className="checkout-field"
                    >
                      <option value="">Selecciona una provincia</option>
                      {CANARY_PROVINCES.map((province) => (
                        <option key={province} value={province}>
                          {province}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      className="block text-sm font-medium text-gray-700 mb-2"
                      htmlFor="billing-country"
                    >
                      País
                    </label>
                    <input
                      id="billing-country"
                      type="text"
                      value={billingInfo.country}
                      onChange={(e) => setBillingInfo({ ...billingInfo, country: e.target.value })}
                      className="checkout-field"
                    />
                  </div>
                </div>
              )}

              <div className="mt-4">
                <label
                  className="block text-sm font-medium text-gray-700 mb-2"
                  htmlFor="billing-nif"
                >
                  NIF/CIF (opcional)
                </label>
                <input
                  id="billing-nif"
                  type="text"
                  value={billingInfo.nifCif}
                  onChange={(e) => setBillingInfo({ ...billingInfo, nifCif: e.target.value })}
                  className="checkout-field"
                  placeholder="12345678X"
                />
              </div>
            </div>

            {/* Payment Method */}
            <div className="checkout-panel" id="pago">
              <h2 className="mb-4">Método de pago</h2>

              <div className="space-y-3 mb-6">
                <label
                  className="checkout-option"
                  htmlFor="payment-card"
                  aria-label="Tarjeta de Crédito/Débito"
                >
                  <input
                    id="payment-card"
                    type="radio"
                    name="paymentMethod"
                    value="card"
                    checked={paymentInfo.method === 'card'}
                    onChange={(e) =>
                      setPaymentInfo({ ...paymentInfo, method: e.target.value as 'card' })
                    }
                    className="w-5 h-5 text-[#bd1454] focus:ring-2 focus:ring-[#bd1454]"
                  />
                  <div className="flex-1">
                    <span className="font-medium text-gray-900">Tarjeta de crédito o débito</span>
                    <div className="text-sm text-gray-500 mt-1">Pago seguro con Stripe</div>
                  </div>
                </label>

                <label className="checkout-option" htmlFor="payment-bizum" aria-label="Bizum">
                  <input
                    id="payment-bizum"
                    type="radio"
                    name="paymentMethod"
                    value="bizum"
                    checked={paymentInfo.method === 'bizum'}
                    onChange={(e) =>
                      setPaymentInfo({ ...paymentInfo, method: e.target.value as 'bizum' })
                    }
                    className="w-5 h-5 text-[#bd1454] focus:ring-2 focus:ring-[#bd1454]"
                  />
                  <div className="flex-1">
                    <span className="font-medium text-gray-900">Bizum</span>
                    <div className="text-sm text-gray-500 mt-1">
                      Te damos el número al hacer el pedido. Lo preparamos cuando recibamos el pago.
                    </div>
                  </div>
                </label>
              </div>

              {/* Stripe Elements Card Input */}
              {paymentInfo.method === 'card' && (
                <div className="p-4 bg-gray-50 rounded-lg border border-gray-200">
                  {securePayment.CardElement}
                </div>
              )}
            </div>
          </div>

          <aside className="checkout-side" id="pedido" aria-labelledby="pedido-title">
            <div className="checkout-panel checkout-summary">
              <h2 id="pedido-title" className="mb-5">
                Tu pedido
              </h2>
              {cart.items.some((i) => i.customization?.designMode === 'send-later') && (
                <p className="checkout-later">
                  Tienes archivos pendientes. Podrás enviarlos después de hacer el pedido.
                </p>
              )}
              {/* Cart Items */}
              <div className="space-y-4 mb-5 lg:max-h-72 lg:overflow-y-auto">
                {groupCart(cart.items).map((lines) => {
                  const item = lines[0]!;
                  if (lines.length > 1)
                    return (
                      <BagItem
                        key={item.variantKey}
                        lines={lines}
                        locked={validatingCoupon || isProcessing}
                      />
                    );
                  return (
                    <div
                      key={item.variantKey ?? `${item.id}-${item.variantId ?? 'nv'}`}
                      className="checkout-item"
                    >
                      {/* Delete Button */}
                      <button
                        onClick={() => handleRemoveCartItem(item)}
                        className="checkout-remove"
                        aria-label={'Eliminar ' + item.name}
                        title="Eliminar del carrito"
                        disabled={validatingCoupon || isProcessing}
                      >
                        <Trash2 size={17} aria-hidden="true" />
                      </button>

                      <div className="flex gap-3">
                        <img
                          src={safeImageSrc(item.image)}
                          alt={item.name}
                          className="checkout-image"
                        />
                        <div className="flex-1 min-w-0">
                          <h3 className="font-semibold text-base mb-1 pr-10">{item.name}</h3>
                          {item.variantName && !item.customization?.option_size_label && (
                            <p className="text-xs text-gray-500 mb-1">
                              Variante: {item.variantName}
                            </p>
                          )}

                          {/* Quantity Controls */}
                          {item.variantKey || item.customization ? (
                            <p className="mb-1 text-sm text-gray-600">
                              {item.quantity} {item.quantity === 1 ? 'unidad' : 'unidades'} ·
                              Personalizado
                            </p>
                          ) : (
                            <div className="checkout-counter">
                              <button
                                onClick={() =>
                                  updateCartItemQuantity(
                                    item.id,
                                    item.variantId,
                                    item.quantity - 1,
                                    item.variantKey
                                  )
                                }
                                disabled={item.quantity <= 1 || validatingCoupon || isProcessing}
                                aria-label={'Disminuir cantidad de ' + item.name}
                                title="Disminuir cantidad"
                              >
                                <Minus className="w-3 h-3 text-gray-600" />
                              </button>
                              <span className="text-sm font-semibold text-gray-700 min-w-[2rem] text-center">
                                {item.quantity}
                              </span>
                              <button
                                onClick={() =>
                                  updateCartItemQuantity(
                                    item.id,
                                    item.variantId,
                                    item.quantity + 1,
                                    item.variantKey
                                  )
                                }
                                aria-label={'Aumentar cantidad de ' + item.name}
                                title="Aumentar cantidad"
                                disabled={validatingCoupon || isProcessing}
                              >
                                <Plus className="w-3 h-3 text-gray-600" />
                              </button>
                            </div>
                          )}

                          {/* Price */}
                          <div className="flex items-baseline flex-wrap gap-x-2 gap-y-1">
                            {item.quantity > 1 && (
                              <span className="text-xs text-gray-500">
                                {euro.format(item.price)} × {item.quantity} =
                              </span>
                            )}
                            <p className="font-bold text-[#bd1454] text-base">
                              {euro.format(item.price * item.quantity)}
                            </p>
                          </div>

                          {/* Customization Details */}
                          <CustomizationDetails customization={item.customization} />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="border-t border-gray-200 mb-5"></div>

              {/* Coupon Input */}
              <div className="mb-6">
                {appliedCoupon ? (
                  <div className="flex items-center justify-between p-3 bg-green-50 border border-green-200 rounded-lg">
                    <div className="flex-1">
                      <div className="font-medium text-green-800 text-sm">
                        Cupón: {appliedCoupon.code}
                      </div>
                      <div className="text-xs text-green-600">
                        {appliedCoupon.freeShipping
                          ? 'Válido solo para envíos con Correos.'
                          : appliedCoupon.description}
                      </div>
                    </div>
                    <button
                      onClick={handleRemoveCoupon}
                      aria-label="Quitar cupón"
                      className="ml-2 text-red-600 hover:text-red-700 text-sm font-medium"
                    >
                      <X size={20} aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={couponCode}
                      onChange={(e) => setCouponCode(e.target.value)}
                      placeholder="Código de cupón"
                      aria-label="Código de cupón"
                      className="flex-1 min-w-0 px-3 py-2 text-sm border border-gray-300 rounded-lg"
                    />
                    <button
                      onClick={handleApplyCoupon}
                      disabled={validatingCoupon || !couponCode.trim()}
                      className="checkout-apply"
                    >
                      {validatingCoupon ? '...' : 'Aplicar'}
                    </button>
                  </div>
                )}
              </div>

              {/* Wallet Toggle */}
              {walletBalance > 0 && (
                <div className="mb-6 p-4 bg-gradient-to-r from-purple-50 to-pink-50 rounded-lg border border-purple-200">
                  <label
                    className="flex items-center justify-between cursor-pointer"
                    htmlFor="checkout-use-wallet"
                    aria-label="Usar saldo Monedero"
                  >
                    <div className="flex-1">
                      <div className="font-medium text-gray-900 text-sm">Usar saldo Monedero</div>
                      <div className="text-xs text-gray-600 mt-1">
                        Saldo disponible: {euro.format(walletBalance)}
                      </div>
                      {walletPromoBalance > 0 && (
                        <div className="text-[11px] text-purple-700 mt-1">
                          Bono de bienvenida: {walletPromoBalance.toFixed(2)} € (usable en compras ≥{' '}
                          {walletPromoMinPurchase} €)
                        </div>
                      )}
                      {walletMinPurchaseApplies && (
                        <div className="text-[11px] text-amber-700 mt-1">
                          Necesitas un total mínimo de {walletPromoMinPurchase} € para usar el bono.
                        </div>
                      )}
                    </div>
                    <input
                      id="checkout-use-wallet"
                      type="checkbox"
                      checked={useWallet}
                      disabled={eligibleWalletBalance <= 0}
                      onChange={(e) => setUseWallet(e.target.checked)}
                      className="w-5 h-5 text-purple-600 border-gray-300 rounded focus:ring-2 focus:ring-purple-500"
                    />
                  </label>
                </div>
              )}

              {/* Bundle Discount Banner */}
              {bundleDiscounts.appliedDiscounts.length > 0 && (
                <div className="mb-4 p-3 bg-gradient-to-r from-green-50 to-emerald-50 border border-green-200 rounded-lg">
                  <div className="flex items-center gap-2 text-green-700 mb-1">
                    <Gift className="w-4 h-4" />
                    <span className="font-semibold text-sm">¡Descuento por paquete aplicado!</span>
                  </div>
                  {bundleDiscounts.appliedDiscounts.map((discount, idx) => (
                    <div key={idx} className="text-xs text-green-600 ml-6">
                      {discount.bundleName}: Ahorras {euro.format(discount.savedAmount)}
                    </div>
                  ))}
                </div>
              )}

              {/* Price Breakdown */}
              <div className="checkout-prices" aria-live="polite" aria-atomic="true">
                <div className="flex justify-between text-sm">
                  <span className="text-gray-600">Subtotal:</span>
                  <span className="font-medium text-gray-900">{euro.format(subtotal)}</span>
                </div>

                {bundleDiscount > 0 && (
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-600">Descuento pack:</span>
                    <span className="font-medium text-green-600">
                      -{euro.format(bundleDiscount)}
                    </span>
                  </div>
                )}

                {couponDiscount > 0 && (
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-600">Descuento cupón:</span>
                    <span className="font-medium text-green-600">
                      -{euro.format(couponDiscount)}
                    </span>
                  </div>
                )}

                <div className="flex justify-between gap-3 text-sm">
                  <span>{selectedShippingQuote?.methodName || 'Entrega'}</span>
                  <span className="font-semibold shrink-0">
                    {shippingCoupon
                      ? 'Gratis con cupón'
                      : !selectedShippingQuote
                        ? 'Por calcular'
                        : shippingCost === 0
                          ? 'Sin coste'
                          : euro.format(shippingCost)}
                  </span>
                </div>

                <div className="flex justify-between text-sm">
                  <span>{hasProvince ? taxInfo.label : 'Impuestos'}</span>
                  <span className="font-medium">
                    {hasProvince ? euro.format(tax) : 'Según provincia'}
                  </span>
                </div>

                {useWallet && walletDiscount > 0 && (
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-600">Descuento monedero:</span>
                    <span className="font-medium text-purple-600">
                      -{euro.format(walletDiscount)}
                    </span>
                  </div>
                )}

                <div className="flex justify-between items-center border-t border-gray-200 pt-4 mt-4">
                  <span className="text-lg font-bold">Total</span>
                  {showFinalTotal ? (
                    <span className="text-2xl font-bold">{euro.format(total)}</span>
                  ) : (
                    <span className="text-sm font-semibold">Pendiente</span>
                  )}
                </div>
              </div>
              {!showFinalTotal && (
                <a
                  className="checkout-link"
                  href={shippingInfo.zipCode.length === 5 ? '#entrega' : '#shipping-zip'}
                >
                  {shippingInfo.zipCode.length === 5
                    ? 'Revisa la provincia y elige una opción de entrega'
                    : 'Añade tu código postal para calcular el total'}
                </a>
              )}

              <label
                className="flex gap-3 items-start cursor-pointer my-5 text-sm"
                htmlFor="checkout-accept-terms"
              >
                <input
                  id="checkout-accept-terms"
                  type="checkbox"
                  checked={acceptTerms}
                  onChange={(e) => setAcceptTerms(e.target.checked)}
                  className="w-5 h-5 mt-0.5 shrink-0"
                />
                <span>
                  Acepto los{' '}
                  <a
                    href="/terminos-condiciones"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="checkout-link"
                  >
                    términos y condiciones
                  </a>{' '}
                  y la{' '}
                  <a
                    href="/politica-privacidad"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="checkout-link"
                  >
                    política de privacidad
                  </a>
                </span>
              </label>

              <button
                type="button"
                onClick={handlePlaceOrder}
                disabled={isProcessing || validatingCoupon || !acceptTerms || !showFinalTotal}
                className="checkout-confirm"
              >
                <LockKeyhole size={17} aria-hidden="true" />
                {isProcessing
                  ? 'Procesando…'
                  : showFinalTotal
                    ? `Realizar pedido · ${euro.format(total)}`
                    : 'Realizar pedido'}
              </button>
            </div>
          </aside>
        </div>
      </div>

      {/* Accessible confirmation dialog */}
      <ConfirmDialog />
    </div>
  );
}
