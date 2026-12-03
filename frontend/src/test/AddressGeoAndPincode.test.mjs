import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test as nodeTest } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  EMPTY_ADDRESS_FORM,
  extractPostalApiDetails,
  formatIndianMobile,
  hasGeoCoordinates,
  isValidIndianMobile,
  isValidIndianPincode,
  normalizeAddressType,
  parseGoogleGeocodeResult,
  parseNominatimResult,
} from '../utils/addressValidation.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendSrcDir = path.resolve(__dirname, '..');

let total = 0;
let passed = 0;

function test(name, fn) {
  total++;
  try {
    fn();
    passed++;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    console.error(`  [FAIL] ${name}: ${err.message}`);
    throw err;
  }
}

console.log('=== ADDRESS GEO, INDIAN PINCODE & CHECKOUT STEP 1 UNIT TESTS ===');

// 1. Indian PIN code validation (^[1-9]\d{5}$)
for (const pin of ['110001', '201310', '400001', '560103', '600001', '700001', '999999']) {
  test(`isValidIndianPincode accepts ${pin}`, () => {
    assert.strictEqual(isValidIndianPincode(pin), true);
  });
}

for (const badPin of ['', '   ', '000000', '012345', '56010', '5601030', '56010A', '201 310', null, undefined]) {
  test(`isValidIndianPincode rejects ${JSON.stringify(badPin)}`, () => {
    assert.strictEqual(isValidIndianPincode(badPin), false);
  });
}

// 2. Indian Mobile validation (^[6-9]\d{9}$)
for (const phone of ['9876543210', '8123456789', '7000000000', '6999999999']) {
  test(`isValidIndianMobile accepts ${phone}`, () => {
    assert.strictEqual(isValidIndianMobile(phone), true);
  });
}

for (const badPhone of ['', '   ', '1234567890', '5987654321', '0987654321', '987654321', '98765432101', '98765abcde', null]) {
  test(`isValidIndianMobile rejects ${JSON.stringify(badPhone)}`, () => {
    assert.strictEqual(isValidIndianMobile(badPhone), false);
  });
}

test('formatIndianMobile formats 10-digit numbers cleanly', () => {
  assert.strictEqual(formatIndianMobile('9876543210'), '+91 98765 43210');
  assert.strictEqual(formatIndianMobile('12345'), '12345');
});

// 3. Non-hardcoded initial defaults
test('EMPTY_ADDRESS_FORM has clean non-hardcoded defaults', () => {
  assert.strictEqual(EMPTY_ADDRESS_FORM.pincode, '');
  assert.strictEqual(EMPTY_ADDRESS_FORM.city, '');
  assert.strictEqual(EMPTY_ADDRESS_FORM.state, '');
  assert.strictEqual(EMPTY_ADDRESS_FORM.landmark, '');
  assert.strictEqual(EMPTY_ADDRESS_FORM.addressType, 'HOME');
  assert.strictEqual(EMPTY_ADDRESS_FORM.latitude, null);
  assert.strictEqual(EMPTY_ADDRESS_FORM.longitude, null);
});

test('CheckoutPage.jsx removes hardcoded Bengaluru/560103 defaults and uses EMPTY_ADDRESS_FORM', () => {
  const checkoutSrc = fs.readFileSync(path.resolve(frontendSrcDir, 'pages/CheckoutPage.jsx'), 'utf8');
  assert.ok(checkoutSrc.includes('EMPTY_ADDRESS_FORM'), 'CheckoutPage must initialize form from EMPTY_ADDRESS_FORM');
  assert.ok(!checkoutSrc.includes("pincode: '560103'"), 'Hardcoded pincode 560103 default must be removed');
  assert.ok(!checkoutSrc.includes("city: 'Bengaluru'"), 'Hardcoded city Bengaluru default must be removed');
  assert.ok(!checkoutSrc.includes("state: 'Karnataka'"), 'Hardcoded state Karnataka default must be removed');
  assert.ok(checkoutSrc.includes('DELIVERY ADDRESS'), 'Stepper must include DELIVERY ADDRESS');
  assert.ok(checkoutSrc.includes('PAYMENT'), 'Stepper must include PAYMENT');
  assert.ok(checkoutSrc.includes('CONFIRM'), 'Stepper must include CONFIRM');
  assert.ok(checkoutSrc.includes('LocationPickerMap'), 'CheckoutPage must integrate LocationPickerMap');
});

// 4. Backward-safe coordinate handling & address type normalization
test('hasGeoCoordinates handles null, undefined, invalid, and valid coordinates safely', () => {
  assert.strictEqual(hasGeoCoordinates(null), false);
  assert.strictEqual(hasGeoCoordinates({}), false);
  assert.strictEqual(hasGeoCoordinates({ latitude: null, longitude: null }), false);
  assert.strictEqual(hasGeoCoordinates({ latitude: 28.6139, longitude: undefined }), false);
  assert.strictEqual(hasGeoCoordinates({ latitude: 95, longitude: 77 }), false);
  assert.strictEqual(hasGeoCoordinates({ latitude: 28.6139, longitude: 185 }), false);
  assert.strictEqual(hasGeoCoordinates({ latitude: 'NaN', longitude: 77 }), false);
  assert.strictEqual(hasGeoCoordinates({ latitude: 28.6139, longitude: 77.209 }), true);
  assert.strictEqual(hasGeoCoordinates({ latitude: 0, longitude: 0 }), true);
});

