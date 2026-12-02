export const DEFAULT_PRODUCT_IMAGE_URL =
  'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=600&q=80';

function escapeXml(text) {
  return String(text || 'ShopKart')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function createFallbackSvgDataUri(label = 'ShopKart', variant = 'product') {
  const safeLabel = escapeXml(String(label || 'ShopKart').slice(0, 32));
  const isHero = variant === 'hero';
  const bgStart = isHero ? '#0F2557' : '#F8FAFC';
  const bgEnd = isHero ? '#1E3A8A' : '#E2E8F0';
  const strokeColor = isHero ? '#93C5FD' : '#64748B';
  const textColor = isHero ? '#E2E8F0' : '#475569';
  const accentColor = '#C75100';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" width="400" height="300" role="img" aria-label="${safeLabel}"><defs><linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${bgStart}"/><stop offset="100%" stop-color="${bgEnd}"/></linearGradient></defs><rect width="400" height="300" rx="12" fill="url(#g)"/><rect x="150" y="65" width="100" height="140" rx="14" fill="none" stroke="${strokeColor}" stroke-width="4"/><circle cx="200" cy="190" r="5" fill="${accentColor}"/><rect x="182" y="76" width="36" height="4" rx="2" fill="${strokeColor}" opacity="0.7"/><text x="200" y="242" text-anchor="middle" font-family="system-ui,-apple-system,sans-serif" font-size="14" font-weight="700" fill="${textColor}">${safeLabel}</text></svg>`;

  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

export function handleImageError(event, options = {}) {
  const img = event?.currentTarget;
  if (!img) return null;

  if (!img.dataset) {
    img.dataset = {};
  }

  const { fallbackUrl, label = 'ShopKart', variant = 'product' } = options;
  const currentSrc =
    typeof img.getAttribute === 'function' ? img.getAttribute('src') : img.src;
  const lastAssigned = img.dataset.fallbackAssignedSrc;
  const isSameFallbackAssigned =
    Boolean(lastAssigned) &&
    (currentSrc === lastAssigned || img.src === lastAssigned);

  if (!isSameFallbackAssigned) {
    delete img.dataset.fallbackStage;
  }

  if (img.dataset.fallbackStage === 'terminal') {
    img.onerror = null;
    return currentSrc || img.src || null;
  }

  if (
    fallbackUrl &&
    img.dataset.fallbackStage !== 'secondary' &&
    currentSrc !== fallbackUrl &&
    img.src !== fallbackUrl
  ) {
    img.dataset.fallbackStage = 'secondary';
    img.dataset.fallbackAssignedSrc = fallbackUrl;
    img.src = fallbackUrl;
    return fallbackUrl;
  }

  const svgUri = createFallbackSvgDataUri(label, variant);
  img.dataset.fallbackStage = 'terminal';
  img.dataset.fallbackAssignedSrc = svgUri;
  img.onerror = null;
  img.src = svgUri;
  return svgUri;
}
