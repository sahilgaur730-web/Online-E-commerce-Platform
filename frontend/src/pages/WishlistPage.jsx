import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../api/client';
import { useCart } from '../context/CartContext';
import { useToast } from '../context/ToastContext';
import { Heart, Trash2, ShoppingCart } from 'lucide-react';
import { DEFAULT_PRODUCT_IMAGE_URL, handleImageError } from '../utils/imageFallback';

export function WishlistPage({ onSelectProduct, onContinueShopping, onWishlistSynced }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const { addToCart } = useCart();
  const toast = useToast();

  const loadWishlist = useCallback(async () => {
    try {
      setLoading(true);
      const data = await api.getWishlist();
      setItems(data || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWishlist();
  }, [loadWishlist]);

  const handleRemove = async (productId) => {
    try {
      await api.toggleWishlist(productId);
      await loadWishlist();
      if (onWishlistSynced) await onWishlistSynced();
      toast.info('Item removed from Wishlist');
    } catch (e) {
      toast.error(e.message || 'Failed to remove from wishlist');
    }
  };

  const handleMoveToCart = async (product) => {
    try {
      await addToCart(product, 1);
      await api.toggleWishlist(product.id);
      await loadWishlist();
      if (onWishlistSynced) await onWishlistSynced();
      toast.success('Moved item to Cart!');
    } catch (e) {
      toast.error(e.message || 'Failed to move to cart');
    }
  };

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-16 text-center">
        <div className="inline-block w-8 h-8 border-4 border-sk-navy border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 space-y-4">
      <div className="pb-3 border-b border-gray-200">
        <h1 className="text-xl font-bold text-gray-900 tracking-tight flex items-center gap-2">
          <Heart className="w-5 h-5 text-red-600 fill-current" /> My Wishlist ({items.length})
        </h1>
        <p className="text-xs text-sk-muted">Items you saved for later</p>
      </div>

      {items.length === 0 ? (
        <div className="bg-white rounded-xs p-12 text-center border border-gray-200 max-w-md mx-auto">
          <Heart className="w-12 h-12 text-sk-muted mx-auto mb-3" />
          <h3 className="text-base font-bold text-gray-800">Your Wishlist is Empty</h3>
          <p className="text-xs text-sk-muted mt-1 mb-4">
            Explore more and shortlist items you like!
          </p>
          <button
            type="button"
            onClick={onContinueShopping}
            className="bg-sk-navy hover:bg-sk-navy-dark text-white font-bold text-xs px-6 py-2.5 rounded-xs transition cursor-pointer"
          >
            Start Shopping
          </button>
        </div>
      ) : (
        <div className="bg-white rounded-xs border border-gray-200 shadow-xs divide-y divide-gray-100">
          {items.map((prod) => (
            <div key={prod.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <button
                type="button"
                onClick={() => onSelectProduct(prod.id)}
                className="flex items-center gap-4 flex-1 min-w-0 text-left cursor-pointer"
              >
                <div className="w-20 h-20 bg-white border border-gray-100 rounded p-1 flex items-center justify-center shrink-0">
                  <img
                    src={prod.primaryImage || DEFAULT_PRODUCT_IMAGE_URL}
                    alt=""
                    onError={(e) =>
                      handleImageError(e, {
                        fallbackUrl: DEFAULT_PRODUCT_IMAGE_URL,
                        label: prod.brand || prod.title,
                      })
                    }
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] font-bold text-sk-muted uppercase">{prod.brand}</span>
                  <h3 className="font-semibold text-sm text-gray-900 hover:text-sk-navy line-clamp-1">
                    {prod.title}
                  </h3>
                  <div className="flex items-baseline gap-2 mt-1">
                    <span className="font-bold text-base text-gray-900">
                      ₹{prod.price?.toLocaleString('en-IN')}
                    </span>
                    {prod.originalPrice && (
                      <span className="text-xs text-sk-muted line-through">
                        ₹{prod.originalPrice?.toLocaleString('en-IN')}
                      </span>
                    )}
                  </div>
                </div>
              </button>

              <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                <button
                  type="button"
                  onClick={() => handleMoveToCart(prod)}
                  className="bg-sk-orange hover:bg-sk-orange-hover text-white font-bold text-xs px-4 py-2 rounded-xs flex items-center gap-1.5 cursor-pointer transition shadow-xs"
                >
                  <ShoppingCart className="w-3.5 h-3.5" /> Move to Cart
                </button>
                <button
                  type="button"
                  onClick={() => handleRemove(prod.id)}
                  className="text-sk-muted hover:text-red-600 p-2 cursor-pointer transition"
                  title="Remove"
                  aria-label={`Remove ${prod.title} from wishlist`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