test('normalizeAddressType normalizes HOME/WORK/OTHER with HOME fallback', () => {
  assert.strictEqual(normalizeAddressType(null), 'HOME');
  assert.strictEqual(normalizeAddressType(''), 'HOME');
  assert.strictEqual(normalizeAddressType('work'), 'WORK');
  assert.strictEqual(normalizeAddressType('OTHER'), 'OTHER');
  assert.strictEqual(normalizeAddressType('invalid'), 'HOME');
});

// 5. Postal API & Geocoder parsing helpers
test('extractPostalApiDetails parses India Post API success and error payloads', () => {
  const success = extractPostalApiDetails([
    {
      Status: 'Success',
      Message: 'Number of pincode(s) found:2',
      PostOffice: [
        { Name: 'Alpha Greater Noida', District: 'Gautam Buddha Nagar', State: 'Uttar Pradesh' },
        { Name: 'Knowledge Park', District: 'Gautam Buddha Nagar', State: 'Uttar Pradesh' },
        { Name: 'Alpha Greater Noida', District: 'Gautam Buddha Nagar', State: 'Uttar Pradesh' },
      ],
    },
  ]);
  assert.strictEqual(success.ok, true);
  assert.strictEqual(success.city, 'Gautam Buddha Nagar');
  assert.strictEqual(success.state, 'Uttar Pradesh');
  assert.deepStrictEqual(success.localities, ['Alpha Greater Noida', 'Knowledge Park']);

  const failure = extractPostalApiDetails([{ Status: 'Error', Message: 'No records found', PostOffice: null }]);
  assert.strictEqual(failure.ok, false);
  assert.strictEqual(failure.city, '');
});

test('parseNominatimResult and parseGoogleGeocodeResult extract street, city, state, pin, landmark', () => {
  const nom = parseNominatimResult({
    display_name: 'Plot 12, Knowledge Park III, Greater Noida, Uttar Pradesh 201310, India',
    address: {
      house_number: 'Plot 12',
      road: 'Knowledge Park III',
      suburb: 'Knowledge Park',
      city: 'Greater Noida',
      state: 'Uttar Pradesh',
      postcode: '201 310',
    },
  });
  assert.strictEqual(nom.pincode, '201310');
  assert.strictEqual(nom.city, 'Greater Noida');
  assert.strictEqual(nom.state, 'Uttar Pradesh');
  assert.ok(nom.streetAddress.includes('Plot 12'));

  const gRes = parseGoogleGeocodeResult({
    formatted_address: 'Connaught Place, New Delhi, Delhi 110001, India',
    address_components: [
      { long_name: 'Block B', types: ['premise'] },
      { long_name: 'Connaught Place', types: ['sublocality_level_1'] },
      { long_name: 'New Delhi', types: ['locality'] },
      { long_name: 'Delhi', types: ['administrative_area_level_1'] },
      { long_name: '110001', types: ['postal_code'] },
    ],
  });
  assert.strictEqual(gRes.pincode, '110001');
  assert.strictEqual(gRes.city, 'New Delhi');
  assert.strictEqual(gRes.state, 'Delhi');
});

// 6. LocationPickerMap.jsx security & StrictMode checks
test('LocationPickerMap.jsx avoids hardcoded keys, cleans up Leaflet on unmount, and uses L.divIcon', () => {
  const mapSrc = fs.readFileSync(path.resolve(frontendSrcDir, 'components/LocationPickerMap.jsx'), 'utf8');
  assert.ok(mapSrc.includes('VITE_GOOGLE_MAPS_API_KEY'), 'Must read VITE_GOOGLE_MAPS_API_KEY from env');
  assert.ok(!/AIza[0-9A-Za-z-_]{20,}/.test(mapSrc), 'Must never hardcode a Google Maps API key');
  assert.ok(mapSrc.includes('leafletMapRef.current.remove()'), 'Must clean up Leaflet map instance for React StrictMode');
  assert.ok(mapSrc.includes('L.divIcon'), 'Must use Vite-safe L.divIcon pin marker');
  assert.ok(mapSrc.includes('initialMountConfigRef'), 'Map initialization must use mount ref so confirming location does not destroy map');
  assert.ok(mapSrc.includes('window.gm_authFailure'), 'Google Maps path must handle gm_authFailure fallback to Leaflet');
});

nodeTest('client.js preserves external AbortController AbortError on api.lookupPincode', async () => {
  const originalFetch = globalThis.fetch;
  const controller = new AbortController();
  globalThis.fetch = (_url, cfg) =>
    new Promise((_resolve, reject) => {
      cfg.signal.addEventListener('abort', () => {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        reject(err);
      });
    });

  try {
    const { api } = await import(`../api/client.js?abortcheck=${Date.now()}`);
    const req = api.lookupPincode('201310', { signal: controller.signal });
    controller.abort();
    await assert.rejects(req, (err) => err?.name === 'AbortError');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

console.log(`\nPASSED ${passed}/${total} ADDRESS GEO & PINCODE TESTS`);
