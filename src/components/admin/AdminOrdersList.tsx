import WhatsAppOrder from './WhatsAppOrder';
import './order-desk.css';
import { Search } from 'lucide-react';
import { trialId } from '../../lib/production/trial';
import { workflow } from '../../lib/production/flow';
import { changeOrderStatus } from '../../lib/adminOrderActions';
import { logger } from '../../lib/logger';
import { useEffect, useState } from 'react';
import { auth, getOrdersPaginated, getOrdersCount } from '../../lib/firebase';
import type { OrderData } from '../../lib/firebase';
import type { QueryDocumentSnapshot, DocumentData } from 'firebase/firestore';
import Pagination from '../ui/Pagination';
import AccessibleModal from '../common/AccessibleModal';

const statusLabels: Record<string, string> = {
  pending: 'Pendiente',
  paid: 'Pagado',
  processing: 'En Producción',
  shipped: 'Enviado',
  delivered: 'Entregado',
  cancelled: 'Cancelado',
};

const statusColors: Record<string, string> = {
  pending: 'bg-yellow-100 text-yellow-800',
  paid: 'bg-green-100 text-green-800',
  processing: 'bg-blue-100 text-blue-800',
  shipped: 'bg-purple-100 text-purple-800',
  delivered: 'bg-gray-100 text-gray-800',
  cancelled: 'bg-red-100 text-red-800',
};

const PAGE_SIZE = 20;

