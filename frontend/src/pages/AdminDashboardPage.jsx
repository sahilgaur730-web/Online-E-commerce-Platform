import React, { useState, useEffect, useRef } from 'react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ConfirmModal } from '../components/ConfirmModal';
import { DEFAULT_PRODUCT_IMAGE_URL, handleImageError } from '../utils/imageFallback';
import { restoreFocusIfConnected, trapFocusInContainer } from '../utils/focusTrap';
import {
  ShieldCheck,
  Users,
  ShoppingBag,
  AlertTriangle,
  FileText,
  Eye,
  CheckSquare,
  Square,
  BarChart2,
  Calendar,
  X,
  Zap,
  Search,
  Trash2,
  Plus,
  Package,
} from 'lucide-react';

export function AdminDashboardPage({ onViewOrder }) {
  const { user, isAuthenticated, isAdmin, loginDemo } = useAuth();
  const toast = useToast();
  const [stats, setStats] = useState(null);
  const [salesReport, setSalesReport] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState('');
  const [analyticsTopLimit, setAnalyticsTopLimit] = useState(5);
  const [users, setUsers] = useState([]);
  const [orders, setOrders] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [lowStock, setLowStock] = useState([]);
  const [deals, setDeals] = useState([]);
  const [showCreateDealModal, setShowCreateDealModal] = useState(false);
  const [newDealForm, setNewDealForm] = useState({
    productId: '',
    dealPrice: '',
    originalPrice: '',
    discountPercentage: 20,
    stockLimit: 50,
    durationHours: 24,
  });
  const [creatingDeal, setCreatingDeal] = useState(false);

  // Sitewide Catalog Controls State
  const [catalogProducts, setCatalogProducts] = useState([]);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogLoading, setCatalogLoading] = useState(false);

  const [activeTab, setActiveTab] = useState('analytics'); // 'analytics', 'orders', 'users', 'inventory', 'audit', 'deals', 'catalog'
  const [loading, setLoading] = useState(true);

  // 6 Lifecycle States Filter: 'ALL', 'PENDING', 'CONFIRMED', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'RETURN_REFUND'
  const [orderStatusFilter, setOrderStatusFilter] = useState('ALL');

  // Batch Status Actions State
  const [selectedOrderIds, setSelectedOrderIds] = useState([]);
  const [batchTargetStatus, setBatchTargetStatus] = useState('CONFIRMED');
  const [batchProcessing, setBatchProcessing] = useState(false);

  // Item Inspection Drawer State
  const [inspectingOrder, setInspectingOrder] = useState(null);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const prevFocusRef = useRef(null);
  const analyticsTopLimitRef = useRef(analyticsTopLimit);
  const createDealModalRef = useRef(null);
  const createDealCloseBtnRef = useRef(null);
  const inspectDrawerRef = useRef(null);
  const inspectDrawerCloseBtnRef = useRef(null);

  useEffect(() => {
    analyticsTopLimitRef.current = analyticsTopLimit;
  }, [analyticsTopLimit]);

  const loadSalesSummary = React.useCallback(async (limit = 5) => {
    try {
      setAnalyticsLoading(true);
      setAnalyticsError('');
      const report = await api.getJdbcSalesSummary(limit);
      setSalesReport(report);
    } catch (err) {
      console.error('Failed to load JDBC sales summary:', err);
      setAnalyticsError(err.message || 'Failed to load JDBC sales analytics');
      setSalesReport(null);
    } finally {
      setAnalyticsLoading(false);
    }
  }, []);

  const handleChangeAnalyticsLimit = (limit) => {
    analyticsTopLimitRef.current = limit;
    setAnalyticsTopLimit(limit);
    loadSalesSummary(limit);
  };

  const loadAdminData = React.useCallback(async () => {
    if (!isAuthenticated || !isAdmin) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const [dash, userList, orderList, logs, lowStockItems, dealsList, catalogRes] = await Promise.all([
        api.getAdminDashboard(),
        api.getAdminUsers(),
        api.getAllOrders(0, 50),
        api.getAdminAuditLogs(),
        api.getAdminLowStock(15),
        api.getAdminDeals().catch(() => []),
        api.getAdminCatalog({ size: 50 }).catch(() => null),
      ]);
      setStats(dash);
      setUsers(userList || []);
      setOrders(orderList?.content || []);
      setAuditLogs(logs || []);
      setLowStock(lowStockItems || []);
      setDeals(dealsList || []);
      setCatalogProducts(catalogRes?.content || catalogRes || []);
      await loadSalesSummary(analyticsTopLimitRef.current);
    } catch (err) {
      console.error('Failed to load admin dashboard:', err);
      toast.error(err.message || 'Failed to load admin dashboard');
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, isAdmin, loadSalesSummary, toast]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const isInspectingOrder = Boolean(inspectingOrder);
  useEffect(() => {
    const anyModal = showCreateDealModal || isInspectingOrder;
    if (anyModal) {
      prevFocusRef.current = document.activeElement;
      const timer = setTimeout(() => {
        if (showCreateDealModal) {
          createDealCloseBtnRef.current?.focus();
        } else if (isInspectingOrder) {
          inspectDrawerCloseBtnRef.current?.focus();
        }
      }, 0);
      const handleKeyDown = (e) => {
        if (e.key === 'Escape') {
          setShowCreateDealModal(false);
          setInspectingOrder(null);
        } else if (e.key === 'Tab') {
          trapFocusInContainer(e, showCreateDealModal ? createDealModalRef.current : inspectDrawerRef.current);
        }
      };
      document.addEventListener('keydown', handleKeyDown);
      return () => {
        clearTimeout(timer);
        document.removeEventListener('keydown', handleKeyDown);
      };
    }
    restoreFocusIfConnected(prevFocusRef);
  }, [showCreateDealModal, isInspectingOrder]);

  // Filter orders across 6 lifecycle states
  const filteredOrders = orders.filter((o) => {
    if (orderStatusFilter === 'ALL') return true;
    if (orderStatusFilter === 'PENDING') return o.orderStatus === 'PLACED';
    if (orderStatusFilter === 'CONFIRMED') return o.orderStatus === 'CONFIRMED';
    if (orderStatusFilter === 'SHIPPED') return o.orderStatus === 'SHIPPED' || o.orderStatus === 'OUT_FOR_DELIVERY';
    if (orderStatusFilter === 'DELIVERED') return o.orderStatus === 'DELIVERED';
    if (orderStatusFilter === 'CANCELLED') return o.orderStatus === 'CANCELLED';
    if (orderStatusFilter === 'RETURN_REFUND') {
      return o.orderStatus === 'CANCELLED' && o.paymentStatus === 'REFUNDED';
    }
    return true;
  });

  // Batch selection handlers
  const handleSelectAll = () => {
    if (selectedOrderIds.length === filteredOrders.length) {
      setSelectedOrderIds([]);
    } else {
      setSelectedOrderIds(filteredOrders.map((o) => o.id));
    }
  };

  const handleToggleSelectOrder = (id) => {
    if (selectedOrderIds.includes(id)) {
      setSelectedOrderIds(selectedOrderIds.filter((item) => item !== id));
    } else {
      setSelectedOrderIds([...selectedOrderIds, id]);
    }
  };

  // Batch status update execution
  const handleExecuteBatchStatus = async () => {
    if (selectedOrderIds.length === 0) {
      toast.info('Please select at least one order for batch update.');
      return;
    }
    try {
      setBatchProcessing(true);
      let successCount = 0;
      const skippedOrders = [];

      for (const id of selectedOrderIds) {
        const order = orders.find((o) => o.id === id);
        const current = order ? order.orderStatus : null;

        // Verify valid state machine transitions according to OrderService rules
        let isValid = false;
        if (batchTargetStatus === 'CONFIRMED' && current === 'PLACED') isValid = true;
        else if (batchTargetStatus === 'SHIPPED' && current === 'CONFIRMED') isValid = true;
        else if (batchTargetStatus === 'OUT_FOR_DELIVERY' && current === 'SHIPPED') isValid = true;
        else if (batchTargetStatus === 'DELIVERED' && current === 'OUT_FOR_DELIVERY') isValid = true;
        else if (batchTargetStatus === 'CANCELLED' && (current === 'PLACED' || current === 'CONFIRMED')) isValid = true;

        if (!isValid) {
          skippedOrders.push(order?.orderNumber || `#${id} (${current || 'UNKNOWN'})`);
          continue;
        }

        try {
          await api.updateOrderStatus(id, batchTargetStatus, 'Batch status update applied by Admin');
          successCount++;
        } catch {
          skippedOrders.push(order?.orderNumber || `#${id} (${current || 'UNKNOWN'})`);
        }
      }

      let summary = `Batch Update Finished: ${successCount} order(s) transitioned to ${batchTargetStatus}.`;
      if (skippedOrders.length > 0) {
        summary += ` ${skippedOrders.length} order(s) bypassed due to invalid lifecycle transitions: ${skippedOrders.slice(0, 5).join(', ')}${skippedOrders.length > 5 ? '...' : ''}.`;
      }
      toast.success(summary);
      setSelectedOrderIds([]);
      await loadAdminData();
    } catch (err) {
      toast.error(err.message || 'Batch update encountered an issue');
    } finally {
      setBatchProcessing(false);
    }
  };

  // Single order status update from drawer
  const handleSingleStatusUpdate = async (orderId, newStatus) => {
    try {
      await api.updateOrderStatus(orderId, newStatus, 'Admin updated status');
      toast.success(`Order status updated to ${newStatus}`);
      await loadAdminData();
      if (inspectingOrder && inspectingOrder.id === orderId) {
        const updated = await api.getOrderById(orderId);
        setInspectingOrder(updated);
      }
    } catch (err) {
      toast.error(err.message || 'Failed to update order status');
    }
  };

  const handleChangeRole = async (userId, newRole) => {
    try {
      await api.updateUserRole(userId, newRole);
      loadAdminData();
      toast.success(`User role updated to ${newRole}`);
    } catch (err) {
      toast.error(err.message || 'Failed to update user role');
    }
  };

  const handleToggleActive = async (userId) => {
    try {
      await api.toggleUserActive(userId);
      loadAdminData();
      toast.success('User status updated');
    } catch (err) {
      toast.error(err.message || 'Failed to toggle active status');
    }
  };

  const handleRestock = (productId, current) => {
    setConfirmDialog({
      title: 'Update Inventory Stock',
      message: `Enter new stock quantity for this product (current: ${current} units).`,
      mode: 'prompt',
      inputType: 'number',
      min: 0,
      inputLabel: 'New Stock Quantity',
      initialValue: String(current + 25),
      confirmLabel: 'Update Stock',
      onConfirm: async (parsedQty) => {
        setConfirmDialog(null);
        try {
          await api.updateAdminProductStock(productId, parsedQty);
          loadAdminData();
          toast.success(`Stock updated to ${parsedQty} units`);
        } catch (err) {
          toast.error(err.message || 'Failed to update stock');
        }
      },
    });
  };

  const handleToggleDeal = async (id) => {
    try {
      await api.toggleAdminDeal(id);
      loadAdminData();
      toast.success('Deal status updated');
    } catch (err) {
      toast.error(err.message || 'Failed to toggle deal status');
    }
  };

  const handleDeleteDeal = (id) => {
    setConfirmDialog({
      title: 'Delete Flash Deal',
      message: 'Are you sure you want to delete this flash deal campaign?',
      mode: 'confirm',
      variant: 'danger',
      confirmLabel: 'Delete Deal',
      onConfirm: async () => {
        setConfirmDialog(null);
        try {
          await api.deleteAdminDeal(id);
          loadAdminData();
          toast.info('Flash deal deleted');
        } catch (err) {
          toast.error(err.message || 'Failed to delete deal');
        }
      },
    });
  };

  const handleCreateDeal = async (e) => {
    e.preventDefault();
    if (!newDealForm.productId) {
      toast.error('Please select a product');
      return;
    }
    try {
      setCreatingDeal(true);
      const now = new Date();
      const endTime = new Date(now.getTime() + (Number(newDealForm.durationHours) || 24) * 3600000);
      const payload = {
        productId: Number(newDealForm.productId),
        dealPrice: Number(newDealForm.dealPrice),
        originalPrice: newDealForm.originalPrice ? Number(newDealForm.originalPrice) : Number(newDealForm.dealPrice),
        discountPercentage: Number(newDealForm.discountPercentage) || 0,
        stockLimit: Number(newDealForm.stockLimit) || 50,
        startTime: now.toISOString(),
        endTime: endTime.toISOString(),
      };
      await api.createAdminDeal(payload);
      setShowCreateDealModal(false);
      loadAdminData();
      toast.success('Flash deal created successfully!');
    } catch (err) {
      toast.error(err.message || 'Failed to create flash deal');
    } finally {
      setCreatingDeal(false);
    }
  };

  const handleCatalogSearch = async (e) => {
    if (e) e.preventDefault();
    try {
      setCatalogLoading(true);
      const res = await api.getAdminCatalog({ keyword: catalogSearch, size: 50 });
      setCatalogProducts(res?.content || res || []);
    } catch (err) {
      toast.error(err.message || 'Failed to search catalog');
    } finally {
      setCatalogLoading(false);
    }
  };

  const handleToggleCatalogFlag = async (productId, flagName, currentValue) => {
    try {
      await api.updateAdminCatalogFlags(productId, { [flagName]: !currentValue });
      loadAdminData();
      toast.success('Product flag updated');
    } catch (err) {
      toast.error(err.message || 'Failed to update product flag');
    }
  };

  const handleDeleteCatalogProduct = (productId) => {
    setConfirmDialog({
      title: 'Remove Catalog Product',
      message: 'Are you sure you want to remove this product from the platform catalog?',
      mode: 'confirm',
      variant: 'danger',
      confirmLabel: 'Remove Product',
      onConfirm: async () => {
        setConfirmDialog(null);
        try {
          await api.deleteAdminCatalogProduct(productId);
          loadAdminData();
          toast.info('Product removed from catalog');
        } catch (err) {
          toast.error(err.message || 'Failed to delete product');
        }
      },
    });
  };

  const categoryBreakdown = salesReport?.categoryBreakdown || [];
  const topSellingProducts = salesReport?.topSellingProducts || [];
  const maxCategoryRevenue = Math.max(
    1,
    ...categoryBreakdown.map((c) => Number(c.totalRevenue || 0))
  );
  const maxProductUnits = Math.max(
    1,
    ...topSellingProducts.map((p) => Number(p.unitsSold || 0))
  );

  if (!isAuthenticated) {
    return (
      <div className="max-w-xl mx-auto my-12 p-8 bg-white rounded-xl shadow-md border border-gray-200 text-center">
        <ShieldCheck className="w-16 h-16 text-sk-navy mx-auto mb-4" />
        <h2 className="text-xl font-bold text-gray-900 mb-2">Admin Portal Authentication Required</h2>
        <p className="text-xs text-gray-600 mb-6 leading-relaxed">
          Access to centralized telemetry, sitewide catalog controls, and deal management requires administrative credentials.
        </p>
        {import.meta.env.DEV ? (
          <button
            type="button"
            onClick={() => loginDemo('ADMIN')}
            className="px-6 py-2.5 bg-sk-navy hover:bg-sk-navy-dark text-white font-bold rounded-md shadow-xs transition cursor-pointer text-xs uppercase tracking-wide"
          >
            Sign in as Demo Admin (Dev Only)
          </button>
        ) : (
          <p className="text-xs text-sk-muted font-medium">Please sign in with your administrator credentials using the Login button in the top navigation.</p>
        )}
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="max-w-xl mx-auto my-12 p-8 bg-white rounded-xl shadow-md border border-gray-200 text-center">
        <AlertTriangle className="w-16 h-16 text-amber-700 mx-auto mb-4" />
        <h2 className="text-xl font-bold text-gray-900 mb-2">Access Denied: Administrator Privileges Required</h2>
        <p className="text-xs text-gray-600 mb-2">
          Your current account (<span className="font-semibold text-gray-800">{user?.email}</span>) is assigned role <span className="font-bold text-sk-navy">{user?.role}</span>.
        </p>
        <p className="text-[11px] text-sk-muted mb-6">
          Only administrators have authority to access the operations hub and execute platform-wide actions.
        </p>
        {import.meta.env.DEV ? (
          <button
            type="button"
            onClick={() => loginDemo('ADMIN')}
            className="px-6 py-2.5 bg-sk-navy hover:bg-sk-navy-dark text-white font-bold rounded-md shadow-xs transition cursor-pointer text-xs uppercase tracking-wide"
          >
            Switch to Admin Account (Dev Only)
          </button>
        ) : (
          <p className="text-xs text-sk-muted font-medium">Please sign out and sign in with an authorized administrator account.</p>
        )}
      </div>
    );
  }

  if (loading) {
    return (
      <div className="w-full max-w-[1280px] mx-auto px-3 md:px-6 py-16 text-center">
        <div className="inline-block w-8 h-8 border-4 border-sk-navy border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-sk-muted mt-2 font-semibold">
          Loading ShopKart Central Operations & Telemetry...
        </p>
      </div>
    );
  }

  return (
    <div className="w-full max-w-[1280px] mx-auto px-3 md:px-6 py-6 space-y-6">
      {/* Admin Header */}
      <div className="bg-white rounded-xs p-5 shadow-xs border border-gray-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-12 h-12 bg-sk-navy text-white rounded-xs flex items-center justify-center shadow-xs shrink-0">
            <ShieldCheck className="w-7 h-7" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-gray-900 tracking-tight flex flex-wrap items-center gap-2">
              <span>ShopKart Central Administration</span>
              <span className="text-[10px] bg-green-100 text-sk-green px-2 py-0.5 rounded font-black uppercase">
                Live Node
              </span>
            </h1>
            <p className="text-xs text-sk-muted">
              Operations Hub • 6-State Lifecycle Management • JDBC Analytics Engine • Audit Trails
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadAdminData}
            className="text-xs font-bold bg-gray-100 hover:bg-gray-200 text-gray-700 px-3 py-2 rounded-xs transition cursor-pointer"
          >
            Refresh Telemetry
          </button>
        </div>
      </div>

      {/* KPI Stats Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
        <div className="bg-white rounded-xs p-3.5 border border-gray-200 shadow-xs">
          <span className="text-[11px] font-semibold text-sk-muted block">Total Users</span>
          <span className="text-xl font-black text-gray-900 mt-1 block">{stats?.totalUsers || 0}</span>
          <span className="text-[10px] text-blue-700 font-semibold">{stats?.totalSellers || 0} Sellers</span>
        </div>

        <div className="bg-white rounded-xs p-3.5 border border-gray-200 shadow-xs">
          <span className="text-[11px] font-semibold text-sk-muted block">Catalog Listings</span>
          <span className="text-xl font-black text-gray-900 mt-1 block">{stats?.totalProducts || 0}</span>
          <span className="text-[10px] text-sk-green font-semibold">Active Products</span>
        </div>

        <div className="bg-white rounded-xs p-3.5 border border-gray-200 shadow-xs">
          <span className="text-[11px] font-semibold text-sk-muted block">Total Orders</span>
          <span className="text-xl font-black text-gray-900 mt-1 block">{stats?.totalOrders || 0}</span>
          <span className="text-[10px] text-amber-700 font-semibold">{stats?.pendingOrders || 0} In-Flight</span>
        </div>

        <div className="bg-white rounded-xs p-3.5 border border-gray-200 shadow-xs">
          <span className="text-[11px] font-semibold text-sk-muted block">Platform GMV</span>
          <span className="text-xl font-black text-gray-900 mt-1 block">
            ₹{stats?.totalRevenue?.toLocaleString('en-IN') || 0}
          </span>
          <span className="text-[10px] text-sk-green font-semibold">Processed Sales</span>
        </div>

        <div className="bg-white rounded-xs p-3.5 border border-gray-200 shadow-xs">
          <span className="text-[11px] font-semibold text-sk-muted block">Delivered Orders</span>
          <span className="text-xl font-black text-sk-green mt-1 block">{stats?.deliveredOrders || 0}</span>
          <span className="text-[10px] text-sk-muted font-semibold">100% Fulfilled</span>
        </div>

        <div className="bg-white rounded-xs p-3.5 border border-gray-200 shadow-xs">
          <span className="text-[11px] font-semibold text-sk-muted block">Low Stock Alerts</span>
          <span className="text-xl font-black text-red-700 mt-1 block">{stats?.lowStockCount || 0}</span>
          <span className="text-[10px] text-red-700 font-semibold">&lt; 15 Units</span>
        </div>
      </div>

      {/* Admin Navigation Tabs */}
      <div className="flex border-b border-gray-200 gap-6 text-xs font-bold uppercase tracking-wider overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('analytics')}
          className={`pb-3 cursor-pointer transition shrink-0 flex items-center gap-1.5 ${
            activeTab === 'analytics'
              ? 'text-sk-navy border-b-2 border-sk-navy'
              : 'text-sk-muted hover:text-gray-900'
          }`}
        >
          <BarChart2 className="w-4 h-4" />
          <span>Analytics & Telemetry</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('orders')}
          className={`pb-3 cursor-pointer transition shrink-0 flex items-center gap-1.5 ${
            activeTab === 'orders'
              ? 'text-sk-navy border-b-2 border-sk-navy'
              : 'text-sk-muted hover:text-gray-900'
          }`}
        >
          <ShoppingBag className="w-4 h-4" />
          <span>Order Operations ({orders.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('users')}
          className={`pb-3 cursor-pointer transition shrink-0 flex items-center gap-1.5 ${
            activeTab === 'users'
              ? 'text-sk-navy border-b-2 border-sk-navy'
              : 'text-sk-muted hover:text-gray-900'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>User Permissions ({users.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('inventory')}
          className={`pb-3 cursor-pointer transition shrink-0 flex items-center gap-1.5 ${
            activeTab === 'inventory'
              ? 'text-sk-navy border-b-2 border-sk-navy'
              : 'text-sk-muted hover:text-gray-900'
          }`}
        >
          <AlertTriangle className="w-4 h-4" />
          <span>Inventory Alerts ({lowStock.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('audit')}
          className={`pb-3 cursor-pointer transition shrink-0 flex items-center gap-1.5 ${
            activeTab === 'audit'
              ? 'text-sk-navy border-b-2 border-sk-navy'
              : 'text-sk-muted hover:text-gray-900'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>Audit Logs ({auditLogs.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('deals')}
          className={`pb-3 cursor-pointer transition shrink-0 flex items-center gap-1.5 ${
            activeTab === 'deals'
              ? 'text-amber-700 border-b-2 border-amber-700 font-bold'
              : 'text-sk-muted hover:text-amber-700'
          }`}
        >
          <Zap className="w-4 h-4 text-amber-600" />
          <span>Deal Management ({deals.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('catalog')}
          className={`pb-3 cursor-pointer transition shrink-0 flex items-center gap-1.5 ${
            activeTab === 'catalog'
              ? 'text-sk-navy border-b-2 border-sk-navy font-bold'
              : 'text-sk-muted hover:text-gray-900'
          }`}
        >
          <Package className="w-4 h-4 text-sk-navy" />
          <span>Catalog Controls ({catalogProducts.length})</span>
        </button>
      </div>

      {/* ======================================================== */}
      {/* TAB 1: REAL JDBC ANALYTICS & TELEMETRY ENGINE            */}
      {/* ======================================================== */}
      {activeTab === 'analytics' && (
        <div className="space-y-6">
          {/* Sampling Limit Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 rounded-xs border border-gray-200">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-sk-navy shrink-0" />
              <span className="text-xs font-bold text-gray-800">
                JDBC Sales Summary (Live Database Query)
              </span>
              {salesReport?.queryExecutionTimeMs != null && (
                <span className="text-[10px] font-mono bg-blue-50 text-sk-navy px-2 py-0.5 rounded font-bold">
                  {salesReport.queryExecutionTimeMs}ms
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {[5, 10, 20].map((limit) => (
                <button
                  type="button"
                  key={limit}
                  onClick={() => handleChangeAnalyticsLimit(limit)}
                  className={`text-xs px-3 py-1 rounded-xs font-bold transition cursor-pointer ${
                    analyticsTopLimit === limit
                      ? 'bg-sk-navy text-white shadow-xs'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  Top {limit} Products
                </button>
              ))}
            </div>
          </div>

          {analyticsError && (
            <div role="alert" className="bg-rose-50 border border-rose-200 rounded-xs p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-800">
              <span>{analyticsError}</span>
              <button
                type="button"
                onClick={() => loadSalesSummary(analyticsTopLimit)}
                className="bg-sk-navy hover:bg-sk-navy-dark text-white font-bold px-3 py-1.5 rounded-xs cursor-pointer"
              >
                Retry Report
              </button>
            </div>
          )}

          {analyticsLoading ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-24 bg-gray-100 animate-pulse rounded-xs" />
              ))}
            </div>
          ) : analyticsError ? null : (
            <>
              {/* Summary Metrics from GET /api/admin/reports/jdbc-sales-summary */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white p-4 rounded-xs border border-gray-200 shadow-xs">
                  <span className="text-[11px] font-bold text-sk-muted uppercase">Active Non-Cancelled Orders</span>
                  <div className="text-2xl font-black text-sk-navy mt-1">
                    {(salesReport?.totalOrders ?? 0).toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="bg-white p-4 rounded-xs border border-gray-200 shadow-xs">
                  <span className="text-[11px] font-bold text-sk-muted uppercase">Net Sales Revenue</span>
                  <div className="text-2xl font-black text-sk-green mt-1">
                    ₹{Number(salesReport?.totalRevenue ?? 0).toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="bg-white p-4 rounded-xs border border-gray-200 shadow-xs">
                  <span className="text-[11px] font-bold text-sk-muted uppercase">Average Order Value</span>
                  <div className="text-2xl font-black text-gray-900 mt-1">
                    ₹{Number(salesReport?.averageOrderValue ?? 0).toLocaleString('en-IN')}
                  </div>
                </div>
              </div>

              {/* Row 2: Category Breakdown & Top Selling Products */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Category Revenue Breakdown */}
                <div className="bg-white p-5 rounded-xs border border-gray-200 shadow-xs space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wide">
                        Category Sales Breakdown
                      </h3>
                      <p className="text-xs text-sk-muted">Live SQL revenue & units sold by category</p>
                    </div>
                  </div>

                  {categoryBreakdown.length === 0 ? (
                    <div className="py-10 text-center text-xs text-sk-muted">
                      No non-cancelled category sales recorded yet.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {categoryBreakdown.map((cat) => {
                        const rev = Number(cat.totalRevenue || 0);
                        const pct = Math.max(4, Math.round((rev / maxCategoryRevenue) * 100));
                        return (
                          <div key={cat.categoryId ?? cat.categoryName} className="space-y-1">
                            <div className="flex justify-between text-xs font-bold text-gray-800 gap-2">
                              <span className="truncate">{cat.categoryName}</span>
                              <span className="text-sk-navy shrink-0">
                                ₹{rev.toLocaleString('en-IN')}
                              </span>
                            </div>
                            <div className="w-full h-2.5 bg-gray-100 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-sk-navy rounded-full"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <div className="flex justify-between text-[10px] text-sk-muted">
                              <span>{cat.unitsSold} units sold</span>
                              <span>{pct}% of top category</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Top Selling Products */}
                <div className="bg-white p-5 rounded-xs border border-gray-200 shadow-xs space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wide">
                        Top Selling Products
                      </h3>
                      <p className="text-xs text-sk-muted">Ranked by units sold & revenue contribution</p>
                    </div>
                  </div>

                  {topSellingProducts.length === 0 ? (
                    <div className="py-10 text-center text-xs text-sk-muted">
                      No completed product sales recorded yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-gray-100 text-xs">
                      {topSellingProducts.map((prod, idx) => {
                        const units = Number(prod.unitsSold || 0);
                        const barPct = Math.max(4, Math.round((units / maxProductUnits) * 100));
                        return (
                          <div key={prod.productId ?? idx} className="py-2.5 space-y-1.5">
                            <div className="flex items-center justify-between gap-3">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="w-5 h-5 rounded-full bg-blue-50 text-sk-navy font-black flex items-center justify-center text-[10px] shrink-0">
                                  {idx + 1}
                                </span>
                                <div className="min-w-0">
                                  <p className="font-bold text-gray-900 truncate">{prod.productName}</p>
                                  <p className="text-[10px] text-sk-muted">
                                    {units} Units Sold
                                  </p>
                                </div>
                              </div>
                              <span className="font-black text-gray-900 text-xs shrink-0">
                                ₹{Number(prod.totalRevenue || 0).toLocaleString('en-IN')}
                              </span>
                            </div>
                            <div className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-sk-orange rounded-full"
                                style={{ width: `${barPct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 2: ORDER OPERATIONS (Agent 08: 6 Lifecycle States)   */}
      {/* ======================================================== */}
      {activeTab === 'orders' && (
        <div className="space-y-4">
          {/* 6 Lifecycle States Filter Buttons */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {[
              { id: 'ALL', label: 'All Orders' },
              { id: 'PENDING', label: 'Pending / Ordered' },
              { id: 'CONFIRMED', label: 'Confirmed / Packed' },
              { id: 'SHIPPED', label: 'Shipped / In Transit' },
              { id: 'DELIVERED', label: 'Delivered' },
              { id: 'CANCELLED', label: 'Cancelled' },
              { id: 'RETURN_REFUND', label: 'Return / Refund' },
            ].map((st) => (
              <button
                type="button"
                key={st.id}
                onClick={() => {
                  setOrderStatusFilter(st.id);
                  setSelectedOrderIds([]);
                }}
                className={`text-xs px-3.5 py-1.5 rounded-xs font-bold whitespace-nowrap transition cursor-pointer ${
                  orderStatusFilter === st.id
                    ? 'bg-sk-navy text-white shadow-xs'
                    : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-50'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          {/* Batch Status Actions Bar */}
          {selectedOrderIds.length > 0 && (
            <div className="bg-blue-50 border border-blue-200 rounded-xs p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="font-bold text-sk-navy">
                {selectedOrderIds.length} Orders Selected for Batch Action
              </span>

              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="admin-batch-status" className="text-gray-600 font-semibold">Change Status To:</label>
                <select
                  id="admin-batch-status"
                  value={batchTargetStatus}
                  onChange={(e) => setBatchTargetStatus(e.target.value)}
                  className="bg-white border border-gray-300 rounded p-1 text-xs font-bold text-gray-800"
                >
                  <option value="CONFIRMED">CONFIRMED (Packed)</option>
                  <option value="SHIPPED">SHIPPED</option>
                  <option value="OUT_FOR_DELIVERY">OUT FOR DELIVERY</option>
                  <option value="DELIVERED">DELIVERED</option>
                  <option value="CANCELLED">CANCELLED</option>
                </select>

                <button
                  type="button"
                  onClick={handleExecuteBatchStatus}
                  disabled={batchProcessing}
                  className="bg-sk-navy hover:bg-sk-navy-dark text-white font-bold text-xs px-4 py-1.5 rounded-xs shadow-xs cursor-pointer disabled:opacity-60"
                >
                  {batchProcessing ? 'Executing...' : 'Apply Status to Selected'}
                </button>
              </div>
            </div>
          )}

          {/* Orders Table */}
          <div className="bg-white rounded-xs border border-gray-200 shadow-xs overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50 text-gray-600 uppercase font-semibold border-b border-gray-200">
                <tr>
                  <th className="p-3 w-8">
                    <button
                      type="button"
                      onClick={handleSelectAll}
                      aria-label="Select all orders"
                      className="cursor-pointer"
                    >
                      {selectedOrderIds.length === filteredOrders.length && filteredOrders.length > 0 ? (
                        <CheckSquare className="w-4 h-4 text-sk-navy" />
                      ) : (
                        <Square className="w-4 h-4 text-sk-muted" />
                      )}
                    </button>
                  </th>
                  <th className="p-3">Order Number</th>
                  <th className="p-3">Buyer</th>
                  <th className="p-3">Amount</th>
                  <th className="p-3">Payment</th>
                  <th className="p-3">Lifecycle State</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredOrders.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-sk-muted font-semibold">
                      No orders match the selected lifecycle filter.
                    </td>
                  </tr>
                ) : (
                  filteredOrders.map((o) => (
                    <tr key={o.id} className="hover:bg-gray-50 transition">
                      <td className="p-3">
                        <button
                          type="button"
                          onClick={() => handleToggleSelectOrder(o.id)}
                          aria-label={`Select order ${o.orderNumber}`}
                          className="cursor-pointer"
                        >
                          {selectedOrderIds.includes(o.id) ? (
                            <CheckSquare className="w-4 h-4 text-sk-navy" />
                          ) : (
                            <Square className="w-4 h-4 text-sk-muted" />
                          )}
                        </button>
                      </td>
                      <td className="p-3 font-mono font-bold text-gray-900">{o.orderNumber}</td>
                      <td className="p-3">
                        <p className="font-semibold text-gray-800">{o.buyerName}</p>
                        <span className="text-[10px] text-sk-muted">{o.buyerEmail}</span>
                      </td>
                      <td className="p-3 font-bold text-gray-900">
                        ₹{o.finalAmount?.toLocaleString('en-IN')}
                      </td>
                      <td className="p-3">
                        <span className="font-semibold text-gray-700">{o.paymentMethod}</span> (
                        {o.paymentStatus})
                      </td>
                      <td className="p-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            o.orderStatus === 'DELIVERED'
                              ? 'bg-green-100 text-sk-green'
                              : o.orderStatus === 'CANCELLED'
                              ? 'bg-red-100 text-red-700'
                              : 'bg-blue-100 text-sk-navy'
                          }`}
                        >
                          {o.orderStatus}
                        </span>
                      </td>
                      <td className="p-3 text-right flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setInspectingOrder(o)}
                          className="bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold text-[11px] px-2.5 py-1 rounded cursor-pointer flex items-center gap-1"
                        >
                          <Eye className="w-3.5 h-3.5" /> Inspect
                        </button>
                        <button
                          type="button"
                          onClick={() => onViewOrder && onViewOrder(o.id)}
                          className="text-xs font-bold text-sk-navy hover:underline cursor-pointer"
                        >
                          Tracking
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 3: USER ROLES & ACCESS                               */}
      {/* ======================================================== */}
      {activeTab === 'users' && (
        <div className="bg-white rounded-xs border border-gray-200 shadow-xs overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-gray-50 text-gray-600 uppercase font-semibold border-b border-gray-200">
              <tr>
                <th className="p-3">User Details</th>
                <th className="p-3">Role</th>
                <th className="p-3">Store / Brand</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-gray-50 transition">
                  <td className="p-3">
                    <p className="font-bold text-gray-900">{u.name}</p>
                    <p className="text-gray-500 text-[11px]">{u.email}</p>
                  </td>
                  <td className="p-3">
                    <select
                      aria-label={`Role for ${u.name}`}
                      value={u.role}
                      onChange={(e) => handleChangeRole(u.id, e.target.value)}
                      className="text-xs p-1 bg-white border border-gray-300 rounded font-semibold text-gray-800"
                    >
                      <option value="BUYER">BUYER</option>
                      <option value="SELLER">SELLER</option>
                      <option value="ADMIN">ADMIN</option>
                    </select>
                  </td>
                  <td className="p-3 text-gray-600 font-medium">{u.storeName || '—'}</td>
                  <td className="p-3">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        u.active ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
                      }`}
                    >
                      {u.active ? 'Active' : 'Deactivated'}
                    </span>
                  </td>
                  <td className="p-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleActive(u.id)}
                      className="text-xs font-bold text-blue-700 hover:underline cursor-pointer"
                    >
                      {u.active ? 'Deactivate' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 4: INVENTORY WARNINGS                                */}
      {/* ======================================================== */}
      {activeTab === 'inventory' && (
        <div className="bg-white rounded-xs border border-gray-200 shadow-xs overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-gray-50 text-gray-600 uppercase font-semibold border-b border-gray-200">
              <tr>
                <th className="p-3">Product</th>
                <th className="p-3">Brand</th>
                <th className="p-3">Current Stock</th>
                <th className="p-3">Price</th>
                <th className="p-3 text-right">Quick Restock</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {lowStock.map((p) => (
                <tr key={p.id} className="hover:bg-gray-50 transition">
                  <td className="p-3 font-bold text-gray-900">{p.title}</td>
                  <td className="p-3 text-gray-600">{p.brand}</td>
                  <td className="p-3">
                    <span className="font-black text-red-600 bg-red-50 px-2 py-0.5 rounded border border-red-200">
                      {p.stock} units
                    </span>
                  </td>
                  <td className="p-3 font-bold text-gray-900">₹{p.price?.toLocaleString('en-IN')}</td>
                  <td className="p-3 text-right">
                    <button
                      type="button"
                      onClick={() => handleRestock(p.id, p.stock)}
                      className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-3 py-1 rounded cursor-pointer"
                    >
                      Restock +25
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 5: AUDIT LOGS                                        */}
      {/* ======================================================== */}
      {activeTab === 'audit' && (
        <div className="bg-white rounded-xs border border-gray-200 shadow-xs overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-gray-50 text-gray-600 uppercase font-semibold border-b border-gray-200">
              <tr>
                <th className="p-3">Timestamp</th>
                <th className="p-3">Action</th>
                <th className="p-3">Performed By</th>
                <th className="p-3">Entity</th>
                <th className="p-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {auditLogs.map((log) => (
                <tr key={log.id} className="hover:bg-gray-50 transition">
                  <td className="p-3 text-gray-500 font-mono text-[11px] whitespace-nowrap">
                    {new Date(log.timestamp).toLocaleString('en-IN')}
                  </td>
                  <td className="p-3">
                    <span className="font-bold text-gray-900 bg-gray-100 px-2 py-0.5 rounded text-[10px]">
                      {log.action}
                    </span>
                  </td>
                  <td className="p-3 text-gray-700 font-medium">{log.performedBy}</td>
                  <td className="p-3 text-gray-500 font-semibold">
                    {log.entityType} #{log.entityId}
                  </td>
                  <td className="p-3 text-gray-800 max-w-md truncate">{log.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 6: FLASH DEAL MANAGEMENT                             */}
      {/* ======================================================== */}
      {activeTab === 'deals' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xs border border-gray-200 p-4 shadow-xs flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div>
              <h3 className="font-extrabold text-base text-gray-900 flex items-center gap-2">
                <Zap className="w-5 h-5 text-amber-700 fill-current" /> Flash Deals & Promotion Scheduling
              </h3>
              <p className="text-xs text-gray-500">
                Server-synchronized UTC countdown campaigns across the global marketplace.
              </p>
            </div>
              <button
                type="button"
                onClick={() => {
                  if (catalogProducts.length > 0) {
                    setNewDealForm((prev) => ({
                      ...prev,
                      productId: catalogProducts[0].id,
                      dealPrice: catalogProducts[0].price,
                      originalPrice: catalogProducts[0].originalPrice || catalogProducts[0].price,
                    }));
                  }
                  setShowCreateDealModal(true);
                }}
                className="bg-sk-navy hover:bg-sk-navy-dark text-white font-bold text-xs px-4 py-2 rounded-xs flex items-center gap-1.5 shadow-xs cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Schedule New Deal
              </button>
          </div>

          <div className="bg-white rounded-xs border border-gray-200 shadow-xs overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50 text-gray-600 font-bold border-b border-gray-200 uppercase text-[10px]">
                <tr>
                  <th className="p-3">Deal ID</th>
                  <th className="p-3">Product</th>
                  <th className="p-3">Deal Price</th>
                  <th className="p-3">Discount</th>
                  <th className="p-3">Stock Limit</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">End Time (UTC)</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {deals.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-12 text-center text-sk-muted font-medium">
                      No active flash deals scheduled. Click &apos;Schedule New Deal&apos; to launch one.
                    </td>
                  </tr>
                ) : (
                  deals.map((d) => (
                    <tr key={d.id} className="hover:bg-gray-50 transition">
                      <td className="p-3 font-mono font-bold text-sk-navy">#{d.id}</td>
                      <td className="p-3">
                        <div className="flex items-center gap-2.5">
                          <img
                            src={d.primaryImage || DEFAULT_PRODUCT_IMAGE_URL}
                            alt=""
                            onError={(e) =>
                              handleImageError(e, {
                                fallbackUrl: DEFAULT_PRODUCT_IMAGE_URL,
                                label: d.productBrand || d.productTitle || 'Deal',
                              })
                            }
                            className="w-9 h-9 object-contain rounded border border-gray-200 bg-white p-0.5 shrink-0"
                          />
                          <div>
                            <p className="font-bold text-gray-900 line-clamp-1 max-w-xs">{d.productTitle}</p>
                            <span className="text-[10px] text-sk-muted capitalize">{d.productBrand} • {d.categoryName}</span>
                          </div>
                        </div>
                      </td>
                      <td className="p-3 font-black text-gray-900">₹{d.dealPrice?.toLocaleString('en-IN')}</td>
                      <td className="p-3 font-bold text-sk-green">{d.discountPercentage}% OFF</td>
                      <td className="p-3 font-semibold text-gray-700">{d.remainingStock ?? d.stockLimit} units left</td>
                      <td className="p-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            d.expired
                              ? 'bg-rose-100 text-rose-800'
                              : d.active
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {d.expired ? 'EXPIRED' : d.active ? 'ACTIVE' : 'PAUSED'}
                        </span>
                      </td>
                      <td className="p-3 font-mono text-[11px] text-gray-600">
                        {d.endTime ? new Date(d.endTime).toUTCString() : '—'}
                      </td>
                      <td className="p-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleToggleDeal(d.id)}
                            className="text-xs font-bold text-sk-navy hover:underline px-2 py-1 cursor-pointer"
                          >
                            {d.active ? 'Pause' : 'Activate'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteDeal(d.id)}
                            className="text-rose-700 hover:text-rose-800 p-1 rounded hover:bg-rose-50 cursor-pointer"
                            title="Delete Deal"
                            aria-label={`Delete flash deal ${d.id}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 7: SITEWIDE CATALOG CONTROLS                         */}
      {/* ======================================================== */}
      {activeTab === 'catalog' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xs border border-gray-200 p-4 shadow-xs flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div>
              <h3 className="font-extrabold text-base text-gray-900 flex items-center gap-2">
                <Package className="w-5 h-5 text-sk-navy" /> Sitewide Product Catalog Moderation
              </h3>
              <p className="text-xs text-sk-muted">
                Audit, toggle promotions, inspect stock, and remove violation listings across all marketplace vendors.
              </p>
            </div>
            <form onSubmit={handleCatalogSearch} className="flex items-center gap-2 w-full sm:w-auto">
              <label htmlFor="admin-catalog-search" className="sr-only">Search catalog products</label>
              <input
                id="admin-catalog-search"
                type="text"
                placeholder="Search catalog products..."
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                className="p-2 border border-gray-300 rounded-xs text-xs focus:outline-none focus:border-sk-navy w-full sm:w-64"
              />
              <button
                type="submit"
                aria-label="Search catalog"
                className="bg-sk-navy hover:bg-sk-navy-dark text-white px-3 py-2 rounded-xs text-xs font-bold transition cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>

          <div className="bg-white rounded-xs border border-gray-200 shadow-xs overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50 text-gray-600 font-bold border-b border-gray-200 uppercase text-[10px]">
                <tr>
                  <th className="p-3">Product</th>
                  <th className="p-3">Category</th>
                  <th className="p-3">Price</th>
                  <th className="p-3">Stock</th>
                  <th className="p-3">Seller</th>
                  <th className="p-3">Badges & Flags</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {catalogLoading ? (
                  <tr>
                    <td colSpan={7} className="p-12 text-center text-sk-muted">Loading catalog...</td>
                  </tr>
                ) : catalogProducts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-12 text-center text-sk-muted">No products found matching query.</td>
                  </tr>
                ) : (
                  catalogProducts.map((p) => (
                    <tr key={p.id} className="hover:bg-gray-50 transition">
                      <td className="p-3">
                        <div className="flex items-center gap-2.5">
                          <img
                            src={p.primaryImage || DEFAULT_PRODUCT_IMAGE_URL}
                            alt=""
                            onError={(e) =>
                              handleImageError(e, {
                                fallbackUrl: DEFAULT_PRODUCT_IMAGE_URL,
                                label: p.brand || p.title || 'Product',
                              })
                            }
                            className="w-9 h-9 object-contain rounded border border-gray-200 bg-white p-0.5 shrink-0"
                          />
                          <div>
                            <p className="font-bold text-gray-900 line-clamp-1 max-w-xs">{p.title}</p>
                            <span className="text-[10px] text-sk-muted capitalize">{p.brand}</span>
                          </div>
                        </div>
                      </td>
                      <td className="p-3 text-gray-600 font-medium">{p.categoryName}</td>
                      <td className="p-3 font-bold text-gray-900">₹{p.price?.toLocaleString('en-IN')}</td>
                      <td className="p-3 font-semibold text-gray-800">{p.stock} units</td>
                      <td className="p-3 text-sk-muted font-medium">{p.sellerName || 'Marketplace Seller'}</td>
                      <td className="p-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => handleToggleCatalogFlag(p.id, 'featured', p.featured)}
                            className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer transition ${
                              p.featured ? 'bg-blue-100 text-blue-800 border border-blue-300' : 'bg-gray-100 text-gray-600'
                            }`}
                            title="Toggle Featured"
                          >
                            Featured
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleCatalogFlag(p.id, 'dealOfTheDay', p.dealOfTheDay)}
                            className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer transition ${
                              p.dealOfTheDay ? 'bg-amber-100 text-amber-800 border border-amber-300' : 'bg-gray-100 text-gray-600'
                            }`}
                            title="Toggle Flash Deal"
                          >
                            Deal
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleCatalogFlag(p.id, 'topOffer', p.topOffer)}
                            className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer transition ${
                              p.topOffer ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' : 'bg-gray-100 text-gray-600'
                            }`}
                            title="Toggle Top Offer"
                          >
                            Top Offer
                          </button>
                        </div>
                      </td>
                      <td className="p-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteCatalogProduct(p.id)}
                          className="text-rose-700 hover:text-rose-800 p-1.5 rounded hover:bg-rose-50 cursor-pointer"
                          title="Remove from Catalog"
                          aria-label={`Remove ${p.title} from catalog`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Schedule Flash Deal Modal */}
      {showCreateDealModal && (
        <div
          ref={createDealModalRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-schedule-deal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCreateDealModal(false);
          }}
        >
          <div className="bg-white rounded-xl shadow-2xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center pb-3 border-b border-gray-200">
              <h3 id="admin-schedule-deal-title" className="font-extrabold text-base text-gray-900 tracking-tight flex items-center gap-2">
                <Zap className="w-4 h-4 text-amber-600 fill-current" /> Schedule Flash Deal
              </h3>
              <button
                ref={createDealCloseBtnRef}
                type="button"
                onClick={() => setShowCreateDealModal(false)}
                aria-label="Close schedule flash deal modal"
                className="text-sk-muted hover:text-gray-800 p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateDeal} className="space-y-4 text-xs">
              <div>
                <label htmlFor="admin-deal-product" className="block font-bold text-gray-700 mb-1">Select Product</label>
                <select
                  id="admin-deal-product"
                  required
                  value={newDealForm.productId}
                  onChange={(e) => {
                    const selected = catalogProducts.find((p) => p.id === Number(e.target.value));
                    setNewDealForm((prev) => ({
                      ...prev,
                      productId: e.target.value,
                      dealPrice: selected ? String(Math.round(selected.price * 0.8)) : prev.dealPrice,
                      originalPrice: selected ? String(selected.price) : prev.originalPrice,
                    }));
                  }}
                  className="w-full p-2.5 border border-gray-300 rounded focus:border-sk-navy focus:outline-none"
                >
                  {catalogProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} (₹{p.price})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="admin-deal-price" className="block font-bold text-gray-700 mb-1">Deal Price (₹)</label>
                  <input
                    id="admin-deal-price"
                    type="number"
                    required
                    min="1"
                    value={newDealForm.dealPrice}
                    onChange={(e) => setNewDealForm({ ...newDealForm, dealPrice: e.target.value })}
                    className="w-full p-2.5 border border-gray-300 rounded focus:border-sk-navy focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="admin-deal-discount" className="block font-bold text-gray-700 mb-1">Discount %</label>
                  <input
                    id="admin-deal-discount"
                    type="number"
                    min="1"
                    max="99"
                    value={newDealForm.discountPercentage}
                    onChange={(e) => setNewDealForm({ ...newDealForm, discountPercentage: e.target.value })}
                    className="w-full p-2.5 border border-gray-300 rounded focus:border-sk-navy focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="admin-deal-stock" className="block font-bold text-gray-700 mb-1">Stock Quota</label>
                  <input
                    id="admin-deal-stock"
                    type="number"
                    required
                    min="1"
                    value={newDealForm.stockLimit}
                    onChange={(e) => setNewDealForm({ ...newDealForm, stockLimit: e.target.value })}
                    className="w-full p-2.5 border border-gray-300 rounded focus:border-sk-navy focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="admin-deal-duration" className="block font-bold text-gray-700 mb-1">Duration (Hours)</label>
                  <input
                    id="admin-deal-duration"
                    type="number"
                    required
                    min="1"
                    value={newDealForm.durationHours}
                    onChange={(e) => setNewDealForm({ ...newDealForm, durationHours: e.target.value })}
                    className="w-full p-2.5 border border-gray-300 rounded focus:border-sk-navy focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-gray-200">
                <button
                  type="button"
                  onClick={() => setShowCreateDealModal(false)}
                  className="px-4 py-2 font-bold text-gray-700 hover:bg-gray-100 rounded cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingDeal}
                  className="bg-sk-navy hover:bg-sk-navy-dark text-white font-bold px-6 py-2 rounded cursor-pointer transition shadow-xs disabled:opacity-50"
                >
                  {creatingDeal ? 'Scheduling...' : 'Launch Flash Deal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* ITEM INSPECTION DRAWER (Agent 08)                        */}
      {/* ======================================================== */}
      {inspectingOrder && (
        <div
          ref={inspectDrawerRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-inspect-order-title"
          className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInspectingOrder(null);
          }}
        >
          <div className="bg-white w-full max-w-2xl h-full shadow-2xl p-6 overflow-y-auto space-y-5 animate-in slide-in-from-right duration-200">
            {/* Drawer Header */}
            <div className="flex items-center justify-between border-b pb-4">
              <div>
                <h2 id="admin-inspect-order-title" className="text-base font-black text-gray-900">Order Inspection Drawer</h2>
                <span className="font-mono text-xs font-bold text-sk-navy">
                  #{inspectingOrder.orderNumber}
                </span>
              </div>
              <button
                ref={inspectDrawerCloseBtnRef}
                type="button"
                onClick={() => setInspectingOrder(null)}
                aria-label="Close order inspection drawer"
                className="text-sk-muted hover:text-gray-800 p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Lifecycle Status & Transition Control */}
            <div className="p-4 bg-gray-50 rounded-xs border border-gray-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-[10px] font-bold text-sk-muted uppercase block">
                  Current Status
                </span>
                <span className="text-sm font-black text-sk-navy">
                  {inspectingOrder.orderStatus}
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                {inspectingOrder.orderStatus === 'PLACED' && (
                  <button
                    type="button"
                    onClick={() => handleSingleStatusUpdate(inspectingOrder.id, 'CONFIRMED')}
                    className="bg-sk-navy hover:bg-sk-navy-dark text-white font-bold text-xs px-3 py-1.5 rounded-xs cursor-pointer"
                  >
                    Confirm Order
                  </button>
                )}
                {inspectingOrder.orderStatus === 'CONFIRMED' && (
                  <button
                    type="button"
                    onClick={() => handleSingleStatusUpdate(inspectingOrder.id, 'SHIPPED')}
                    className="bg-amber-700 hover:bg-amber-800 text-white font-bold text-xs px-3 py-1.5 rounded-xs cursor-pointer"
                  >
                    Mark Shipped
                  </button>
                )}
                {inspectingOrder.orderStatus === 'SHIPPED' && (
                  <button
                    type="button"
                    onClick={() => handleSingleStatusUpdate(inspectingOrder.id, 'OUT_FOR_DELIVERY')}
                    className="bg-purple-700 hover:bg-purple-800 text-white font-bold text-xs px-3 py-1.5 rounded-xs cursor-pointer"
                  >
                    Out for Delivery
                  </button>
                )}
                {inspectingOrder.orderStatus === 'OUT_FOR_DELIVERY' && (
                  <button
                    type="button"
                    onClick={() => handleSingleStatusUpdate(inspectingOrder.id, 'DELIVERED')}
                    className="bg-sk-green hover:bg-emerald-800 text-white font-bold text-xs px-3 py-1.5 rounded-xs cursor-pointer"
                  >
                    Mark Delivered
                  </button>
                )}
              </div>
            </div>

            {/* Buyer & Shipping Address */}
            <div className="space-y-1 text-xs">
              <h4 className="font-bold text-gray-700 uppercase">Customer & Delivery Details</h4>
              <div className="bg-gray-50 p-3 rounded-xs border border-gray-200 space-y-1">
                <p>
                  <span className="text-sk-muted">Customer Name:</span>{' '}
                  <span className="font-bold text-gray-900">{inspectingOrder.buyerName}</span>
                </p>
                <p>
                  <span className="text-sk-muted">Email:</span>{' '}
                  <span className="font-mono text-gray-800">{inspectingOrder.buyerEmail}</span>
                </p>
                <p>
                  <span className="text-sk-muted">Shipping Address:</span>{' '}
                  <span className="text-gray-800">{inspectingOrder.shippingAddressSnapshot}</span>
                </p>
                <p>
                  <span className="text-sk-muted">Tracking Number:</span>{' '}
                  <span className="font-mono font-bold text-blue-700">
                    {inspectingOrder.trackingNumber}
                  </span>
                </p>
              </div>
            </div>

            {/* Line Items Table */}
            <div className="space-y-2 text-xs">
              <h4 className="font-bold text-gray-700 uppercase">Ordered Line Items</h4>
              <div className="border border-gray-200 rounded-xs divide-y divide-gray-100">
                {(inspectingOrder.items || []).map((item) => (
                  <div key={item.id} className="p-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {item.productImageUrl && (
                        <img
                          src={item.productImageUrl}
                          alt=""
                          onError={(e) =>
                            handleImageError(e, {
                              fallbackUrl: DEFAULT_PRODUCT_IMAGE_URL,
                              label: item.productName || 'Order Item',
                            })
                          }
                          className="w-10 h-10 object-contain rounded bg-white border p-0.5 shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="font-bold text-gray-900 truncate">{item.productName}</p>
                        <p className="text-[10px] text-sk-muted">Quantity: {item.quantity}</p>
                      </div>
                    </div>
                    <span className="font-bold text-gray-900 shrink-0">
                      ₹{item.subtotal?.toLocaleString('en-IN')}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Financial Summary */}
            <div className="p-3 bg-gray-50 rounded-xs border border-gray-200 space-y-1.5 text-xs">
              <div className="flex justify-between text-gray-600">
                <span>Payment Mode:</span>
                <span className="font-semibold text-gray-800">{inspectingOrder.paymentMethod}</span>
              </div>
              <div className="flex justify-between text-gray-600">
                <span>Payment Status:</span>
                <span className="font-semibold text-gray-800">{inspectingOrder.paymentStatus}</span>
              </div>
              <div className="flex justify-between border-t border-gray-200 pt-2 font-black text-sm text-gray-900">
                <span>Total Amount Paid:</span>
                <span>₹{inspectingOrder.finalAmount?.toLocaleString('en-IN')}</span>
              </div>
            </div>

            <div className="pt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setInspectingOrder(null)}
                className="bg-gray-200 hover:bg-gray-300 text-gray-800 font-bold text-xs px-5 py-2 rounded-xs cursor-pointer"
              >
                Close Drawer
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(confirmDialog)}
        title={confirmDialog?.title}
        message={confirmDialog?.message}
        mode={confirmDialog?.mode}
        variant={confirmDialog?.variant}
        inputLabel={confirmDialog?.inputLabel}
        inputPlaceholder={confirmDialog?.inputPlaceholder}
        inputType={confirmDialog?.inputType}
        initialValue={confirmDialog?.initialValue}
        min={confirmDialog?.min}
        confirmLabel={confirmDialog?.confirmLabel}
        onConfirm={(val) => confirmDialog?.onConfirm?.(val)}
        onCancel={() => setConfirmDialog(null)}
      />
    </div>
  );
}
