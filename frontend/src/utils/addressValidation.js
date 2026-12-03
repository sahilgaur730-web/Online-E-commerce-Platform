export const INDIAN_PINCODE_REGEX = /^[1-9]\d{5}$/;
export const INDIAN_MOBILE_REGEX = /^[6-9]\d{9}$/;

export const EMPTY_ADDRESS_FORM = {
  fullName: '',
  phone: '',
  pincode: '',
  streetAddress: '',
  city: '',
  state: '',
  landmark: '',
  addressType: 'HOME',
  latitude: null,
  longitude: null,
  isDefault: false,
};

export function isValidIndianPincode(value) {
  return INDIAN_PINCODE_REGEX.test(String(value || '').trim());
}

export function isValidIndianMobile(value) {
  return INDIAN_MOBILE_REGEX.test(String(value || '').trim());
}

export function formatIndianMobile(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 10) {
    return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  return String(value || '').trim();
}

export function normalizeAddressType(value) {
  const normalized = String(value || '').trim().toUpperCase();
  if (normalized === 'HOME' || normalized === 'WORK' || normalized === 'OTHER') {
    return normalized;
  }
  return 'HOME';
}

export function hasGeoCoordinates(address) {
  if (!address || address.latitude === null || address.latitude === undefined || address.longitude === null || address.longitude === undefined) {
    return false;
  }
  const lat = Number(address.latitude);
  const lng = Number(address.longitude);
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

export function extractPostalApiDetails(payload) {
  const firstEntry = Array.isArray(payload) ? payload[0] : payload;
  if (!firstEntry || firstEntry.Status !== 'Success' || !Array.isArray(firstEntry.PostOffice) || firstEntry.PostOffice.length === 0) {
    return {
      ok: false,
      message: firstEntry?.Message || 'PIN code not found or unserviceable',
      city: '',
      state: '',
      localities: [],
    };
  }

  const offices = firstEntry.PostOffice;
  const primary = offices[0];
  const rawDistrict = primary.District && primary.District !== 'NA' ? primary.District : '';
  const rawBlock = primary.Block && primary.Block !== 'NA' ? primary.Block : '';
  const rawDivision = primary.Division && primary.Division !== 'NA' ? primary.Division : '';
  const city = (rawDistrict || rawBlock || rawDivision || '').trim();
  const state = (primary.State && primary.State !== 'NA' ? primary.State : '').trim();

  const seen = new Set();
  const localities = [];
  for (const po of offices) {
    const name = String(po?.Name || '').trim();
    if (name && !seen.has(name.toLowerCase())) {
      seen.add(name.toLowerCase());
      localities.push(name);
    }
  }

  return {
    ok: true,
    city,
    state,
    localities,
    message: firstEntry.Message || '',
  };
}

export function parseNominatimResult(data) {
  const addr = data?.address || {};
  const rawPostcode = String(addr.postcode || '').replace(/\s+/g, '');
  const pinMatch = rawPostcode.match(/[1-9]\d{5}/);
  const pincode = pinMatch ? pinMatch[0] : '';

  const city = String(
    addr.city ||
      addr.town ||
      addr.village ||
      addr.municipality ||
      addr.city_district ||
      addr.state_district ||
      addr.county ||
      ''
  ).trim();

  const state = String(addr.state || '').trim();
  const landmarkCandidate = String(
    addr.amenity || addr.attraction || addr.building || addr.neighbourhood || addr.suburb || ''
  ).trim();

  const streetPartsRaw = [
    addr.house_number,
    addr.building,
    addr.road,
    addr.residential,
    addr.neighbourhood,
    addr.suburb,
  ]
    .map((v) => String(v || '').trim())
    .filter(Boolean);

  const streetParts = [];
  const seenParts = new Set();
  for (const part of streetPartsRaw) {
    const key = part.toLowerCase();
    if (!seenParts.has(key) && key !== city.toLowerCase() && key !== state.toLowerCase()) {
      seenParts.add(key);
      streetParts.push(part);
    }
  }

  let streetAddress = streetParts.join(', ');
  if (!streetAddress && typeof data?.display_name === 'string') {
    streetAddress = data.display_name
      .split(',')
      .slice(0, 3)
      .map((s) => s.trim())
      .filter(Boolean)
      .join(', ');
  }

  return {
    streetAddress,
    city,
    state,
    pincode,
    landmark: landmarkCandidate,
    formatted: String(data?.display_name || streetAddress || '').trim(),
  };
}

export function parseGoogleGeocodeResult(result) {
  const components = Array.isArray(result?.address_components) ? result.address_components : [];
  const findComp = (types) => {
    const found = components.find((c) => types.some((t) => c.types?.includes(t)));
    return found ? String(found.long_name || '').trim() : '';
  };

  const streetNumber = findComp(['street_number']);
  const route = findComp(['route']);
  const sublocality2 = findComp(['sublocality_level_2', 'neighborhood']);
  const sublocality1 = findComp(['sublocality_level_1', 'sublocality']);
  const premise = findComp(['premise', 'point_of_interest', 'establishment']);
  const city = findComp(['locality', 'administrative_area_level_2']);
  const state = findComp(['administrative_area_level_1']);
  const rawPin = findComp(['postal_code']).replace(/\s+/g, '');
  const pinMatch = rawPin.match(/[1-9]\d{5}/);
  const pincode = pinMatch ? pinMatch[0] : '';

  const streetParts = [premise, [streetNumber, route].filter(Boolean).join(' '), sublocality2, sublocality1]
    .map((s) => s.trim())
    .filter(Boolean);
  const uniqueStreet = [];
  const seen = new Set();
  for (const part of streetParts) {
    if (!seen.has(part.toLowerCase())) {
      seen.add(part.toLowerCase());
      uniqueStreet.push(part);
    }
  }

  return {
    streetAddress: uniqueStreet.join(', ') || String(result?.formatted_address || '').split(',').slice(0, 3).join(',').trim(),
    city,
    state,
    pincode,
    landmark: premise || sublocality2 || sublocality1,
    formatted: String(result?.formatted_address || '').trim(),
  };
}
