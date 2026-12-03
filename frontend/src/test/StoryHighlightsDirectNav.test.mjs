import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createJiti } from '../../node_modules/jiti/lib/jiti.cjs';
import {
  FALLBACK_CATEGORIES,
  applyVirtualCategoryFilter,
  filterFallbackProducts,
} from '../data/fallbackProducts.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../../..');
const frontendSrcDir = path.resolve(__dirname, '..');

console.log('======================================================================');
console.log('   STORY HIGHLIGHTS DIRECT CATALOG NAVIGATION TEST SUITE               ');
console.log('======================================================================\n');

let totalTests = 0;
let passedTests = 0;

function runTest(name, fn) {
  totalTests += 1;
  fn();
  passedTests += 1;
  console.log(`  [PASS] ${name}`);
}

async function runAsyncTest(name, fn) {
  totalTests += 1;
  await fn();
  passedTests += 1;
  console.log(`  [PASS] ${name}`);
}

function collectElementsByType(node, typeName, acc = []) {
  if (!node || typeof node !== 'object') return acc;
  if (Array.isArray(node)) {
    for (const child of node) collectElementsByType(child, typeName, acc);
    return acc;
  }
  if (node.type === typeName) {
    acc.push(node);
  }
  if (node.props && node.props.children) {
    collectElementsByType(node.props.children, typeName, acc);
  }
  return acc;
}

// ============================================================================
// SUITE 1: StoryHighlights.jsx Static & Modal Removal Checks
// ============================================================================
console.log('--- SUITE 1: StoryHighlights.jsx Modal Removal & Streak Preservation ---');
const storyHighlightsPath = path.resolve(frontendSrcDir, 'components/StoryHighlights.jsx');
const storyHighlightsSource = fs.readFileSync(storyHighlightsPath, 'utf8');

runTest('StoryHighlights.jsx removes activeStory state and Escape listener', () => {
  assert.ok(!storyHighlightsSource.includes('activeStory'), 'activeStory must be completely removed');
  assert.ok(!storyHighlightsSource.includes('setActiveStory'), 'setActiveStory must be completely removed');
  assert.ok(!storyHighlightsSource.includes('useState'), 'Unused useState import must be removed');
  assert.ok(!storyHighlightsSource.includes('useEffect'), 'Unused useEffect import must be removed');
});

runTest('StoryHighlights.jsx removes Story Spotlight Modal and Explore CTA', () => {
  assert.ok(!storyHighlightsSource.includes('Story Spotlight Modal'), 'Spotlight modal comment/block must be removed');
  assert.ok(!storyHighlightsSource.includes('Explore '), 'Explore <Title> modal button must be removed');
  assert.ok(!storyHighlightsSource.includes('ChevronRight'), 'Unused ChevronRight import must be removed');
  assert.ok(!storyHighlightsSource.includes('preview:'), 'Modal-only preview metadata must be removed');
});

runTest('StoryHighlights.jsx preserves Streak Coins onOpenStreak guard', () => {
  assert.ok(
    /if\s*\(\s*story\.isStreak\s*&&\s*onOpenStreak\s*\)\s*\{\s*onOpenStreak\(\);\s*return;\s*\}/.test(
      storyHighlightsSource
    ),
    'Streak Coins must still call onOpenStreak() and return early'
  );
});

// ============================================================================
// SUITE 2: fallbackProducts.js Filtering for All 6 Direct Catalog Mappings
// ============================================================================
console.log('\n--- SUITE 2: fallbackProducts.js Virtual & Category Filtering ---');

runTest('Mega Deals (mega-deals) returns > 0 dealOfTheDay products', () => {
  const res = filterFallbackProducts({ categorySlug: 'mega-deals', size: 100 });
  assert.ok(res.content.length > 0, 'mega-deals must return > 0 products');
  assert.ok(
    res.content.every((p) => p.dealOfTheDay === true),
    'Every mega-deals product must have dealOfTheDay: true'
  );
});

runTest('Mobiles (mobiles) returns > 0 mobile/tablet products', () => {
  const res = filterFallbackProducts({ categoryId: 1, categorySlug: 'mobiles' });
  assert.ok(res.content.length > 0, 'mobiles must return > 0 products');
  assert.ok(
    res.content.every((p) => p.categorySlug === 'mobiles'),
    'Every mobiles product must belong to mobiles category'
  );
});

