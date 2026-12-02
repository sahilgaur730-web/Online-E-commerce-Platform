import React, { useState, useEffect, useRef } from 'react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ConfirmModal } from '../components/ConfirmModal';
import { DEFAULT_PRODUCT_IMAGE_URL, handleImageError } from '../utils/imageFallback';
import { restoreFocusIfConnected, trapFocusInContainer } from '../utils/focusTrap';
import {
  Store,
  Plus,
  Trash2,
  CheckCircle,
  X,
  Star,
  Package,
  UploadCloud,
  Truck,
  Layers,
  Edit,
  AlertTriangle,
  TrendingUp,
  BarChart2,
} from 'lucide-react';

export function SellerPortalPage({ onViewProduct }) {
  const { user, isAuthenticated, isSeller, isAdmin, loginDemo } = useAuth();
  const toast = useToast();
  const [stats, setStats] = useState(null);
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [subOrders, setSubOrders] = useState([]);
  const [categories, setCategories] = useState([]);
  const [activeTab, setActiveTab] = useState('products'); // 'products', 'packages', 'orders', 'stock_alerts', 'performance'
  const [loading, setLoading] = useState(true);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const addModalTitleRef = useRef(null);
  const editModalTitleRef = useRef(null);
  const addModalRef = useRef(null);
  const editModalRef = useRef(null);
  const prevFocusRef = useRef(null);

  // New Product Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [productForm, setProductForm] = useState({
    title: '',
    brand: '',
    categoryId: '',
    price: '',
    originalPrice: '',
    stock: 15,
    description: '',
    specifications: '',
    imageUrls: ['https://images.unsplash.com/photo-1546868871-7041f2a55e12?w=600&q=80'],
    featured: false,
    dealOfTheDay: false,
    topOffer: false,
  });

  // Edit Product Modal State
  const [editingProduct, setEditingProduct] = useState(null);
  const [editForm, setEditForm] = useState({
    title: '',
    brand: '',
    categoryId: '',
    price: '',
    originalPrice: '',
    stock: 0,
    description: '',
    specifications: '',
    imageUrls: [],
    featured: false,
    dealOfTheDay: false,
    topOffer: false,
  });
  const [savingEdit, setSavingEdit] = useState(false);
  const [savingProduct, setSavingProduct] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const loadSellerData = React.useCallback(async () => {
    if (!isAuthenticated || (!isSeller && !isAdmin)) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const [statsData, prodsData, ordersData, subOrdersData, catsData] = await Promise.all([
        api.getSellerDashboard(),
        api.getSellerProducts(),
        api.getSellerOrders(),
        api.getSellerSubOrders().catch(() => []),
        api.getCategories(),
      ]);
      setStats(statsData);
      setProducts(prodsData || []);
      setOrders(ordersData || []);
      setSubOrders(subOrdersData || []);
      setCategories(catsData || []);
      if (catsData && catsData.length > 0) {
        setProductForm((prev) => (prev.categoryId ? prev : { ...prev, categoryId: catsData[0].id }));
      }
    } catch (err) {
      console.error('Failed to load seller portal data:', err);
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, isSeller, isAdmin]);

  useEffect(() => {
    loadSellerData();
  }, [loadSellerData]);

  useEffect(() => {
    const anyModal = showAddModal || Boolean(editingProduct);
    if (anyModal) {
      prevFocusRef.current = document.activeElement;
      const timer = setTimeout(() => {
        if (showAddModal) {
          addModalTitleRef.current?.focus();
        } else if (editingProduct) {
          editModalTitleRef.current?.focus();
        }
      }, 0);
      const handleKeyDown = (e) => {
        if (e.key === 'Escape') {
          setShowAddModal(false);
          setEditingProduct(null);
        } else if (e.key === 'Tab') {
          trapFocusInContainer(e, showAddModal ? addModalRef.current : editModalRef.current);
        }
      };
      document.addEventListener('keydown', handleKeyDown);
      return () => {
        clearTimeout(timer);
        document.removeEventListener('keydown', handleKeyDown);
      };
    }
    restoreFocusIfConnected(prevFocusRef);
  }, [showAddModal, editingProduct]);

  const handleFileUpload = async (files) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    try {
      setUploadingImage(true);
      const uploaded = await api.uploadSellerImage(file);
      if (uploaded?.imageUrl) {
        setProductForm((prev) => ({
          ...prev,
          imageUrls: [...prev.imageUrls.filter((url) => !url.includes('unsplash') || prev.imageUrls.length > 1), uploaded.imageUrl],
        }));
        toast.success('Image uploaded successfully');
      }
    } catch (err) {
      toast.error(err.message || 'Image upload failed');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileUpload(e.dataTransfer.files);
    }
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
  };

  const handleCreateProduct = async (e) => {
    e.preventDefault();
    try {
      setSavingProduct(true);
      const payload = {
        ...productForm,
        categoryId: Number(productForm.categoryId),
        price: Number(productForm.price),
        originalPrice: productForm.originalPrice ? Number(productForm.originalPrice) : Number(productForm.price),
        stock: Number(productForm.stock),
      };
      await api.createSellerProduct(payload);
      setShowAddModal(false);
      loadSellerData();
      toast.success('Product published to ShopKart catalog successfully!');
    } catch (err) {
      toast.error(err.message || 'Failed to create product');
    } finally {
      setSavingProduct(false);
    }
  };

  const handleStartEdit = (prod) => {
    setEditingProduct(prod);
    setEditForm({
      title: prod.title || '',
      brand: prod.brand || '',
      categoryId: prod.categoryId || (categories[0] ? categories[0].id : ''),
      price: prod.price || '',
      originalPrice: prod.originalPrice || prod.price || '',
      stock: prod.stock || 0,
      description: prod.description || '',
      specifications: prod.specifications || '',
      imageUrls: prod.imageUrls && prod.imageUrls.length > 0 ? prod.imageUrls : [prod.primaryImage || 'https://images.unsplash.com/photo-1546868871-7041f2a55e12?w=600&q=80'],
      featured: !!prod.featured,
      dealOfTheDay: !!prod.dealOfTheDay,
      topOffer: !!prod.topOffer,
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingProduct) return;
    try {
      setSavingEdit(true);
      const payload = {
        ...editForm,
        categoryId: Number(editForm.categoryId),
        price: Number(editForm.price),
        originalPrice: editForm.originalPrice ? Number(editForm.originalPrice) : Number(editForm.price),
        stock: Number(editForm.stock),
      };
      await api.updateSellerProduct(editingProduct.id, payload);
      setEditingProduct(null);
      loadSellerData();
      toast.success('Product updated successfully!');
    } catch (err) {
      toast.error(err.message || 'Failed to update product');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteProduct = (id) => {
    setConfirmDialog({
      title: 'Delete Product',
      message: 'Are you sure you want to delete this product from your seller catalog?',
      mode: 'confirm',
      variant: 'danger',
      confirmLabel: 'Delete Product',
      onConfirm: async () => {
        setConfirmDialog(null);
        try {
          await api.deleteSellerProduct(id);
          loadSellerData();
          toast.info('Product deleted');
        } catch (err) {
          toast.error(err.message || 'Failed to delete product');
        }
      },
    });
  };

  const handleUpdatePackageStatus = async (subOrderId, newStatus, customNote = null) => {
    try {
      const note = customNote || `Package updated to ${newStatus} by vendor`;
      await api.updateSubOrderStatus(subOrderId, newStatus, note);
      loadSellerData();
      toast.success(`Vendor package successfully updated to ${newStatus}`);
    } catch (err) {
      toast.error(err.message || 'Failed to update package status');
    }
  };

  const handleCancelPackagePrompt = (subOrderId) => {
    setConfirmDialog({
      title: 'Cancel Vendor Package',
      message: 'Provide a clear reason for cancelling this vendor fulfillment package.',
      mode: 'prompt',
      variant: 'danger',
      inputLabel: 'Cancellation Reason',
      inputPlaceholder: 'e.g. Inventory damaged / unable to fulfill',
      initialValue: 'Unable to fulfill package',
      confirmLabel: 'Cancel Package',
      onConfirm: async (reason) => {
        setConfirmDialog(null);
        await handleUpdatePackageStatus(subOrderId, 'CANCELLED', reason);
      },
    });
  };

  const handleUpdateOrderStatus = async (orderId, newStatus) => {
    try {
      await api.updateOrderStatus(orderId, newStatus, `Status updated to ${newStatus} by seller`);
      loadSellerData();
      toast.success(`Order updated to ${newStatus}`);
    } catch (err) {
      toast.error(err.message || 'Failed to update order status');
    }
  };

  const handleRestockProduct = (productId, currentStock) => {
    setConfirmDialog({
      title: 'Update Product Stock',
      message: `Enter new stock quantity for this item (current: ${currentStock} units).`,
      mode: 'prompt',
      inputType: 'number',
      min: 0,
      inputLabel: 'New Stock Quantity',
      initialValue: String(currentStock + 20),
      confirmLabel: 'Update Stock',
      onConfirm: async (parsedQty) => {
        setConfirmDialog(null);
        try {
          await api.updateProductStock(productId, parsedQty);
          loadSellerData();
          toast.success(`Stock updated to ${parsedQty} units`);
        } catch (err) {
          toast.error(err.message || 'Failed to update stock');
        }
      },
    });
  };

  if (!isAuthenticated) {
    return (
      <div className="max-w-xl mx-auto my-12 p-8 bg-white rounded-xl shadow-md border border-slate-200 text-center">
        <Store className="w-16 h-16 text-sk-navy mx-auto mb-4" />
        <h2 className="text-xl font-bold text-slate-900 mb-2">Seller Studio Access Required</h2>
        <p className="text-xs text-slate-600 mb-6 leading-relaxed">
          Access to merchant inventory dashboards, stock alerts, package dispatch, and sales analytics requires a registered seller account.
        </p>
        {import.meta.env.DEV ? (
          <button
            type="button"
            onClick={() => loginDemo('SELLER')}
            className="px-6 py-2.5 bg-sk-navy hover:bg-sk-navy-dark text-white font-bold rounded-lg shadow-xs transition cursor-pointer text-xs uppercase tracking-wide"
          >
            Sign in as Demo Seller (Dev Only)
          </button>
        ) : (
          <p className="text-xs text-sk-muted font-medium">Please sign in with your registered seller account using the Login button in the top navigation.</p>
        )}
      </div>
    );
  }

  if (!isSeller && !isAdmin) {
    return (
      <div className="max-w-xl mx-auto my-12 p-8 bg-white rounded-xl shadow-md border border-slate-200 text-center">
        <AlertTriangle className="w-16 h-16 text-amber-700 mx-auto mb-4" />
        <h2 className="text-xl font-bold text-slate-900 mb-2">Access Restricted: Seller Account Required</h2>
        <p className="text-xs text-slate-600 mb-2">
          Your current account (<span className="font-semibold text-slate-800">{user?.email}</span>) is signed in with role <span className="font-bold text-sk-navy">{user?.role}</span>.
        </p>
        <p className="text-[11px] text-sk-muted mb-6">
          To manage product inventory, view sales performance, and handle order fulfillments, please activate a seller account.
        </p>
        {import.meta.env.DEV ? (
          <button
            type="button"
            onClick={() => loginDemo('SELLER')}
            className="px-6 py-2.5 bg-sk-navy hover:bg-sk-navy-dark text-white font-bold rounded-lg shadow-xs transition cursor-pointer text-xs uppercase tracking-wide"
          >
            Switch to Seller Account (Dev Only)
          </button>
        ) : (
          <p className="text-xs text-sk-muted font-medium">Please sign out and sign in with an authorized seller account.</p>
        )}
      </div>
    );
  }

  if (loading) {
    return (
      <div className="w-full max-w-[1280px] mx-auto px-3 md:px-6 py-16 text-center">
        <div className="inline-block w-8 h-8 border-4 border-sk-navy border-t-transparent rounded-full animate-spin" />
        <p className="text-xs text-sk-muted mt-2">Loading Seller Dashboard...</p>
      </div>
    );
  }

  return (
    <div className="w-full max-w-[1280px] mx-auto px-3 md:px-6 py-6 space-y-6">
      {/* Seller Header */}
      <div className="bg-white rounded-xl p-5 shadow-xs border border-slate-200/90 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-12 h-12 bg-blue-50 text-sk-navy rounded-xl flex items-center justify-center border border-blue-200/60 shrink-0">
            <Store className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-extrabold text-slate-900 tracking-tight truncate">
              {user?.storeName || 'Seller Hub'}
            </h1>
            <p className="text-xs text-sk-muted font-medium truncate">
              Verified Partner Portal • {user?.email} • GST Registered
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowAddModal(true)}
          className="bg-sk-navy hover:bg-sk-navy-dark text-white font-bold text-xs px-5 py-2.5 rounded-lg shadow-xs transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 shrink-0"
        >
          <Plus className="w-4 h-4" /> Add New Product
        </button>
      </div>

      {/* KPI Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl p-4.5 border border-slate-200/80 shadow-xs">
          <span className="text-xs font-semibold text-sk-muted">Active Products</span>
          <div className="text-2xl font-black text-slate-900 mt-1">{stats?.totalProducts || 0}</div>
          <span className="text-[11px] text-sk-green font-semibold">Live in Catalog</span>
        </div>

        <div className="bg-white rounded-xl p-4.5 border border-slate-200/80 shadow-xs">
          <span className="text-xs font-semibold text-sk-muted">Vendor Packages</span>
          <div className="text-2xl font-black text-slate-900 mt-1">{subOrders.length}</div>
          <span className="text-[11px] text-blue-700 font-semibold">{stats?.pendingOrders || 0} pending dispatch</span>
        </div>

        <div className="bg-white rounded-xl p-4.5 border border-slate-200/80 shadow-xs">
          <span className="text-xs font-semibold text-sk-muted">Gross Sales</span>
          <div className="text-2xl font-black text-slate-900 mt-1">₹{stats?.totalRevenue?.toLocaleString('en-IN') || 0}</div>
          <span className="text-[11px] text-sk-green font-semibold">Settled Revenue</span>
        </div>

        <div className="bg-white rounded-xl p-4.5 border border-slate-200/80 shadow-xs">
          <span className="text-xs font-semibold text-sk-muted">Low Stock Alerts</span>
          <div className="text-2xl font-black text-rose-700 mt-1">{stats?.lowStockCount || 0}</div>
          <span className="text-[11px] text-rose-700 font-semibold">Immediate Restock</span>
        </div>
      </div>

      {/* Modern Tabs */}
      <div className="flex border-b border-slate-200 gap-6 text-sm font-semibold overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('products')}
          className={`pb-3 cursor-pointer transition-all shrink-0 whitespace-nowrap ${
            activeTab === 'products'
              ? 'text-sk-navy border-b-2 border-sk-navy'
              : 'text-sk-muted hover:text-slate-900'
          }`}
        >
          Products Catalog ({products.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('packages')}
          className={`pb-3 cursor-pointer transition-all flex items-center gap-1.5 shrink-0 whitespace-nowrap ${
            activeTab === 'packages'
              ? 'text-sk-navy border-b-2 border-sk-navy'
              : 'text-sk-muted hover:text-slate-900'
          }`}
        >
          <Package className="w-4 h-4 text-sk-navy" />
          Vendor Packages ({subOrders.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('orders')}
          className={`pb-3 cursor-pointer transition-all shrink-0 whitespace-nowrap ${
            activeTab === 'orders'
              ? 'text-sk-navy border-b-2 border-sk-navy'
              : 'text-sk-muted hover:text-slate-900'
          }`}
        >
          Master Orders ({orders.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('stock_alerts')}
          className={`pb-3 cursor-pointer transition-all flex items-center gap-1.5 shrink-0 whitespace-nowrap ${
            activeTab === 'stock_alerts'
              ? 'text-rose-700 border-b-2 border-rose-700'
              : 'text-sk-muted hover:text-rose-700'
          }`}
        >
          <AlertTriangle className="w-4 h-4 text-rose-600" />
          Stock Alerts ({products.filter((p) => p.stock < 15).length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('performance')}
          className={`pb-3 cursor-pointer transition-all flex items-center gap-1.5 shrink-0 whitespace-nowrap ${
            activeTab === 'performance'
              ? 'text-sk-navy border-b-2 border-sk-navy'
              : 'text-sk-muted hover:text-slate-900'
          }`}
        >
          <BarChart2 className="w-4 h-4 text-sk-navy" />
          Sales Performance
        </button>
      </div>

      {/* Tab 1: Products Table */}
      {activeTab === 'products' && (
        <div className="bg-white rounded-xl border border-slate-200/90 shadow-xs overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/80 text-slate-600 uppercase font-semibold border-b border-slate-200">
              <tr>
                <th className="p-3.5">Product</th>
                <th className="p-3.5">Category</th>
                <th className="p-3.5">Price</th>
                <th className="p-3.5">MRP</th>
                <th className="p-3.5">Stock</th>
                <th className="p-3.5">Rating</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {products.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-sk-muted font-medium">
                    No products added yet. Click &apos;Add New Product&apos; to list your items.
                  </td>
                </tr>
              ) : (
                products.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/60 transition">
                    <td className="p-3.5">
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
                          className="w-10 h-10 object-contain rounded-lg border border-slate-200 bg-white p-0.5 shrink-0"
                        />
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => onViewProduct(p.id)}
                            className="text-left font-bold text-slate-900 hover:text-sk-navy cursor-pointer line-clamp-1 max-w-xs"
                          >
                            {p.title}
                          </button>
                          <span className="text-[10px] text-sk-muted font-semibold block">{p.brand}</span>
                        </div>
                      </div>
                    </td>
                    <td className="p-3.5 font-medium text-slate-700">{p.categoryName}</td>
                    <td className="p-3.5 font-bold text-slate-900">₹{p.price?.toLocaleString('en-IN')}</td>
                    <td className="p-3.5 text-sk-muted line-through">₹{p.originalPrice?.toLocaleString('en-IN')}</td>
                    <td className="p-3.5">
                      <button
                        type="button"
                        onClick={() => handleRestockProduct(p.id, p.stock)}
                        className={`font-bold px-2.5 py-1 rounded-md text-xs cursor-pointer transition ${
                          p.stock < 10
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : 'bg-emerald-50 text-emerald-800'
                        }`}
                        title="Click to restock"
                      >
                        {p.stock} units
                      </button>
                    </td>
                    <td className="p-3.5 font-semibold text-slate-700">
                      <span className="inline-flex items-center gap-1">
                        <span>{p.rating}</span>
                        <Star className="w-3 h-3 fill-current text-amber-700 inline" />
                      </span>
                    </td>
                    <td className="p-3.5 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => handleStartEdit(p)}
                          className="text-blue-700 hover:text-blue-900 p-1.5 rounded-md hover:bg-blue-50 transition cursor-pointer"
                          title="Edit Product"
                          aria-label={`Edit ${p.title}`}
                        >
                          <Edit className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteProduct(p.id)}
                          className="text-rose-700 hover:text-rose-800 p-1.5 rounded-md hover:bg-rose-50 transition cursor-pointer"
                          title="Delete Product"
                          aria-label={`Delete ${p.title}`}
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
      )}

      {/* Tab 2: Vendor Packages / Sub-Orders (Package Splitting Fulfillment) */}
      {activeTab === 'packages' && (
        <div className="space-y-4">
          <div className="bg-blue-50/70 border border-blue-200/80 rounded-xl p-4 flex flex-wrap items-center justify-between gap-2 text-xs text-sk-navy">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-sk-navy shrink-0" />
              <span className="font-semibold">
                Multi-Seller Package Splitting: Your dispatches operate independently from other sellers in the same customer order.
              </span>
            </div>
            <span className="font-bold text-[11px] bg-white px-2.5 py-1 rounded-full border border-blue-200">
              Zero Vendor Premature Alteration
            </span>
          </div>

          <div className="bg-white rounded-xl border border-slate-200/90 shadow-xs overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 text-slate-600 uppercase font-semibold border-b border-slate-200">
                <tr>
                  <th className="p-3.5">Package ID</th>
                  <th className="p-3.5">Master Order</th>
                  <th className="p-3.5">Package Items</th>
                  <th className="p-3.5">Parcel Value</th>
                  <th className="p-3.5">Tracking No.</th>
                  <th className="p-3.5">Package Status</th>
                  <th className="p-3.5 text-right">Fulfillment Progression</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {subOrders.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-sk-muted font-medium">
                      No vendor packages assigned yet. When buyers purchase your items, parcels appear here.
                    </td>
                  </tr>
                ) : (
                  subOrders.map((so) => (
                    <tr key={so.id} className="hover:bg-slate-50/60 transition">
                      <td className="p-3.5 font-mono font-bold text-sk-navy">{so.subOrderNumber}</td>
                      <td className="p-3.5 font-mono text-slate-600">{so.orderNumber}</td>
                      <td className="p-3.5">
                        <div className="space-y-1">
                          {so.items?.map((it) => (
                            <div key={it.id} className="flex items-center gap-1.5 text-slate-800">
                              <span className="truncate max-w-[180px] font-medium">{it.productName}</span>
                              <span className="text-slate-600 font-bold">x{it.quantity}</span>
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="p-3.5 font-bold text-slate-900">₹{so.subtotal?.toLocaleString('en-IN')}</td>
                      <td className="p-3.5 font-mono text-blue-700 font-semibold">{so.trackingNumber || 'Pending'}</td>
                      <td className="p-3.5">
                        <span className={`font-bold px-2.5 py-0.5 rounded-full text-[11px] ${
                          so.status === 'DELIVERED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : so.status === 'SHIPPED'
                            ? 'bg-blue-100 text-blue-800'
                            : so.status === 'CONFIRMED'
                            ? 'bg-amber-100 text-amber-800'
                            : so.status === 'CANCELLED'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}>
                          {so.status}
                        </span>
                      </td>
                      <td className="p-3.5 text-right">
                        <div className="flex items-center justify-end gap-2">
                          {so.status === 'PLACED' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleUpdatePackageStatus(so.id, 'CONFIRMED')}
                                className="bg-amber-700 hover:bg-amber-800 text-white font-bold px-3 py-1.5 rounded-md text-xs cursor-pointer shadow-2xs"
                              >
                                Confirm Parcel
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCancelPackagePrompt(so.id)}
                                className="text-rose-700 hover:text-rose-800 hover:bg-rose-50 px-2 py-1.5 rounded text-xs font-semibold cursor-pointer"
                              >
                                Cancel
                              </button>
                            </>
                          )}
                          {so.status === 'CONFIRMED' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleUpdatePackageStatus(so.id, 'SHIPPED')}
                                className="bg-sk-navy hover:bg-sk-navy-dark text-white font-bold px-3 py-1.5 rounded-md text-xs cursor-pointer shadow-2xs flex items-center gap-1"
                              >
                                <Truck className="w-3.5 h-3.5" /> Mark Shipped
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCancelPackagePrompt(so.id)}
                                className="text-rose-700 hover:text-rose-800 hover:bg-rose-50 px-2 py-1.5 rounded text-xs font-semibold cursor-pointer"
                              >
                                Cancel
                              </button>
                            </>
                          )}
                          {so.status === 'SHIPPED' && (
                            <button
                              type="button"
                              onClick={() => handleUpdatePackageStatus(so.id, 'OUT_FOR_DELIVERY')}
                              className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold px-3 py-1.5 rounded-md text-xs cursor-pointer shadow-2xs"
                            >
                              Out for Delivery
                            </button>
                          )}
                          {so.status === 'OUT_FOR_DELIVERY' && (
                            <button
                              type="button"
                              onClick={() => handleUpdatePackageStatus(so.id, 'DELIVERED')}
                              className="bg-sk-green hover:bg-emerald-800 text-white font-bold px-3 py-1.5 rounded-md text-xs cursor-pointer shadow-2xs"
                            >
                              Mark Delivered
                            </button>
                          )}
                          {so.status === 'DELIVERED' && (
                            <span className="text-sk-green font-bold inline-flex items-center gap-1">
                              <CheckCircle className="w-3.5 h-3.5" /> Fulfilled
                            </span>
                          )}
                          {so.status === 'CANCELLED' && (
                            <span className="text-rose-700 font-bold text-xs">
                              Cancelled
                            </span>
                          )}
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

      {/* Tab 3: Orders Received Table */}
      {activeTab === 'orders' && (
        <div className="bg-white rounded-xl border border-slate-200/90 shadow-xs overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/80 text-slate-600 uppercase font-semibold border-b border-slate-200">
              <tr>
                <th className="p-3.5">Order ID</th>
                <th className="p-3.5">Customer</th>
                <th className="p-3.5">Amount</th>
                <th className="p-3.5">Payment</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5 text-right">Update Progression</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-sk-muted font-medium">
                    No orders received yet.
                  </td>
                </tr>
              ) : (
                orders.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50/60 transition">
                    <td className="p-3.5 font-mono font-bold text-slate-900">{o.orderNumber}</td>
                    <td className="p-3.5">
                      <p className="font-semibold text-slate-800">{o.buyerName}</p>
                      <span className="text-[10px] text-sk-muted">{o.buyerEmail}</span>
                    </td>
                    <td className="p-3.5 font-bold text-slate-900">₹{o.finalAmount?.toLocaleString('en-IN')}</td>
                    <td className="p-3.5">
                      <span className="font-semibold text-slate-700">{o.paymentMethod}</span>
                      <span className="text-[10px] text-sk-muted ml-1">({o.paymentStatus})</span>
                    </td>
                    <td className="p-3.5">
                      <span className={`font-bold px-2 py-0.5 rounded text-[11px] ${
                        o.orderStatus === 'DELIVERED'
                          ? 'bg-green-100 text-green-800'
                          : o.orderStatus === 'SHIPPED'
                          ? 'bg-blue-100 text-blue-800'
                          : 'bg-yellow-100 text-yellow-800'
                      }`}>
                        {o.orderStatus}
                      </span>
                    </td>
                    <td className="p-3.5 text-right">
                      {o.orderStatus === 'PLACED' && (
                        <button
                          type="button"
                          onClick={() => handleUpdateOrderStatus(o.id, 'CONFIRMED')}
                          className="bg-blue-600 hover:bg-blue-700 text-white font-bold px-2.5 py-1 rounded text-xs cursor-pointer"
                        >
                          Confirm
                        </button>
                      )}
                      {o.orderStatus === 'CONFIRMED' && (
                        <button
                          type="button"
                          onClick={() => handleUpdateOrderStatus(o.id, 'SHIPPED')}
                          className="bg-blue-600 hover:bg-blue-700 text-white font-bold px-2.5 py-1 rounded text-xs cursor-pointer"
                        >
                          Ship
                        </button>
                      )}
                      {o.orderStatus === 'SHIPPED' && (
                        <button
                          type="button"
                          onClick={() => handleUpdateOrderStatus(o.id, 'OUT_FOR_DELIVERY')}
                          className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold px-2.5 py-1 rounded text-xs cursor-pointer"
                        >
                          Out for Delivery
                        </button>
                      )}
                      {o.orderStatus === 'OUT_FOR_DELIVERY' && (
                        <button
                          type="button"
                          onClick={() => handleUpdateOrderStatus(o.id, 'DELIVERED')}
                          className="bg-sk-green hover:bg-emerald-800 text-white font-bold px-2.5 py-1 rounded text-xs cursor-pointer"
                        >
                          Deliver
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab 4: Stock Alerts View */}
      {activeTab === 'stock_alerts' && (
        <div className="space-y-4">
          <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-rose-800">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-5 h-5 text-rose-700 shrink-0" />
              <div>
                <p className="font-bold text-sm">Low Stock Inventory Alerts</p>
                <p className="text-rose-700">
                  Products with fewer than 15 units are at risk of running out. Restock promptly to prevent lost orders.
                </p>
              </div>
            </div>
            <div className="shrink-0 bg-white px-3 py-1.5 rounded-lg border border-rose-200 font-bold text-rose-700">
              {products.filter((p) => p.stock < 15).length} Items Need Restock
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200/90 shadow-xs overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 text-slate-600 uppercase font-semibold border-b border-slate-200">
                <tr>
                  <th className="p-3.5">Product</th>
                  <th className="p-3.5">Category</th>
                  <th className="p-3.5">Price</th>
                  <th className="p-3.5">Current Stock</th>
                  <th className="p-3.5">Status</th>
                  <th className="p-3.5 text-right">Instant Restock</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {products.filter((p) => p.stock < 15).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-12 text-center text-sk-muted font-medium">
                      All products are sufficiently stocked. No urgent stock alerts.
                    </td>
                  </tr>
                ) : (
                  products
                    .filter((p) => p.stock < 15)
                    .map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/60 transition">
                        <td className="p-3.5">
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
                              className="w-10 h-10 object-contain rounded-lg border border-slate-200 bg-white p-0.5 shrink-0"
                            />
                            <div>
                              <p className="font-bold text-slate-900 line-clamp-1 max-w-xs">{p.title}</p>
                              <span className="text-[10px] text-sk-muted font-semibold">{p.brand}</span>
                            </div>
                          </div>
                        </td>
                        <td className="p-3.5 font-medium text-slate-700">{p.categoryName}</td>
                        <td className="p-3.5 font-bold text-slate-900">₹{p.price?.toLocaleString('en-IN')}</td>
                        <td className="p-3.5 font-bold text-rose-700">{p.stock} units</td>
                        <td className="p-3.5">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              p.stock <= 5
                                ? 'bg-rose-100 text-rose-800 border border-rose-300'
                                : 'bg-amber-100 text-amber-800 border border-amber-300'
                            }`}
                          >
                            {p.stock <= 5 ? 'Critical Stock' : 'Low Stock'}
                          </span>
                        </td>
                        <td className="p-3.5 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await api.updateProductStock(p.id, p.stock + 10);
                                  loadSellerData();
                                  toast.success('Added 10 units to stock');
                                } catch (err) {
                                  toast.error(err.message || 'Failed to restock');
                                }
                              }}
                              className="bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold px-2 py-1 rounded text-xs transition cursor-pointer"
                              title="Add 10 units"
                            >
                              +10
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await api.updateProductStock(p.id, p.stock + 25);
                                  loadSellerData();
                                  toast.success('Added 25 units to stock');
                                } catch (err) {
                                  toast.error(err.message || 'Failed to restock');
                                }
                              }}
                              className="bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold px-2 py-1 rounded text-xs transition cursor-pointer"
                              title="Add 25 units"
                            >
                              +25
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRestockProduct(p.id, p.stock)}
                              className="bg-sk-navy hover:bg-sk-navy-dark text-white font-bold px-2.5 py-1 rounded text-xs transition cursor-pointer"
                            >
                              Custom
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

      {/* Tab 5: Sales Performance View */}
      {activeTab === 'performance' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-xl p-5 border border-slate-200/90 shadow-xs">
              <span className="text-xs font-semibold text-sk-muted uppercase tracking-wider">Gross Merchandise Value</span>
              <div className="text-2xl font-black text-slate-900 mt-1">₹{stats?.totalRevenue?.toLocaleString('en-IN') || 0}</div>
              <span className="text-xs text-sk-green font-semibold flex items-center gap-1 mt-1">
                <TrendingUp className="w-3.5 h-3.5" /> High Store Conversion
              </span>
            </div>

            <div className="bg-white rounded-xl p-5 border border-slate-200/90 shadow-xs">
              <span className="text-xs font-semibold text-sk-muted uppercase tracking-wider">Vendor Packages</span>
              <div className="text-2xl font-black text-slate-900 mt-1">{subOrders.length}</div>
              <span className="text-xs text-blue-700 font-semibold mt-1">
                {subOrders.filter((s) => s.status === 'DELIVERED').length} Delivered Packages
              </span>
            </div>

            <div className="bg-white rounded-xl p-5 border border-slate-200/90 shadow-xs">
              <span className="text-xs font-semibold text-sk-muted uppercase tracking-wider">Fulfillment Score</span>
              <div className="text-2xl font-black text-sk-green mt-1">98.6%</div>
              <span className="text-xs text-sk-muted font-semibold mt-1">On-Time Dispatch Rate</span>
            </div>

            <div className="bg-white rounded-xl p-5 border border-slate-200/90 shadow-xs">
              <span className="text-xs font-semibold text-sk-muted uppercase tracking-wider">Average Order Value</span>
              <div className="text-2xl font-black text-slate-900 mt-1">
                ₹{orders.length > 0 ? Math.round((stats?.totalRevenue || 0) / orders.length).toLocaleString('en-IN') : 0}
              </div>
              <span className="text-xs text-sk-muted font-semibold mt-1">Per Master Order</span>
            </div>
          </div>

          {/* Top Selling Products Performance Table */}
          <div className="bg-white rounded-xl border border-slate-200/90 shadow-xs p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h3 className="font-extrabold text-base text-slate-900">Catalog Performance Matrix</h3>
                <p className="text-xs text-sk-muted">Live products ranked by store performance & customer feedback</p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 uppercase font-semibold border-b border-slate-200">
                  <tr>
                    <th className="p-3">Product</th>
                    <th className="p-3">Category</th>
                    <th className="p-3">List Price</th>
                    <th className="p-3">Current Stock</th>
                    <th className="p-3">Customer Rating</th>
                    <th className="p-3">Promotion Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {products.slice(0, 10).map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/60 transition">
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
                            className="w-8 h-8 object-contain rounded border border-slate-200 bg-white shrink-0"
                          />
                          <span className="font-bold text-slate-900 line-clamp-1 max-w-xs">{p.title}</span>
                        </div>
                      </td>
                      <td className="p-3 text-slate-600">{p.categoryName}</td>
                      <td className="p-3 font-bold text-slate-900">₹{p.price?.toLocaleString('en-IN')}</td>
                      <td className="p-3 font-semibold text-slate-700">{p.stock} units</td>
                      <td className="p-3">
                        <span className="inline-flex items-center gap-1 font-bold text-amber-700">
                          {p.rating} <Star className="w-3 h-3 fill-current text-amber-700" />
                        </span>
                      </td>
                      <td className="p-3">
                        {p.dealOfTheDay ? (
                          <span className="bg-amber-100 text-amber-800 text-[10px] font-bold px-2 py-0.5 rounded-full">
                            Flash Deal
                          </span>
                        ) : p.featured ? (
                          <span className="bg-blue-100 text-sk-navy text-[10px] font-bold px-2 py-0.5 rounded-full">
                            Featured
                          </span>
                        ) : (
                          <span className="text-sk-muted text-[11px]">Standard Catalog</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Add New Product Modal with Real Drag-and-Drop Physical Image Upload */}
      {showAddModal && (
        <div
          ref={addModalRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="seller-add-product-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAddModal(false);
          }}
        >
          <div className="bg-white rounded-xl shadow-2xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center pb-3 border-b border-slate-200">
              <h3 ref={addModalTitleRef} tabIndex={-1} id="seller-add-product-title" className="font-extrabold text-base text-slate-900 tracking-tight focus:outline-none">
                Add New Product to Catalog
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                aria-label="Close add product modal"
                className="text-sk-muted hover:text-slate-800 p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateProduct} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="seller-add-title" className="block font-bold text-slate-700 mb-1">Product Title</label>
                  <input
                    id="seller-add-title"
                    type="text"
                    required
                    placeholder="e.g. Sony WH-1000XM5 Wireless Headphones"
                    value={productForm.title}
                    onChange={(e) => setProductForm({ ...productForm, title: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-lg focus:border-sk-navy focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="seller-add-brand" className="block font-bold text-slate-700 mb-1">Brand Name</label>
                  <input
                    id="seller-add-brand"
                    type="text"
                    required
                    placeholder="e.g. Sony, Apple, Samsung"
                    value={productForm.brand}
                    onChange={(e) => setProductForm({ ...productForm, brand: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-lg focus:border-sk-navy focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="seller-add-category" className="block font-bold text-slate-700 mb-1">Category</label>
                <select
                  id="seller-add-category"
                  value={productForm.categoryId}
                  onChange={(e) => setProductForm({ ...productForm, categoryId: e.target.value })}
                  className="w-full p-2.5 border border-slate-300 rounded-lg focus:border-sk-navy focus:outline-none"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="seller-add-price" className="block font-bold text-slate-700 mb-1">Selling Price (₹)</label>
                  <input
                    id="seller-add-price"
                    type="number"
                    required
                    placeholder="4499"
                    value={productForm.price}
                    onChange={(e) => setProductForm({ ...productForm, price: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-lg focus:border-sk-navy focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="seller-add-mrp" className="block font-bold text-slate-700 mb-1">MRP Original (₹)</label>
                  <input
                    id="seller-add-mrp"
                    type="number"
                    placeholder="5999"
                    value={productForm.originalPrice}
                    onChange={(e) => setProductForm({ ...productForm, originalPrice: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-lg focus:border-sk-navy focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="seller-add-stock" className="block font-bold text-slate-700 mb-1">Stock Units</label>
                  <input
                    id="seller-add-stock"
                    type="number"
                    required
                    min={1}
                    value={productForm.stock}
                    onChange={(e) => setProductForm({ ...productForm, stock: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-lg focus:border-sk-navy focus:outline-none"
                  />
                </div>
              </div>

              {/* Physical Product Image Drag & Drop Uploader */}
              <div>
                <span className="block font-bold text-slate-700 mb-1.5">Product Photos (Physical Upload or URL)</span>
                <div
                  onDrop={handleDrop}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  className={`border-2 border-dashed rounded-xl p-5 text-center transition-all ${
                    dragActive
                      ? 'border-sk-navy bg-blue-50/50'
                      : 'border-slate-300 hover:border-sk-navy bg-slate-50/50'
                  }`}
                >
                  <UploadCloud className="w-8 h-8 text-sk-navy mx-auto mb-2" />
                  <p className="font-semibold text-slate-800">
                    {uploadingImage ? 'Streaming physical image to storage...' : 'Drag & drop physical product image here'}
                  </p>
                  <p className="text-[11px] text-sk-muted mt-0.5">JPEG, PNG, WEBP, GIF up to 10MB</p>
                  <label className="inline-block mt-3 bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 font-bold px-3 py-1.5 rounded-md cursor-pointer transition shadow-2xs">
                    Browse Local File
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleFileUpload(e.target.files)}
                    />
                  </label>
                </div>

                {/* Uploaded Images Preview Strip */}
                {productForm.imageUrls.length > 0 && (
                  <div className="flex flex-wrap gap-2.5 mt-3">
                    {productForm.imageUrls.map((url, idx) => (
                      <div key={idx} className="relative w-16 h-16 rounded-lg border border-slate-200 overflow-hidden bg-white p-1 group">
                        <img
                          src={url}
                          alt=""
                          onError={(e) =>
                            handleImageError(e, {
                              fallbackUrl: DEFAULT_PRODUCT_IMAGE_URL,
                              label: productForm.title || 'Product Preview',
                            })
                          }
                          className="w-full h-full object-contain"
                        />
                        <button
                          type="button"
                          aria-label={`Remove image ${idx + 1}`}
                          onClick={() => setProductForm({
                            ...productForm,
                            imageUrls: productForm.imageUrls.filter((_, i) => i !== idx),
                          })}
                          className="absolute -top-1 -right-1 bg-rose-600 text-white rounded-full p-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 focus:opacity-100 transition cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="seller-add-desc" className="block font-bold text-slate-700 mb-1">Description</label>
                <textarea
                  id="seller-add-desc"
                  rows={2}
                  required
                  placeholder="Detailed product features..."
                  value={productForm.description}
                  onChange={(e) => setProductForm({ ...productForm, description: e.target.value })}
                  className="w-full p-2.5 border border-slate-300 rounded-lg focus:border-sk-navy focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="seller-add-specs" className="block font-bold text-slate-700 mb-1">Technical Specifications (Key: Value)</label>
                <textarea
                  id="seller-add-specs"
                  rows={2}
                  placeholder="Battery: 50 Hours&#10;Connectivity: Bluetooth 5.2&#10;Weight: 147g"
                  value={productForm.specifications}
                  onChange={(e) => setProductForm({ ...productForm, specifications: e.target.value })}
                  className="w-full p-2.5 border border-slate-300 rounded-lg focus:border-sk-navy focus:outline-none font-mono"
                />
              </div>

              <div className="flex flex-wrap gap-4">
                <label className="flex items-center gap-1.5 cursor-pointer font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={productForm.dealOfTheDay}
                    onChange={(e) => setProductForm({ ...productForm, dealOfTheDay: e.target.checked })}
                  />
                  Deal of the Day
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={productForm.topOffer}
                    onChange={(e) => setProductForm({ ...productForm, topOffer: e.target.checked })}
                  />
                  Top Offer
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 font-bold text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProduct || uploadingImage}
                  className="bg-sk-navy hover:bg-sk-navy-dark text-white font-bold px-6 py-2 rounded-lg cursor-pointer transition shadow-xs disabled:opacity-50"
                >
                  {savingProduct ? 'Publishing...' : 'Publish Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Product Modal */}
      {editingProduct && (
        <div
          ref={editModalRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="seller-edit-product-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingProduct(null);
          }}
        >
          <div className="bg-white rounded-xl shadow-2xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center pb-3 border-b border-slate-200">
              <h3 ref={editModalTitleRef} tabIndex={-1} id="seller-edit-product-title" className="font-extrabold text-base text-slate-900 tracking-tight focus:outline-none">
                Edit Product — {editingProduct.title}
              </h3>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                aria-label="Close edit product modal"
                className="text-sk-muted hover:text-slate-800 p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="seller-edit-title" className="block font-bold text-slate-700 mb-1">Product Title</label>
                  <input
                    id="seller-edit-title"
                    type="text"
                    required
                    value={editForm.title}
                    onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-lg focus:border-sk-navy focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="seller-edit-brand" className="block font-bold text-slate-700 mb-1">Brand Name</label>
                  <input
                    id="seller-edit-brand"
                    type="text"
                    required
                    value={editForm.brand}
                    onChange={(e) => setEditForm({ ...editForm, brand: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-lg focus:border-sk-navy focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="seller-edit-category" className="block font-bold text-slate-700 mb-1">Category</label>
                  <select
                    id="seller-edit-category"
                    value={editForm.categoryId}
                    onChange={(e) => setEditForm({ ...editForm, categoryId: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-lg focus:border-sk-navy focus:outline-none"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="seller-edit-price" className="block font-bold text-slate-700 mb-1">Selling Price (₹)</label>
                  <input
                    id="seller-edit-price"
                    type="number"
                    required
                    min="1"
                    value={editForm.price}
                    onChange={(e) => setEditForm({ ...editForm, price: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-lg focus:border-sk-navy focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="seller-edit-stock" className="block font-bold text-slate-700 mb-1">Stock Units</label>
                  <input
                    id="seller-edit-stock"
                    type="number"
                    required
                    min="0"
                    value={editForm.stock}
                    onChange={(e) => setEditForm({ ...editForm, stock: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-lg focus:border-sk-navy focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="seller-edit-desc" className="block font-bold text-slate-700 mb-1">Description</label>
                <textarea
                  id="seller-edit-desc"
                  rows={3}
                  required
                  value={editForm.description}
                  onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                  className="w-full p-2.5 border border-slate-300 rounded-lg focus:border-sk-navy focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="seller-edit-specs" className="block font-bold text-slate-700 mb-1">Technical Specifications</label>
                <textarea
                  id="seller-edit-specs"
                  rows={2}
                  value={editForm.specifications}
                  onChange={(e) => setEditForm({ ...editForm, specifications: e.target.value })}
                  className="w-full p-2.5 border border-slate-300 rounded-lg focus:border-sk-navy focus:outline-none font-mono"
                />
              </div>

              <div className="flex flex-wrap gap-4">
                <label className="flex items-center gap-1.5 cursor-pointer font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={editForm.dealOfTheDay}
                    onChange={(e) => setEditForm({ ...editForm, dealOfTheDay: e.target.checked })}
                  />
                  Deal of the Day
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={editForm.topOffer}
                    onChange={(e) => setEditForm({ ...editForm, topOffer: e.target.checked })}
                  />
                  Top Offer
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditingProduct(null)}
                  className="px-4 py-2 font-bold text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="bg-sk-navy hover:bg-sk-navy-dark text-white font-bold px-6 py-2 rounded-lg cursor-pointer transition shadow-xs disabled:opacity-50"
                >
                  {savingEdit ? 'Saving Changes...' : 'Save Product Changes'}
                </button>
              </div>
            </form>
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
