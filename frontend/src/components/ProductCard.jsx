import React, { useState } from 'react';
import { Star, Heart, ShoppingCart, Check, ShieldCheck } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useToast } from '../context/ToastContext';
import { DEFAULT_PRODUCT_IMAGE_URL, handleImageError } from '../utils/imageFallback';

export function ProductCard({ product, onSelectProduct, onWishlistToggle, isWishlisted }) {
  const { addToCart } = useCart();
  const toast = useToast();
  const [added, setAdded] = useState(false);
  const [loadingAdd, setLoadingAdd] = useState(false);

  const handleAddToCart = async (e) => {
    e.stopPropagation();
    try {
      setLoadingAdd(true);
      await addToCart(product, 1);
      setAdded(true);
      toast.success(`Added ${product.title} to cart!`);
      setTimeout(() => setAdded(false), 2000);
    } catch (err) {
      toast.error(err.message || 'Failed to add to cart');
    } finally {
      setLoadingAdd(false);
    }
  };

  const handleWishlistClick = (e) => {
    e.stopPropagation();
    if (onWishlistToggle) {
      onWishlistToggle(product.id);
    }
  };

  return (
    <article
      className="bg-white rounded-xl p-3.5 border border-slate-200/80 hover:border-sk-navy/80 hover:shadow-xl transition-all duration-300 flex flex-col justify-between group relative overflow-hidden tap-highlight-none hover:-translate-y-0.5"
    >
      {/* Wishlist Heart Button */}
      <button
        type="button"
        onClick={handleWishlistClick}
        aria-label={isWishlisted ? `Remove ${product.title} from wishlist` : `Add ${product.title} to wishlist`}
        className={`absolute top-3 right-3 p-2 rounded-full z-10 transition-all duration-200 backdrop-blur-md shadow-xs cursor-pointer ${
          isWishlisted
            ? 'text-rose-600 bg-rose-50/90 scale-105'
            : 'text-slate-600 hover:text-rose-600 hover:bg-white bg-white/80'
        }`}
        title={isWishlisted ? 'Remove from Wishlist' : 'Add to Wishlist'}
      >
        <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-current' : ''}`} />
      </button>

      <div>
        {/* Product Image: 1:1 aspect ratio with fallback */}
        <button
          type="button"
          onClick={() => onSelectProduct(product.id)}
          aria-label={`View ${product.title}`}
          className="w-full aspect-square max-h-48 overflow-hidden rounded-lg flex items-center justify-center p-2 mb-2.5 bg-slate-50/60 group-hover:bg-blue-50/30 transition-colors duration-300 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-sk-navy"
        >
          <img
            src={product.primaryImage || DEFAULT_PRODUCT_IMAGE_URL}
            alt={product.title}
            onError={(e) =>
              handleImageError(e, {
                fallbackUrl: DEFAULT_PRODUCT_IMAGE_URL,
                label: product.brand || product.title,
              })
            }
            className="w-full h-full object-contain group-hover:scale-105 transition-transform duration-300 ease-out"
            loading="lazy"
          />
        </button>

        {/* Brand */}
        <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
          {product.brand}
        </span>

        {/* Product Title */}
        <h3 className="text-sm font-semibold text-slate-900 group-hover:text-sk-navy leading-snug mt-0.5 transition-colors">
          <button
            type="button"
            onClick={() => onSelectProduct(product.id)}
            className="text-left line-clamp-2 w-full cursor-pointer hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-sk-navy rounded-xs"
          >
            {product.title}
          </button>
        </h3>

        {/* Rating and Reviews */}
        <div className="flex items-center gap-1.5 mt-2 flex-wrap">
          <div className="bg-sk-navy text-white text-[11px] font-bold px-1.5 py-0.5 rounded-md flex items-center gap-0.5 shadow-2xs shrink-0">
            <span>{product.rating ? product.rating.toFixed(1) : '4.2'}</span>
            <Star className="w-2.5 h-2.5 fill-current" />
          </div>
          <span className="text-[11px] text-slate-500 font-medium shrink-0">
            ({product.ratingCount || 120})
          </span>
          <span className="text-[10px] bg-blue-50 text-sk-navy font-bold px-1.5 py-0.5 rounded-full border border-blue-200/60 ml-auto flex items-center gap-0.5 shrink-0">
            <ShieldCheck className="w-2.5 h-2.5 text-sk-navy" /> Verified
          </span>
        </div>

        {/* Pricing */}
        <div className="flex items-baseline gap-1.5 mt-2.5 flex-wrap">
          <span className="text-base font-extrabold text-slate-950">
            ₹{product.price?.toLocaleString('en-IN')}
          </span>
          {product.originalPrice && product.originalPrice > product.price && (
            <>
              <span className="text-xs text-sk-muted line-through">
                ₹{product.originalPrice?.toLocaleString('en-IN')}
              </span>
              <span className="text-xs font-bold text-sk-orange">
                {product.discountPercentage}% off
              </span>
            </>
          )}
        </div>

        {/* Free Delivery note */}
        <div className="text-[11px] text-slate-500 mt-1 font-medium">
          {product.price >= 500 ? (
            <span className="text-sk-green font-semibold">Free delivery</span>
          ) : (
            <span>Delivery: ₹40</span>
          )}
        </div>

        {/* Low Stock or Expired Warning */}
        {product.expired ? (
          <div className="text-[10px] font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded mt-1.5 inline-block border border-rose-200">
            Deal Expired
          </div>
        ) : product.remainingStock !== undefined && product.remainingStock <= 0 ? (
          <div className="text-[10px] font-bold text-rose-700 bg-rose-50 px-2 py-0.5 rounded mt-1.5 inline-block border border-rose-200">
            Sold Out
          </div>
        ) : product.stock > 0 && product.stock <= 5 ? (
          <div className="text-[10px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded mt-1.5 inline-block">
            Only {product.stock} left in stock!
          </div>
        ) : product.stock === 0 ? (
          <div className="text-[11px] font-bold text-rose-600 mt-1.5">
            Out of Stock
          </div>
        ) : null}
      </div>

      {/* Action Footer: Add to Cart button */}
      <div className="mt-3.5 pt-2.5 border-t border-slate-100">
        <button
          type="button"
          onClick={handleAddToCart}
          disabled={product.stock === 0 || (product.remainingStock !== undefined && product.remainingStock <= 0) || product.expired || loadingAdd}
          className={`w-full text-xs font-bold py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 transition-all shadow-xs cursor-pointer active:scale-98 ${
            product.stock === 0 || (product.remainingStock !== undefined && product.remainingStock <= 0) || product.expired
              ? 'bg-slate-200 text-slate-500 cursor-not-allowed shadow-none'
              : added
              ? 'bg-sk-green text-white'
              : 'bg-sk-orange hover:bg-sk-orange-hover text-white'
          }`}
        >
          {added ? (
            <>
              <Check className="w-3.5 h-3.5" /> Added to Cart
            </>
          ) : product.expired ? (
            'Deal Expired'
          ) : (product.remainingStock !== undefined && product.remainingStock <= 0) ? (
            'Sold Out'
          ) : product.stock === 0 ? (
            'Out of Stock'
          ) : (
            <>
              <ShoppingCart className="w-3.5 h-3.5" /> Add to Cart
            </>
          )}
        </button>
      </div>
    </article>
  );
}