runTest('Fashion (fashion) returns > 0 fashion products', () => {
  const res = filterFallbackProducts({ categoryId: 3, categorySlug: 'fashion' });
  assert.ok(res.content.length > 0, 'fashion must return > 0 products');
  assert.ok(
    res.content.every((p) => p.categorySlug === 'fashion'),
    'Every fashion product must belong to fashion category'
  );
});

runTest('Laptops (laptops) returns > 0 laptop models even when electronics categoryId=2 is passed', () => {
  const withCatId = filterFallbackProducts({ categoryId: 2, categorySlug: 'laptops', size: 100 });
  const withoutCatId = filterFallbackProducts({ categorySlug: 'laptops', size: 100 });
  assert.ok(withCatId.content.length >= 4, `Expected >= 4 laptops, got ${withCatId.content.length}`);
  assert.equal(withCatId.content.length, withoutCatId.content.length);

  const titles = withCatId.content.map((p) => p.title);
  for (const expected of ['MacBook Air', 'Dell XPS', 'ASUS TUF', 'Lenovo Legion']) {
    assert.ok(
      titles.some((t) => t.includes(expected)),
      `Laptops filter should include ${expected}`
    );
  }
  assert.ok(
    !titles.some((t) => t.includes('Headphones') || t.includes('PlayStation')),
    'Laptops filter must exclude non-laptop electronics'
  );
});

runTest('Home Living (home-kitchen) returns > 0 home-kitchen products', () => {
  const res = filterFallbackProducts({ categoryId: 4, categorySlug: 'home-kitchen' });
  assert.ok(res.content.length > 0, 'home-kitchen must return > 0 products');
  assert.ok(
    res.content.every((p) => p.categorySlug === 'home-kitchen'),
    'Every home-kitchen product must belong to home-kitchen category'
  );
});

runTest('Assured Zone (assured) returns > 0 in-stock ShopKart Assured products', () => {
  const res = filterFallbackProducts({ categorySlug: 'assured', size: 100 });
  assert.ok(res.content.length > 0, 'assured must return > 0 products');
  assert.ok(
    res.content.every((p) => p.inStock !== false),
    'Every assured product must be inStock !== false'
  );
});

runTest('applyVirtualCategoryFilter handles backend-style products consistently', () => {
  const sample = [
    { id: 101, title: 'ThinkPad X1 Carbon', categoryId: 2, dealOfTheDay: false, inStock: true },
    { id: 102, title: 'Wireless Mouse', categoryId: 2, dealOfTheDay: true, inStock: true },
    { id: 103, title: 'Out of Stock Item', categoryId: 1, dealOfTheDay: false, inStock: false },
  ];
  assert.deepEqual(
    applyVirtualCategoryFilter(sample, 'laptops', 2).map((p) => p.id),
    [101]
  );
  assert.deepEqual(
    applyVirtualCategoryFilter(sample, 'mega-deals', 2).map((p) => p.id),
    [102]
  );
  assert.deepEqual(
    applyVirtualCategoryFilter(sample, 'assured', 2).map((p) => p.id),
    [101, 102]
  );
});

// ============================================================================
// SUITE 3: StoryHighlights & CatalogPage SSR + Handler Interaction Checks
// ============================================================================
console.log('\n--- SUITE 3: StoryHighlights & CatalogPage SSR / Interaction Verification ---');

const jiti = createJiti(path.resolve(rootDir, 'frontend/src/App.jsx'), {
  jsx: true,
  extensions: ['.js', '.jsx', '.mjs', '.cjs', '.json'],
  fsCache: false,
});
const React = jiti('react');
const ReactDOMServer = jiti('react-dom/server');
const { StoryHighlights } = jiti(path.resolve(frontendSrcDir, 'components/StoryHighlights.jsx'));
const { CatalogPage } = jiti(path.resolve(frontendSrcDir, 'pages/CatalogPage.jsx'));

