import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createJiti } from '../../node_modules/jiti/lib/jiti.cjs';
import { FALLBACK_CATEGORIES, FALLBACK_PRODUCTS } from '../data/fallbackProducts.js';
import {
  DEFAULT_PRODUCT_IMAGE_URL,
  createFallbackSvgDataUri,
  handleImageError,
} from '../utils/imageFallback.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendSrcDir = path.resolve(__dirname, '..');
const repoRootDir = path.resolve(__dirname, '../../..');

const jiti = createJiti(path.resolve(frontendSrcDir, 'App.jsx'), {
  jsx: true,
  extensions: ['.js', '.jsx', '.mjs', '.cjs', '.json'],
  fsCache: false,
});
const React = jiti('react');
const ReactDOMServer = jiti('react-dom/server');
const { HeroCarousel } = jiti(path.resolve(frontendSrcDir, 'components/HeroCarousel.jsx'));

test('Dead Unsplash photo-1695048133142-1a20484d2569 is removed from HeroCarousel, fallbackProducts, and DataInitializer', () => {
  const brokenId = 'photo-1695048133142-1a20484d2569';
  const filesToCheck = [
    path.resolve(frontendSrcDir, 'components/HeroCarousel.jsx'),
    path.resolve(frontendSrcDir, 'data/fallbackProducts.js'),
    path.resolve(repoRootDir, 'backend/src/main/java/com/shopkart/init/DataInitializer.java'),
  ];

  for (const filePath of filesToCheck) {
    const content = fs.readFileSync(filePath, 'utf8');
    assert.ok(
      !content.includes(brokenId),
      `${path.relative(repoRootDir, filePath)} must not reference broken image ID ${brokenId}`
    );
  }
});

test('HeroCarousel renders slide 1 cleanly with valid image URL and interactive controls', () => {
  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(HeroCarousel, { onSelectCategory: () => {} })
  );

  assert.ok(html.includes('MEGA DEALS FESTIVAL'), 'HeroCarousel must render initial slide title');
  assert.ok(
    html.includes('https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800&amp;q=80'),
    'HeroCarousel initial slide image must be rendered'
  );
  assert.ok(html.includes('Go to slide 1'), 'Dot 1 must render');
  assert.ok(html.includes('Go to slide 2'), 'Dot 2 must render');
  assert.ok(html.includes('Go to slide 3'), 'Dot 3 must render');
});

test('HeroCarousel defines valid primary and fallback image URLs for every slide including FLAGSHIP SMARTPHONE FEST', () => {
  const heroSource = fs.readFileSync(
    path.resolve(frontendSrcDir, 'components/HeroCarousel.jsx'),
    'utf8'
  );

  assert.ok(
    heroSource.includes('FLAGSHIP SMARTPHONE FEST'),
    'Slide 2 title must exist'
  );
  assert.ok(
    heroSource.includes('https://images.unsplash.com/photo-1592750475338-74b7b21085ab?w=800&q=80'),
    'Slide 2 must use verified smartphone image URL'
  );
  assert.ok(
    heroSource.includes('onError'),
    'HeroCarousel image must define an onError fallback handler'
  );
  assert.ok(
    heroSource.includes('key={slide.id}'),
    'HeroCarousel img must key by slide.id so fallback state resets across slide transitions'
  );
});

test('All fallback categories and fallback products have non-empty HTTPS image URLs', () => {
  for (const cat of FALLBACK_CATEGORIES) {
    assert.match(
      cat.imageUrl,
      /^https:\/\/images\.unsplash\.com\/photo-/,
      `Category ${cat.name} must have a valid Unsplash image URL`
    );
  }

  for (const prod of FALLBACK_PRODUCTS) {
    assert.match(
      prod.primaryImage,
      /^https:\/\/images\.unsplash\.com\/photo-/,
      `Product ${prod.id} (${prod.title}) must have a valid primaryImage`
    );
    assert.ok(
      Array.isArray(prod.imageUrls) && prod.imageUrls.length > 0,
      `Product ${prod.id} (${prod.title}) must have non-empty imageUrls`
    );
    for (const url of prod.imageUrls) {
      assert.match(
        url,
        /^https:\/\/images\.unsplash\.com\/photo-/,
        `Product ${prod.id} imageUrl ${url} must be valid`
      );
    }
  }
});

