import React from 'react';
import { DEFAULT_PRODUCT_IMAGE_URL, handleImageError } from '../utils/imageFallback';

export function FlyToCartProjectile({ projectile, onComplete }) {
  if (!projectile) return null;

  return (
    <div
      className="fly-projectile"
      style={{
        left: `${projectile.startX}px`,
        top: `${projectile.startY}px`,
        '--target-x': `${projectile.targetX - projectile.startX}px`,
        '--target-y': `${projectile.targetY - projectile.startY}px`,
      }}
      onAnimationEnd={onComplete}
    >
      <div className="w-14 h-14 rounded-full border-2 border-[#0A3B74] bg-white shadow-xl overflow-hidden p-1 flex items-center justify-center">
        <img
          src={projectile.imageUrl || DEFAULT_PRODUCT_IMAGE_URL}
          alt=""
          onError={(e) =>
            handleImageError(e, {
              fallbackUrl: DEFAULT_PRODUCT_IMAGE_URL,
              label: 'Cart Item',
            })
          }
          className="max-h-full max-w-full object-contain"
        />
      </div>
    </div>
  );
}