const expectedMappings = [
  { title: 'Mega Deals', slug: 'mega-deals', heading: 'Mega Deals Catalog', pill: 'Category: Mega Deals' },
  { title: 'Mobiles', slug: 'mobiles', heading: 'Mobiles &amp; Tablets Catalog', pill: 'Category: Mobiles &amp; Tablets' },
  { title: 'Fashion', slug: 'fashion', heading: 'Fashion Catalog', pill: 'Category: Fashion' },
  { title: 'Laptops', slug: 'laptops', heading: 'Laptops Catalog', pill: 'Category: Laptops' },
  { title: 'Home Living', slug: 'home-kitchen', heading: 'Home &amp; Kitchen Catalog', pill: 'Category: Home &amp; Kitchen' },
  { title: 'Assured Zone', slug: 'assured', heading: 'Assured Zone Catalog', pill: 'Category: Assured Zone' },
];

runTest('StoryHighlights SSR renders all 7 items (desktop + mobile) with zero Explore modal', () => {
  const html = ReactDOMServer.renderToString(
    React.createElement(StoryHighlights, {
      onSelectCategory: () => {},
      onOpenStreak: () => {},
    })
  );
  for (const item of expectedMappings) {
    assert.ok(html.includes(item.title), `Rendered HTML must include ${item.title}`);
  }
  assert.ok(html.includes('Streak Coins'), 'Rendered HTML must include Streak Coins');
  assert.ok(!html.includes('Explore '), 'Rendered HTML must not include Explore modal CTA');
  assert.ok(!html.includes('fixed inset-0'), 'Rendered HTML must not include modal backdrop');
});

runTest('StoryHighlights clicking all 6 items (desktop & mobile) invokes onSelectCategory directly; Streak Coins invokes onOpenStreak', () => {
  const categoryCalls = [];
  let streakCalls = 0;

  const elementTree = StoryHighlights({
    onSelectCategory: (slug, kw) => categoryCalls.push({ slug, kw }),
    onOpenStreak: () => {
      streakCalls += 1;
    },
  });

  const buttons = collectElementsByType(elementTree, 'button');
  assert.equal(buttons.length, 14, 'Expected 7 desktop + 7 mobile buttons (14 total)');

  for (const mapping of expectedMappings) {
    const matchingButtons = buttons.filter((b) => b.props['aria-label'] === mapping.title);
    assert.equal(matchingButtons.length, 2, `Expected desktop + mobile buttons for ${mapping.title}`);
    for (const btn of matchingButtons) {
      const beforeCount = categoryCalls.length;
      const beforeStreak = streakCalls;
      btn.props.onClick();
      assert.equal(categoryCalls.length, beforeCount + 1, `${mapping.title} must call onSelectCategory`);
      assert.deepEqual(categoryCalls[categoryCalls.length - 1], { slug: mapping.slug, kw: '' });
      assert.equal(streakCalls, beforeStreak, `${mapping.title} must NOT call onOpenStreak`);
    }
  }

  const streakButtons = buttons.filter((b) => b.props['aria-label'] === 'Streak Coins');
  assert.equal(streakButtons.length, 2, 'Expected desktop + mobile buttons for Streak Coins');
  for (const btn of streakButtons) {
    const beforeCat = categoryCalls.length;
    const beforeStreak = streakCalls;
    btn.props.onClick();
    assert.equal(streakCalls, beforeStreak + 1, 'Streak Coins must call onOpenStreak');
    assert.equal(categoryCalls.length, beforeCat, 'Streak Coins must NOT call onSelectCategory');
  }
});

runTest('CatalogPage SSR renders clean readable headings and active filter pills for all 6 slugs', () => {
  assert.ok(FALLBACK_CATEGORIES.length >= 6, 'FALLBACK_CATEGORIES must be populated');
  for (const mapping of expectedMappings) {
    const html = ReactDOMServer.renderToString(
      React.createElement(CatalogPage, {
        initialCategory: mapping.slug,
        initialKeyword: '',
        onSelectProduct: () => {},
        onWishlistToggle: () => {},
        wishlistIds: [],
      })
    );
    const normalizedHtml = html.replace(/<!--[\s\S]*?-->/g, '');
    assert.ok(
      normalizedHtml.includes(mapping.heading),
      `CatalogPage for "${mapping.slug}" must render heading "${mapping.heading}"`
    );
    assert.ok(
      normalizedHtml.includes(mapping.pill),
      `CatalogPage for "${mapping.slug}" must render active filter pill "${mapping.pill}"`
    );
  }
});