test('handleImageError handles null/empty events, secondary fallback transitions, and SVG data-URI terminal fallback safely', () => {
  // Edge case: null / missing currentTarget does not throw
  assert.doesNotThrow(() => handleImageError(null));
  assert.doesNotThrow(() => handleImageError({}));

  // Stage 1: transitions to secondary fallbackUrl and marks dataset.fallbackStage
  const img = {
    src: 'https://broken.example.com/404.jpg',
    dataset: {},
    onerror: () => {},
  };
  handleImageError(
    { currentTarget: img },
    {
      fallbackUrl: DEFAULT_PRODUCT_IMAGE_URL,
      label: 'iPhone 15 <Pro> & "Max"',
      variant: 'hero',
    }
  );
  assert.equal(img.src, DEFAULT_PRODUCT_IMAGE_URL);
  assert.equal(img.dataset.fallbackStage, 'secondary');
  assert.notEqual(img.onerror, null);

  // Stage 2: when secondary fallback also fails, clears onerror to prevent loop and assigns SVG data URI
  const terminalResult = handleImageError(
    { currentTarget: img },
    {
      fallbackUrl: DEFAULT_PRODUCT_IMAGE_URL,
      label: 'iPhone 15 <Pro> & "Max"',
      variant: 'hero',
    }
  );
  assert.equal(img.onerror, null);
  assert.equal(img.dataset.fallbackStage, 'terminal');
  assert.equal(terminalResult, img.src);
  assert.ok(img.src.startsWith('data:image/svg+xml;charset=UTF-8,'));
  const decodedSvg = decodeURIComponent(img.src.replace('data:image/svg+xml;charset=UTF-8,', ''));
  assert.ok(decodedSvg.includes('&lt;Pro&gt; &amp; &quot;Max&quot;'), 'XML characters must be escaped');
  assert.ok(decodedSvg.includes('#0F2557'), 'Hero variant must use dark gradient palette');

  // Stage 3: repeated React onError on terminal SVG does not mutate or loop
  const terminalSrc = img.src;
  const loopGuardResult = handleImageError(
    { currentTarget: img },
    {
      fallbackUrl: DEFAULT_PRODUCT_IMAGE_URL,
      label: 'Different Label',
      variant: 'product',
    }
  );
  assert.equal(img.src, terminalSrc);
  assert.equal(loopGuardResult, terminalSrc);

  // Stage 4: when React updates src to a brand-new URL on a reused <img>, fallback resets cleanly
  img.src = 'https://broken.example.com/another-404.jpg';
  const resetResult = handleImageError(
    { currentTarget: img },
    {
      fallbackUrl: DEFAULT_PRODUCT_IMAGE_URL,
      label: 'Fresh Item',
    }
  );
  assert.equal(img.dataset.fallbackStage, 'secondary');
  assert.equal(img.src, DEFAULT_PRODUCT_IMAGE_URL);
  assert.equal(resetResult, DEFAULT_PRODUCT_IMAGE_URL);

  // Product variant SVG
  const productSvgUri = createFallbackSvgDataUri('', 'product');
  assert.ok(productSvgUri.startsWith('data:image/svg+xml;charset=UTF-8,'));
  const decodedProdSvg = decodeURIComponent(
    productSvgUri.replace('data:image/svg+xml;charset=UTF-8,', '')
  );
  assert.ok(decodedProdSvg.includes('ShopKart'), 'Empty label must default to ShopKart');
  assert.ok(decodedProdSvg.includes('#F8FAFC'), 'Product variant must use light palette');
});

test('Every <img> in frontend components/pages has onError handling, no placehold.co URLs remain, and ProductDetailPage loupe zoom syncs fallback state', () => {
  function walk(dir) {
    let files = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) files = files.concat(walk(fullPath));
      else files.push(fullPath);
    }
    return files;
  }

  const allSourceFiles = [
    ...walk(frontendSrcDir).filter((f) => !f.includes(`${path.sep}test${path.sep}`)),
    ...walk(path.resolve(repoRootDir, 'backend/src')),
  ];

  for (const filePath of allSourceFiles) {
    const content = fs.readFileSync(filePath, 'utf8');
    assert.ok(
      !content.includes('placehold.co'),
      `${path.relative(repoRootDir, filePath)} must not reference placehold.co`
    );
  }

  const uiFiles = [
    ...walk(path.resolve(frontendSrcDir, 'components')),
    ...walk(path.resolve(frontendSrcDir, 'pages')),
  ].filter((f) => f.endsWith('.jsx') || f.endsWith('.js'));

  for (const filePath of uiFiles) {
    const content = fs.readFileSync(filePath, 'utf8');
    const chunks = content.split(/<img\b/);
    for (let i = 1; i < chunks.length; i += 1) {
      const tagSnippet = chunks[i].slice(0, 600);
      assert.ok(
        tagSnippet.includes('onError='),
        `<img> in ${path.relative(repoRootDir, filePath)} must define an onError fallback handler: <img${tagSnippet.slice(0, 120)}`
      );
    }
  }

  const pdpSource = fs.readFileSync(
    path.resolve(frontendSrcDir, 'pages/ProductDetailPage.jsx'),
    'utf8'
  );
  assert.ok(
    pdpSource.includes('backgroundImage: `url("${displayMainImage}")`'),
    'ProductDetailPage loupe zoom must use quoted resolved displayMainImage URL'
  );
});