export default function AdminOrdersList() {
  const [create, set] = useState(false);
  useEffect(() => set(new URLSearchParams(location.search).get('nuevo') === 'whatsapp'), []);
  return create ? <WhatsAppOrder /> : <OrderList />;
}
function OrderList() {
  const [saving, setSaving] = useState(false);
  const [orders, setOrders] = useState<OrderData[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState(() =>
    typeof window !== 'undefined' &&
    new URLSearchParams(location.search).get('estado') === 'shipped'
      ? 'shipped'
      : 'all'
  );
  const [query, type] = useState('');
  const [term, search] = useState('');
  const [scanned, scan] = useState(0);
  const norm = (x: string) =>
    x
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .replace(/^#/, '');
  const matches = (order: OrderData) => {
    const info = order.shippingInfo as typeof order.shippingInfo & { fullName?: string };
    const phone = String(
      info?.phone || (order as OrderData & { customerPhone?: string }).customerPhone || ''
    ).replace(/\D/g, '');
    const digits = term.replace(/\D/g, '');
    return (
      norm(
        [order.id, info?.firstName, info?.lastName, info?.fullName, info?.email].join(' ')
      ).includes(norm(term)) ||
      (digits.length >= 3 && /^[+\d ().-]+$/.test(term) && phone.includes(digits))
    );
  };

  // Estados de paginación
  const [currentPage, setCurrentPage] = useState(1);
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [pageHistory, setPageHistory] = useState<(QueryDocumentSnapshot<DocumentData> | null)[]>([
    null,
  ]);

  // Modal state
  const [modal, setModal] = useState<{
    isOpen: boolean;
    type: 'info' | 'warning' | 'error' | 'success';
    title: string;
    message: string;
  }>({
    isOpen: false,
    type: 'info',
    title: '',
    message: '',
  });

  const showModal = (
    type: 'info' | 'warning' | 'error' | 'success',
    title: string,
    message: string
  ) => {
    setModal({ isOpen: true, type, title, message });
  };

  const closeModal = () => {
    setModal({ ...modal, isOpen: false });
  };

  useEffect(() => {
    loadOrders();
    loadTotalCount();
  }, [filter, term]);

  const loadTotalCount = async () => {
    try {
      const count = await getOrdersCount(filter);
      setTotalCount(count);
    } catch (error) {
      logger.error('Error cargando conteo:', error);
    }
  };

  const loadOrders = async (cursor?: QueryDocumentSnapshot<DocumentData> | null) => {
    try {
      setLoading(true);
      const result = await getOrdersPaginated(term ? 100 : PAGE_SIZE, cursor, filter);
      scan((n) => (cursor ? n : 0) + result.data.length);
      setOrders((old) =>
        term ? [...(cursor ? old : []), ...result.data.filter(matches)] : result.data
      );
      setLastDoc(result.lastDoc);
      setHasMore(result.hasMore);
    } catch (error) {
      logger.error('Error cargando pedidos:', error);
      showModal(
        'error',
        'Error al cargar',
        'No se pudieron cargar los pedidos. Por favor, intenta de nuevo.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleNextPage = () => {
    if (hasMore && lastDoc) {
      setPageHistory([...pageHistory, lastDoc]);
      setCurrentPage(currentPage + 1);
      loadOrders(lastDoc);
    }
  };

  const handlePreviousPage = () => {
    if (currentPage > 1) {
      const newHistory = [...pageHistory];
      newHistory.pop();
      const previousCursor = newHistory[newHistory.length - 1];
      setPageHistory(newHistory);
      setCurrentPage(currentPage - 1);
      loadOrders(previousCursor);
    }
  };

  const handleFilterChange = (newFilter: string) => {
    setFilter(newFilter);
    setCurrentPage(1);
    setPageHistory([null]);
    setLastDoc(null);
  };

  const handleStatusChange = async (orderId: string, newStatus: string) => {
    if (
      saving ||
      !window.confirm(
        '¿Cambiar el estado a «' + statusLabels[newStatus] + '» y notificar al cliente?'
      )
    )
      return;
    setSaving(true);
    try {
      const message = await changeOrderStatus(
        (await auth.currentUser?.getIdToken()) ?? '',
        orderId,
        newStatus,
        true
      );
      handleFilterChange(filter);
      await Promise.all([loadOrders(), loadTotalCount()]);
      showModal('info', 'Estado actualizado', message);
    } catch (error) {
      logger.error('Error actualizando estado:', error);
      showModal(
        'error',
        'Error al actualizar',
        error instanceof Error
          ? error.message
          : 'No se pudo actualizar el estado del pedido. Por favor, intenta de nuevo.'
      );
    } finally {
      setSaving(false);
    }
  };

  const totalPages = Math.ceil(totalCount / PAGE_SIZE);

  if (loading && orders.length === 0 && !term) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="w-16 h-16 border-4 border-cyan-500 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-gray-600">Cargando pedidos...</p>
        </div>
      </div>
    );
  }

  return (
    <>
      <AccessibleModal
        isOpen={modal.isOpen}
        onClose={closeModal}
        title={modal.title}
        type={modal.type}
      >
        {modal.message}
      </AccessibleModal>

      <div className="ia-list min-h-screen bg-gray-50 py-8">
        <div className="container mx-auto px-6">
          <div className="ia-list-head">
            <div>
              <h1>Pedidos</h1>
              <p>{totalCount} en esta vista</p>
            </div>
            <a className="wa-create" href="/admin/orders?nuevo=whatsapp">
              + Pedido de WhatsApp
            </a>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!loading && query.trim() !== term) {
                  handleFilterChange(filter);
                  search(query.trim());
                }
              }}
            >
              <Search size={18} />
              <input
                aria-label="Buscar pedidos"
                type="search"
                placeholder="Nombre, teléfono o pedido"
                value={query}
                onChange={(e) => type(e.target.value)}
              />
              <button disabled={loading}>Buscar</button>
            </form>
          </div>
          <div className="ia-filter">
            {Object.entries({ all: 'Todos', ...statusLabels }).map(([value, label]) => (
              <button
                key={value}
                disabled={loading || saving}
                aria-pressed={filter === value}
                onClick={() => {
                  if (value !== filter) handleFilterChange(value);
                }}
              >
                {label}
              </button>
            ))}
            {import.meta.env.DEV && <a href={'/admin/orders/' + trialId}>Prueba MINIYO →</a>}
          </div>
          {term && (
            <div className="ia-filter" role="status">
              {orders.length} coincidencias · {scanned} revisados
              <button
                disabled={loading}
                onClick={() => {
                  type('');
                  search('');
                  handleFilterChange(filter);
                }}
              >
                Quitar búsqueda ×
              </button>
              {hasMore && (
                <button disabled={loading} onClick={() => loadOrders(lastDoc)}>
                  Buscar en los siguientes 100 →
                </button>
              )}
            </div>
          )}
          {loading && <p role="status">Buscando pedidos…</p>}
          {orders.length === 0 ? (
            <div className="bg-white rounded-2xl shadow-lg p-12 text-center">
              <p className="text-gray-500 text-lg">No hay pedidos para mostrar</p>
            </div>
          ) : (
            <>
              <div className="space-y-4 mb-6">
                {orders.map((order) => (
                  <div
                    key={order.id}
                    className="bg-white rounded-2xl shadow-lg p-6 hover:shadow-2xl transition-shadow"
                  >
                    <div className="grid grid-cols-1 md:grid-cols-5 gap-4 items-center">
                      {/* ID y Fecha */}
                      <div>
                        <p className="text-sm text-gray-500">
                          Pedido{' '}
                          {(order as { source?: string }).source === 'whatsapp' ? '· WhatsApp' : ''}
                        </p>
                        <p className="font-bold text-gray-800 truncate">#{order.id?.slice(0, 8)}</p>
                        <p className="text-xs text-gray-500 mt-1">
                          {order.createdAt?.toDate
                            ? order.createdAt.toDate().toLocaleDateString('es-ES', {
                                day: '2-digit',
                                month: '2-digit',
                                year: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : 'Fecha no disponible'}
                        </p>
                      </div>

                      {/* Cliente */}
                      <div>
                        <p className="text-sm text-gray-500">Cliente</p>
                        <p className="font-bold text-gray-800">
                          {order.shippingInfo?.firstName ||
                            (order.shippingInfo as { fullName?: string })?.fullName}{' '}
                          {order.shippingInfo?.lastName}
                        </p>
                        <p className="text-xs text-gray-500">{order.shippingInfo?.email}</p>
                      </div>

                      {/* Productos */}
                      <div>
                        <p className="text-sm text-gray-500">Taller</p>
                        <p className="font-bold text-gray-800">{workflow(order).label}</p>
                        <p className="text-xs text-gray-500">
                          {workflow(order).ready} de {order.items.length} trabajos terminados
                        </p>
                      </div>

                      {/* Total */}
                      <div>
                        <p className="text-sm text-gray-500">Total</p>
                        <p className="font-black text-cyan-600 text-xl">
                          {Number(order.total).toLocaleString('es-ES', {
                            style: 'currency',
                            currency: 'EUR',
                          })}
                        </p>
                      </div>

                      {/* Estado y Acciones */}
                      <div className="flex flex-col gap-2">
                        <span
                          className={`px-3 py-1 rounded-full text-sm font-bold text-center ${
                            statusColors[order.status] || 'bg-gray-100 text-gray-800'
                          }`}
                        >
                          {statusLabels[order.status] || order.status}
                        </span>
                        <div className="flex gap-2">
                          <a
                            href={`/admin/orders/${order.id}`}
                            className="flex-1 px-3 py-2 bg-gray-200 text-gray-700 rounded-xl text-sm font-bold hover:bg-gray-300 transition-all text-center"
                          >
                            Abrir pedido →
                          </a>
                        </div>
                        <select
                          disabled={saving || loading}
                          value={order.status}
                          onChange={(e) => handleStatusChange(order.id!, e.target.value)}
                          className="px-3 py-2 border-2 border-gray-300 rounded-xl text-sm font-bold focus:border-cyan-500 focus:ring-2 focus:ring-cyan-200 outline-none"
                        >
                          {Object.entries(statusLabels).map(([status, label]) => (
                            <option
                              disabled={['paid', 'shipped', 'delivered'].includes(status)}
                              key={status}
                              value={status}
                            >
                              {label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Paginación */}
              {!term && (
                <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
                  <Pagination
                    currentPage={currentPage}
                    totalPages={totalPages}
                    hasMore={hasMore}
                    hasPrevious={currentPage > 1}
                    onNextPage={handleNextPage}
                    onPreviousPage={handlePreviousPage}
                    itemsPerPage={PAGE_SIZE}
                    totalItems={totalCount}
                    isLoading={loading}
                  />
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}