// ============================================================================
// SUITE 4: CatalogPage Live Backend Empty-Page, VIA_DTO, Fallback & Filter Reset
// ============================================================================
console.log('\n--- SUITE 4: CatalogPage Backend Mode, VIA_DTO & Filter Reset Regression ---');

function createMinimalDomEnvironment() {
  const listenersMap = new WeakMap();

  class MinimalEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.bubbles = Boolean(init.bubbles);
      this.cancelable = Boolean(init.cancelable);
      this.defaultPrevented = false;
      this.propagationStopped = false;
      this.target = null;
      this.currentTarget = null;
    }
    preventDefault() {
      this.defaultPrevented = true;
    }
    stopPropagation() {
      this.propagationStopped = true;
    }
  }

  class MinimalNode {
    constructor(nodeType, nodeName) {
      this.nodeType = nodeType;
      this.nodeName = nodeName;
      this.parentNode = null;
      this.childNodes = [];
      this.ownerDocument = null;
    }
    get parentElement() {
      return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
    }
    get firstChild() {
      return this.childNodes[0] || null;
    }
    get lastChild() {
      return this.childNodes[this.childNodes.length - 1] || null;
    }
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentNode.childNodes.length
        ? this.parentNode.childNodes[idx + 1]
        : null;
    }
    get previousSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return idx > 0 ? this.parentNode.childNodes[idx - 1] : null;
    }
    appendChild(child) {
      if (child.nodeType === 11) {
        const fragChildren = [...child.childNodes];
        for (const c of fragChildren) this.appendChild(c);
        return child;
      }
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.childNodes.push(child);
      return child;
    }
    insertBefore(newNode, refNode) {
      if (!refNode) return this.appendChild(newNode);
      if (newNode.nodeType === 11) {
        const fragChildren = [...newNode.childNodes];
        for (const c of fragChildren) this.insertBefore(c, refNode);
        return newNode;
      }
      if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
      const idx = this.childNodes.indexOf(refNode);
      if (idx === -1) return this.appendChild(newNode);
      newNode.parentNode = this;
      this.childNodes.splice(idx, 0, newNode);
      return newNode;
    }
    removeChild(child) {
      const idx = this.childNodes.indexOf(child);
      if (idx !== -1) {
        this.childNodes.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    querySelectorAll(selector) {
      const results = [];
      const tagMatch = selector.match(/^([a-zA-Z0-9_-]+)/);
      const tag = tagMatch ? tagMatch[1].toUpperCase() : null;
      const attrMatches = [...selector.matchAll(/\[([^=\]]+)="([^"]*)"\]/g)];
      const visit = (node) => {
        for (const child of node.childNodes) {
          if (child.nodeType === 1) {
            let ok = true;
            if (tag && child.tagName !== tag) ok = false;
            for (const [, attrName, attrVal] of attrMatches) {
              const actual = child.getAttribute(attrName) ?? child[attrName];
              if (String(actual) !== attrVal) {
                ok = false;
                break;
              }
            }
            if (ok) results.push(child);
          }
          visit(child);
        }
      };
      visit(this);
      return results;
    }
    addEventListener(type, fn) {
      let map = listenersMap.get(this);
      if (!map) {
        map = new Map();
        listenersMap.set(this, map);
      }
      if (!map.has(type)) map.set(type, new Set());
      map.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      const map = listenersMap.get(this);
      if (map && map.has(type)) map.get(type).delete(fn);
    }
    dispatchEvent(event) {
      event.target = event.target || this;
      let cur = this;
      while (cur && !event.propagationStopped) {
        event.currentTarget = cur;
        const map = listenersMap.get(cur);
        if (map && map.has(event.type)) {
          for (const fn of [...map.get(event.type)]) {
            fn.call(cur, event);
          }
        }
        cur = event.bubbles ? cur.parentNode : null;
      }
      return !event.defaultPrevented;
    }
    get textContent() {
      if (this.nodeType === 3) return this.data;
      if (this.nodeType === 8) return '';
      return this.childNodes.map((c) => c.textContent).join('');
    }
    set textContent(val) {
      const str = val === null || val === undefined ? '' : String(val);
      for (const c of [...this.childNodes]) c.parentNode = null;
      this.childNodes = [];
      if (str.length > 0 && this.ownerDocument) {
        this.appendChild(this.ownerDocument.createTextNode(str));
      }
    }
  }

  class MinimalText extends MinimalNode {
    constructor(data) {
      super(3, '#text');
      this.data = String(data);
    }
    get nodeValue() {
      return this.data;
    }
    set nodeValue(val) {
      this.data = String(val);
    }
  }

  class MinimalComment extends MinimalNode {
    constructor(data) {
      super(8, '#comment');
      this.data = String(data);
    }
  }

  class MinimalFragment extends MinimalNode {
    constructor() {
      super(11, '#document-fragment');
    }
  }

  class MinimalElement extends MinimalNode {
    constructor(tagName) {
      super(1, String(tagName).toUpperCase());
      this.tagName = this.nodeName;
      this.attributes = new Map();
      this.style = {};
      this.dataset = {};
      this.className = '';
      this.type = '';
      this.value = '';
      this.checked = false;
      this.disabled = false;
      this.name = '';
    }
    setAttribute(k, v) {
      const val = String(v);
      this.attributes.set(k, val);
      if (k === 'class') this.className = val;
      if (k === 'type') this.type = val;
      if (k === 'value') this.value = val;
      if (k === 'name') this.name = val;
    }
    getAttribute(k) {
      if (k === 'class') return this.className || null;
      return this.attributes.has(k) ? this.attributes.get(k) : null;
    }
    removeAttribute(k) {
      this.attributes.delete(k);
      if (k === 'class') this.className = '';
      if (k === 'disabled') this.disabled = false;
    }
    hasAttribute(k) {
      return this.attributes.has(k);
    }
    set innerHTML(val) {
      if (val === '') {
        for (const c of [...this.childNodes]) c.parentNode = null;
        this.childNodes = [];
      }
    }
    get innerHTML() {
      return this.textContent;
    }
    focus() {}
    blur() {}
    click() {
      if (this.type === 'checkbox') this.checked = !this.checked;
      if (this.type === 'radio') this.checked = true;
      this.dispatchEvent(new MinimalEvent('click', { bubbles: true, cancelable: true }));
    }
  }

  class MinimalDocument extends MinimalNode {
    constructor() {
      super(9, '#document');
      this.documentElement = new MinimalElement('html');
      this.head = new MinimalElement('head');
      this.body = new MinimalElement('body');
      this.documentElement.ownerDocument = this;
      this.head.ownerDocument = this;
      this.body.ownerDocument = this;
      this.documentElement.appendChild(this.head);
      this.documentElement.appendChild(this.body);
      this.activeElement = this.body;
      this.defaultView = null;
    }
    createElement(tag) {
      const el = new MinimalElement(tag);
      el.ownerDocument = this;
      return el;
    }
    createElementNS(_ns, tag) {
      return this.createElement(tag);
    }
    createTextNode(text) {
      const node = new MinimalText(text);
      node.ownerDocument = this;
      return node;
    }
    createComment(text) {
      const node = new MinimalComment(text);
      node.ownerDocument = this;
      return node;
    }
    createDocumentFragment() {
      const frag = new MinimalFragment();
      frag.ownerDocument = this;
      return frag;
    }
  }

  class MinimalIFrameElement extends MinimalElement {}
  class MinimalInputElement extends MinimalElement {}
  class MinimalSelectElement extends MinimalElement {}
  class MinimalTextAreaElement extends MinimalElement {}

  const doc = new MinimalDocument();
  const storage = new Map();
  const localStorageMock = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
    clear: () => storage.clear(),
  };
  const win = {
    document: doc,
    location: { href: 'http://localhost/', pathname: '/', search: '' },
    navigator: { userAgent: 'node' },
    localStorage: localStorageMock,
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
    CustomEvent: MinimalEvent,
    Event: MinimalEvent,
    Document: MinimalDocument,
    HTMLElement: MinimalElement,
    HTMLIFrameElement: MinimalIFrameElement,
    HTMLInputElement: MinimalInputElement,
    HTMLSelectElement: MinimalSelectElement,
    HTMLTextAreaElement: MinimalTextAreaElement,
    SVGElement: MinimalElement,
    Node: MinimalNode,
    Text: MinimalText,
    Comment: MinimalComment,
  };
  doc.defaultView = win;
  return { doc, win, localStorageMock, MinimalEvent };
}

function findElements(node, predicate, acc = []) {
  if (!node) return acc;
  if (node.nodeType === 1 && predicate(node)) acc.push(node);
  for (const child of node.childNodes || []) {
    findElements(child, predicate, acc);
  }
  return acc;
}

const { doc, win, localStorageMock, MinimalEvent } = createMinimalDomEnvironment();
const prevLocalStorageDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const prevNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const prevGlobals = {
  window: globalThis.window,
  document: globalThis.document,
  HTMLElement: globalThis.HTMLElement,
  SVGElement: globalThis.SVGElement,
  Node: globalThis.Node,
  Text: globalThis.Text,
  Comment: globalThis.Comment,
  Event: globalThis.Event,
  CustomEvent: globalThis.CustomEvent,
  IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
};

globalThis.window = win;
globalThis.document = doc;
Object.defineProperty(globalThis, 'localStorage', {
  value: localStorageMock,
  configurable: true,
  writable: true,
});
Object.defineProperty(globalThis, 'navigator', {
  value: win.navigator,
  configurable: true,
  writable: true,
});
globalThis.HTMLElement = win.HTMLElement;
globalThis.SVGElement = win.SVGElement;
globalThis.Node = win.Node;
globalThis.Text = win.Text;
globalThis.Comment = win.Comment;
globalThis.Event = MinimalEvent;
globalThis.CustomEvent = MinimalEvent;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ReactDOMClient = jiti('react-dom/client');
const { api } = jiti(path.resolve(frontendSrcDir, 'api/client.js'));
const { AuthProvider } = jiti(path.resolve(frontendSrcDir, 'context/AuthContext.jsx'));
const { ToastProvider } = jiti(path.resolve(frontendSrcDir, 'context/ToastContext.jsx'));
const { CartProvider } = jiti(path.resolve(frontendSrcDir, 'context/CartContext.jsx'));

const originalApiMethods = {
  getProducts: api.getProducts,
  getCategories: api.getCategories,
  getBrands: api.getBrands,
};

async function mountCatalog(props, mockGetProducts) {
  api.getCategories = async () => FALLBACK_CATEGORIES;
  api.getBrands = async () => ['Apple', 'Samsung', 'ASUS'];
  api.getProducts = mockGetProducts;

  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const root = ReactDOMClient.createRoot(container);

  const renderWithProps = async (nextProps) => {
    await React.act(async () => {
      root.render(
        React.createElement(
          AuthProvider,
          null,
          React.createElement(
            ToastProvider,
            null,
            React.createElement(
              CartProvider,
              null,
              React.createElement(CatalogPage, {
                initialCategory: '',
                initialKeyword: '',
                onSelectProduct: () => {},
                onWishlistToggle: () => {},
                wishlistIds: [],
                ...nextProps,
              })
            )
          )
        )
      );
    });
    await React.act(async () => {
      await new Promise((r) => setTimeout(r, 15));
    });
  };

  await renderWithProps(props);

  return {
    container,
    rerender: renderWithProps,
    unmount: async () => {
      await React.act(async () => {
        root.unmount();
      });
      doc.body.removeChild(container);
    },
  };
}

try {
  await runAsyncTest(
    'CatalogPage honors HTTP 200 empty backend response { content: [], totalElements: 0 } without falling back to FALLBACK_PRODUCTS',
    async () => {
      const mounted = await mountCatalog(
        { initialCategory: 'mobiles', initialKeyword: '' },
        async () => ({ content: [], totalElements: 0, totalPages: 0, number: 0, size: 30 })
      );
      try {
        const text = mounted.container.textContent;
        assert.ok(text.includes('No products found'), `Expected "No products found", got: ${text}`);
        assert.ok(
          text.includes('(Showing 0 of 0 items)'),
          `Expected "(Showing 0 of 0 items)", got: ${text}`
        );
        assert.ok(
          !text.includes('Apple iPhone 15'),
          'Must NOT fall back to local FALLBACK_PRODUCTS when backend returns valid empty content: []'
        );
      } finally {
        await mounted.unmount();
      }
    }
  );

  await runAsyncTest(
    'CatalogPage extracts totalElements from Spring Boot 3.3+ VIA_DTO page.totalElements',
    async () => {
      const mounted = await mountCatalog(
        { initialCategory: 'mobiles', initialKeyword: '' },
        async () => ({
          content: [
            {
              id: 901,
              title: 'Galaxy S24 Mock',
              brand: 'Samsung',
              price: 79999,
              rating: 4.5,
              categoryId: 1,
            },
          ],
          page: { size: 30, number: 0, totalElements: 5, totalPages: 1 },
        })
      );
      try {
        const text = mounted.container.textContent;
        assert.ok(text.includes('Galaxy S24 Mock'), 'Expected mocked backend product to render');
        assert.ok(
          text.includes('(Showing 1 of 5 items)'),
          `Expected "(Showing 1 of 5 items)" from page.totalElements, got: ${text}`
        );
      } finally {
        await mounted.unmount();
      }
    }
  );

  await runAsyncTest(
    'CatalogPage falls back to FALLBACK_PRODUCTS when api.getProducts rejects or returns null',
    async () => {
      const origConsoleError = console.error;
      console.error = () => {};
      let rejectedMount;
      try {
        rejectedMount = await mountCatalog(
          { initialCategory: 'mobiles', initialKeyword: '' },
          async () => {
            throw new Error('Backend offline');
          }
        );
        const text = rejectedMount.container.textContent;
        assert.ok(text.includes('Apple iPhone 15'), 'Rejected API call should fall back to FALLBACK_PRODUCTS');
        assert.ok(
          text.includes('(Showing 5 of 5 items)'),
          `Expected 5 fallback mobile items, got: ${text}`
        );
      } finally {
        console.error = origConsoleError;
        if (rejectedMount) await rejectedMount.unmount();
      }

      const nullMount = await mountCatalog(
        { initialCategory: 'laptops', initialKeyword: '' },
        async () => null
      );
      try {
        const text = nullMount.container.textContent;
        assert.ok(text.includes('MacBook Air'), 'Null API response should fall back to FALLBACK_PRODUCTS');
        assert.ok(
          text.includes('(Showing 4 of 4 items)'),
          `Expected 4 fallback laptops, got: ${text}`
        );
      } finally {
        await nullMount.unmount();
      }
    }
  );

  await runAsyncTest(
    'CatalogPage resets stale sidebar filters on prop navigation and resets sortDir on CLEAR ALL',
    async () => {
      const recordedParams = [];
      const mounted = await mountCatalog(
        { initialCategory: 'laptops', initialKeyword: '' },
        async (params) => {
          recordedParams.push({ ...params });
          return { content: [], totalElements: 0 };
        }
      );
      try {
        const asusCheckboxes = findElements(
          mounted.container,
          (el) =>
            el.tagName === 'INPUT' &&
            el.type === 'checkbox' &&
            el.parentElement &&
            el.parentElement.textContent.includes('ASUS')
        );
        assert.ok(asusCheckboxes.length >= 1, 'Expected ASUS brand checkbox in sidebar');

        const pricePresetButtons = findElements(
          mounted.container,
          (el) => el.tagName === 'BUTTON' && el.textContent.trim() === 'Under ₹10k'
        );
        assert.ok(pricePresetButtons.length >= 1, 'Expected Under ₹10k price preset button');

        const ratingRadios = findElements(
          mounted.container,
          (el) => el.tagName === 'INPUT' && el.type === 'radio' && el.name === 'ratingFilter'
        );
        assert.ok(ratingRadios.length >= 1, 'Expected ratingFilter radio input');

        await React.act(async () => {
          asusCheckboxes[0].click();
          pricePresetButtons[0].click();
          ratingRadios[0].click();
        });
        await React.act(async () => {
          await new Promise((r) => setTimeout(r, 15));
        });
        const filteredCall = recordedParams[recordedParams.length - 1];
        assert.equal(filteredCall.brand, 'ASUS', 'Checking ASUS brand checkbox should pass brand=ASUS');
        assert.equal(filteredCall.minPrice, '0', 'Clicking Under ₹10k should pass minPrice=0');
        assert.equal(filteredCall.maxPrice, '10000', 'Clicking Under ₹10k should pass maxPrice=10000');
        assert.equal(filteredCall.minRating, '4', 'Selecting 4★ & above should pass minRating=4');

        const priceAscButtons = findElements(
          mounted.container,
          (el) => el.tagName === 'BUTTON' && el.textContent.trim() === 'Price -- Low to High'
        );
        assert.equal(priceAscButtons.length, 1, 'Expected Price -- Low to High sort tab');
        await React.act(async () => {
          priceAscButtons[0].click();
        });
        await React.act(async () => {
          await new Promise((r) => setTimeout(r, 15));
        });
        assert.equal(recordedParams[recordedParams.length - 1].sortBy, 'price_asc');
        assert.equal(recordedParams[recordedParams.length - 1].sortDir, 'asc');

        // Navigate via prop change (e.g., CategoryBar -> Mobiles): all stale sidebar filters must reset
        await mounted.rerender({ initialCategory: 'mobiles', initialKeyword: '' });
        const afterNav = recordedParams[recordedParams.length - 1];
        assert.equal(afterNav.brand, undefined, 'Prop navigation must reset stale selectedBrand');
        assert.equal(afterNav.minPrice, undefined, 'Prop navigation must reset stale minPrice');
        assert.equal(afterNav.maxPrice, undefined, 'Prop navigation must reset stale maxPrice');
        assert.equal(afterNav.minRating, undefined, 'Prop navigation must reset stale minRating');

        // Click CLEAR ALL: sortBy must reset to popularity and sortDir must reset to desc
        const clearAllButtons = findElements(
          mounted.container,
          (el) => el.tagName === 'BUTTON' && el.textContent.includes('CLEAR ALL')
        );
        assert.ok(clearAllButtons.length >= 1, 'Expected CLEAR ALL button when category is active');
        await React.act(async () => {
          clearAllButtons[0].click();
        });
        await React.act(async () => {
          await new Promise((r) => setTimeout(r, 15));
        });
        const afterClear = recordedParams[recordedParams.length - 1];
        assert.equal(afterClear.sortBy, 'popularity', 'CLEAR ALL must reset sortBy to popularity');
        assert.equal(afterClear.sortDir, 'desc', 'CLEAR ALL must reset sortDir to desc');
      } finally {
        await mounted.unmount();
      }
    }
  );
} finally {
  api.getProducts = originalApiMethods.getProducts;
  api.getCategories = originalApiMethods.getCategories;
  api.getBrands = originalApiMethods.getBrands;
  globalThis.window = prevGlobals.window;
  globalThis.document = prevGlobals.document;
  if (prevLocalStorageDesc) {
    Object.defineProperty(globalThis, 'localStorage', prevLocalStorageDesc);
  } else {
    delete globalThis.localStorage;
  }
  if (prevNavigatorDesc) {
    Object.defineProperty(globalThis, 'navigator', prevNavigatorDesc);
  } else {
    delete globalThis.navigator;
  }
  globalThis.HTMLElement = prevGlobals.HTMLElement;
  globalThis.SVGElement = prevGlobals.SVGElement;
  globalThis.Node = prevGlobals.Node;
  globalThis.Text = prevGlobals.Text;
  globalThis.Comment = prevGlobals.Comment;
  globalThis.Event = prevGlobals.Event;
  globalThis.CustomEvent = prevGlobals.CustomEvent;
  globalThis.IS_REACT_ACT_ENVIRONMENT = prevGlobals.IS_REACT_ACT_ENVIRONMENT;
}

console.log(`\n=== PASSED ${passedTests}/${totalTests} TESTS ===`);
