import React, { useEffect, useRef, useState, useCallback } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, Search, MapPin, Check, AlertCircle, Loader2, Navigation } from 'lucide-react';
import { parseGoogleGeocodeResult, parseNominatimResult } from '../utils/addressValidation';

const DEFAULT_CENTER = { lat: 28.6139, lng: 77.209 }; // New Delhi default center
const GOOGLE_MAPS_API_KEY = (import.meta.env?.VITE_GOOGLE_MAPS_API_KEY || '').trim();

let googleMapsScriptPromise = null;

function loadGoogleMapsScript(apiKey) {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window unavailable'));
  }
  if (window.google?.maps) {
    return Promise.resolve(window.google.maps);
  }
  if (googleMapsScriptPromise) {
    return googleMapsScriptPromise;
  }
  googleMapsScriptPromise = new Promise((resolve, reject) => {
    const prevAuthFailure = window.gm_authFailure;
    let settled = false;
    const timeoutId = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('Google Maps script timed out'));
      }
    }, 8000);

    window.gm_authFailure = () => {
      if (typeof prevAuthFailure === 'function') prevAuthFailure();
      if (!settled) {
        settled = true;
        clearTimeout(timeoutId);
        reject(new Error('Google Maps authentication failed'));
      }
    };

    const existingScript = document.querySelector('script[data-shopkart-gmaps="true"]');
    if (existingScript) {
      existingScript.addEventListener('load', () => {
        if (!settled && window.google?.maps) {
          settled = true;
          clearTimeout(timeoutId);
          resolve(window.google.maps);
        }
      });
      existingScript.addEventListener('error', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timeoutId);
          reject(new Error('Google Maps failed to load'));
        }
      });
      return;
    }

    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&libraries=places`;
    script.async = true;
    script.defer = true;
    script.dataset.shopkartGmaps = 'true';
    script.onload = () => {
      if (!settled) {
        clearTimeout(timeoutId);
        if (window.google?.maps) {
          settled = true;
          resolve(window.google.maps);
        } else {
          settled = true;
          reject(new Error('Google Maps SDK unavailable after load'));
        }
      }
    };
    script.onerror = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timeoutId);
        reject(new Error('Failed to load Google Maps script'));
      }
    };
    document.head.appendChild(script);
  });

  return googleMapsScriptPromise;
}

function createDoorstepDivIcon() {
  return L.divIcon({
    className: 'shopkart-map-pin bg-transparent border-0',
    html: `<div class="flex flex-col items-center pointer-events-auto">
      <div class="w-8 h-8 rounded-full bg-sk-navy text-white border-2 border-white shadow-lg flex items-center justify-center">
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>
      </div>
      <div class="w-2.5 h-2.5 bg-sk-orange rotate-45 -mt-1.5 border-r border-b border-white shadow-xs"></div>
    </div>`,
    iconSize: [32, 38],
    iconAnchor: [16, 38],
  });
}

export function LocationPickerMap({
  initialLatitude = null,
  initialLongitude = null,
  onConfirmLocation,
}) {
  const hasInitialCoords =
    initialLatitude !== null &&
    initialLatitude !== undefined &&
    initialLongitude !== null &&
    initialLongitude !== undefined &&
    Number.isFinite(Number(initialLatitude)) &&
    Number.isFinite(Number(initialLongitude));

  const startLat = hasInitialCoords ? Number(initialLatitude) : DEFAULT_CENTER.lat;
  const startLng = hasInitialCoords ? Number(initialLongitude) : DEFAULT_CENTER.lng;

  const mapContainerRef = useRef(null);
  const leafletMapRef = useRef(null);
  const leafletMarkerRef = useRef(null);
  const googleMapRef = useRef(null);
  const googleMarkerRef = useRef(null);
  const reverseAbortRef = useRef(null);
  const searchAbortRef = useRef(null);
  const initialMountConfigRef = useRef({
    hasInitialCoords,
    startLat,
    startLng,
  });

  const [provider, setProvider] = useState(GOOGLE_MAPS_API_KEY ? 'google' : 'leaflet');
  const [coords, setCoords] = useState(
    hasInitialCoords ? { lat: startLat, lng: startLng } : null
  );
  const [resolvedAddress, setResolvedAddress] = useState(null);
  const [isReverseGeocoding, setIsReverseGeocoding] = useState(false);
  const [isDetectingGps, setIsDetectingGps] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [confirmFeedback, setConfirmFeedback] = useState(false);

  const reverseGeocodeCoords = useCallback(
    async (lat, lng, activeProvider = provider) => {
      if (reverseAbortRef.current) {
        reverseAbortRef.current.abort();
      }
      const controller = new AbortController();
      reverseAbortRef.current = controller;

      setIsReverseGeocoding(true);
      setErrorMessage('');

      try {
        if (activeProvider === 'google' && window.google?.maps?.Geocoder) {
          const geocoder = new window.google.maps.Geocoder();
          const response = await new Promise((resolve, reject) => {
            geocoder.geocode({ location: { lat, lng } }, (results, status) => {
              if (status === 'OK' && results?.length > 0) {
                resolve(results[0]);
              } else {
                reject(new Error(`Geocoder status: ${status}`));
              }
            });
          });
          if (!controller.signal.aborted) {
            const parsed = parseGoogleGeocodeResult(response);
            setResolvedAddress({ ...parsed, latitude: lat, longitude: lng });
          }
          return;
        }

        const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&lat=${encodeURIComponent(
          lat
        )}&lon=${encodeURIComponent(lng)}`;
        const res = await fetch(url, {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) {
          throw new Error(`Reverse geocoding failed (${res.status})`);
        }
        const data = await res.json();
        if (!controller.signal.aborted) {
          const parsed = parseNominatimResult(data);
          setResolvedAddress({ ...parsed, latitude: lat, longitude: lng });
        }
      } catch (err) {
        if (err?.name === 'AbortError') return;
        setResolvedAddress((prev) => ({
          streetAddress: prev?.streetAddress || '',
          city: prev?.city || '',
          state: prev?.state || '',
          pincode: prev?.pincode || '',
          landmark: prev?.landmark || '',
          formatted: `Pinned coordinates (${lat.toFixed(5)}, ${lng.toFixed(5)})`,
          latitude: lat,
          longitude: lng,
        }));
        setStatusMessage(
          'Pin updated. Could not fetch full street details automatically — you can adjust address fields below.'
        );
      } finally {
        if (!controller.signal.aborted) {
          setIsReverseGeocoding(false);
        }
      }
    },
    [provider]
  );

  const movePinTo = useCallback(
    (lat, lng, zoomLevel = 16, shouldReverse = true) => {
      const nextLat = Number(lat);
      const nextLng = Number(lng);
      if (!Number.isFinite(nextLat) || !Number.isFinite(nextLng)) return;

      setCoords({ lat: nextLat, lng: nextLng });
      setConfirmFeedback(false);

      if (provider === 'google' && googleMapRef.current && googleMarkerRef.current) {
        const pos = { lat: nextLat, lng: nextLng };
        googleMarkerRef.current.setPosition(pos);
        googleMapRef.current.panTo(pos);
        if (zoomLevel) googleMapRef.current.setZoom(zoomLevel);
      } else if (leafletMapRef.current && leafletMarkerRef.current) {
        leafletMarkerRef.current.setLatLng([nextLat, nextLng]);
        leafletMapRef.current.setView([nextLat, nextLng], zoomLevel || leafletMapRef.current.getZoom(), {
          animate: true,
        });
      }

      if (shouldReverse) {
        reverseGeocodeCoords(nextLat, nextLng, provider);
      }
    },
    [provider, reverseGeocodeCoords]
  );

  const reverseGeocodeRef = useRef(reverseGeocodeCoords);
  useEffect(() => {
    reverseGeocodeRef.current = reverseGeocodeCoords;
  }, [reverseGeocodeCoords]);

  // Initialize Provider A (Google Maps if key exists) or Provider B (Leaflet + OSM)
  useEffect(() => {
    let isMounted = true;
    let resizeTimer = null;
    const {
      hasInitialCoords: mountHasCoords,
      startLat: mountLat,
      startLng: mountLng,
    } = initialMountConfigRef.current;
    const prevAuthFailure = window.gm_authFailure;

    const initLeaflet = () => {
      const container = mapContainerRef.current;
      if (!container || !isMounted) return;

      if (leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
      }
      if (container._leaflet_id) {
        delete container._leaflet_id;
      }
      container.innerHTML = '';

      const initialZoom = mountHasCoords ? 16 : 12;
      const map = L.map(container, {
        center: [mountLat, mountLng],
        zoom: initialZoom,
        zoomControl: true,
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(map);

      const marker = L.marker([mountLat, mountLng], {
        draggable: true,
        icon: createDoorstepDivIcon(),
      }).addTo(map);

      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        setCoords({ lat: pos.lat, lng: pos.lng });
        setConfirmFeedback(false);
        setStatusMessage('');
        reverseGeocodeRef.current(pos.lat, pos.lng, 'leaflet');
      });

      map.on('click', (e) => {
        const { lat, lng } = e.latlng;
        marker.setLatLng([lat, lng]);
        setCoords({ lat, lng });
        setConfirmFeedback(false);
        setStatusMessage('');
        reverseGeocodeRef.current(lat, lng, 'leaflet');
      });

      leafletMapRef.current = map;
      leafletMarkerRef.current = marker;

      resizeTimer = setTimeout(() => {
        if (isMounted && leafletMapRef.current) {
          leafletMapRef.current.invalidateSize();
        }
      }, 150);

      if (mountHasCoords) {
        reverseGeocodeRef.current(mountLat, mountLng, 'leaflet');
      }
    };

    const initGoogle = async () => {
      window.gm_authFailure = () => {
        if (typeof prevAuthFailure === 'function') prevAuthFailure();
        if (!isMounted) return;
        googleMapRef.current = null;
        googleMarkerRef.current = null;
        if (mapContainerRef.current) {
          mapContainerRef.current.innerHTML = '';
        }
        setProvider('leaflet');
      };

      try {
        const gmaps = await loadGoogleMapsScript(GOOGLE_MAPS_API_KEY);
        if (!isMounted || !mapContainerRef.current) return;

        const map = new gmaps.Map(mapContainerRef.current, {
          center: { lat: mountLat, lng: mountLng },
          zoom: mountHasCoords ? 16 : 12,
          streetViewControl: false,
          mapTypeControl: false,
          fullscreenControl: false,
        });

        const marker = new gmaps.Marker({
          position: { lat: mountLat, lng: mountLng },
          map,
          draggable: true,
          title: 'Delivery Doorstep Pin',
        });

        marker.addListener('dragend', (ev) => {
          const lat = ev.latLng.lat();
          const lng = ev.latLng.lng();
          setCoords({ lat, lng });
          setConfirmFeedback(false);
          setStatusMessage('');
          reverseGeocodeRef.current(lat, lng, 'google');
        });

        map.addListener('click', (ev) => {
          const lat = ev.latLng.lat();
          const lng = ev.latLng.lng();
          marker.setPosition({ lat, lng });
          setCoords({ lat, lng });
          setConfirmFeedback(false);
          setStatusMessage('');
          reverseGeocodeRef.current(lat, lng, 'google');
        });

        googleMapRef.current = map;
        googleMarkerRef.current = marker;

        if (mountHasCoords) {
          reverseGeocodeRef.current(mountLat, mountLng, 'google');
        }
      } catch {
        if (!isMounted) return;
        googleMapRef.current = null;
        googleMarkerRef.current = null;
        if (mapContainerRef.current) {
          mapContainerRef.current.innerHTML = '';
        }
        setProvider('leaflet');
      }
    };

    if (provider === 'google' && GOOGLE_MAPS_API_KEY) {
      initGoogle();
    } else {
      initLeaflet();
    }

    return () => {
      isMounted = false;
      window.gm_authFailure = prevAuthFailure;
      if (resizeTimer) clearTimeout(resizeTimer);
      if (reverseAbortRef.current) reverseAbortRef.current.abort();
      if (searchAbortRef.current) searchAbortRef.current.abort();
      if (leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
        leafletMarkerRef.current = null;
      }
      googleMapRef.current = null;
      googleMarkerRef.current = null;
    };
  }, [provider]);

  // Debounced landmark / area search
  useEffect(() => {
    const query = searchQuery.trim();
    if (query.length < 3) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    const timer = setTimeout(async () => {
      if (searchAbortRef.current) {
        searchAbortRef.current.abort();
      }
      const controller = new AbortController();
      searchAbortRef.current = controller;
      setIsSearching(true);

      try {
        if (provider === 'google' && window.google?.maps?.places?.AutocompleteService) {
          const service = new window.google.maps.places.AutocompleteService();
          const predictions = await new Promise((resolve) => {
            service.getPlacePredictions(
              { input: query, componentRestrictions: { country: 'in' } },
              (results, status) => {
                if (status === 'OK' && Array.isArray(results)) {
                  resolve(results);
                } else {
                  resolve([]);
                }
              }
            );
          });
          if (!controller.signal.aborted) {
            setSearchResults(
              predictions.slice(0, 5).map((p) => ({
                id: p.place_id,
                label: p.description,
                placeId: p.place_id,
                source: 'google',
              }))
            );
          }
          return;
        }

        const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=in&limit=5&q=${encodeURIComponent(
          query
        )}`;
        const res = await fetch(url, {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) throw new Error('Search unavailable');
        const list = await res.json();
        if (!controller.signal.aborted && Array.isArray(list)) {
          setSearchResults(
            list.map((item) => ({
              id: String(item.place_id),
              label: item.display_name,
              lat: Number(item.lat),
              lng: Number(item.lon),
              raw: item,
              source: 'nominatim',
            }))
          );
        }
      } catch (err) {
        if (err?.name !== 'AbortError') {
          setSearchResults([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSearching(false);
        }
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [searchQuery, provider]);

  const handleSelectSearchResult = (item) => {
    setSearchResults([]);
    setSearchQuery(item.label);
    setErrorMessage('');
    setStatusMessage('');

    if (item.source === 'google' && window.google?.maps?.Geocoder) {
      const geocoder = new window.google.maps.Geocoder();
      geocoder.geocode({ placeId: item.placeId }, (results, status) => {
        if (status === 'OK' && results?.[0]?.geometry?.location) {
          const loc = results[0].geometry.location;
          const lat = loc.lat();
          const lng = loc.lng();
          movePinTo(lat, lng, 16, false);
          const parsed = parseGoogleGeocodeResult(results[0]);
          setResolvedAddress({ ...parsed, latitude: lat, longitude: lng });
        }
      });
      return;
    }

    if (Number.isFinite(item.lat) && Number.isFinite(item.lng)) {
      movePinTo(item.lat, item.lng, 16, false);
      const parsed = parseNominatimResult(item.raw);
      setResolvedAddress({ ...parsed, latitude: item.lat, longitude: item.lng });
    }
  };

  const handleUseCurrentLocation = () => {
    setErrorMessage('');
    setStatusMessage('');
    setConfirmFeedback(false);

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setErrorMessage(
        'Your browser does not support GPS location detection. Please search your area or click directly on the map.'
      );
      return;
    }

    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setErrorMessage(
        'Live GPS detection requires HTTPS or localhost. Please search your landmark or drop a pin manually on the map.'
      );
      return;
    }

    setIsDetectingGps(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setIsDetectingGps(false);
        const { latitude, longitude } = position.coords;
        setStatusMessage('GPS location detected. Drag the pin if needed to fine-tune your doorstep.');
        movePinTo(latitude, longitude, 17, true);
      },
      (geoErr) => {
        setIsDetectingGps(false);
        if (geoErr?.code === 1) {
          setErrorMessage(
            'Location permission denied. Enable location access in browser settings or drop a pin manually on the map.'
          );
        } else if (geoErr?.code === 2) {
          setErrorMessage(
            'Location signal unavailable right now. Please retry or search your area on the map.'
          );
        } else if (geoErr?.code === 3) {
          setErrorMessage(
            'GPS detection timed out. Please retry or click on the map to place your delivery pin.'
          );
        } else {
          setErrorMessage(
            'Unable to detect your current location. You can still search or drop a pin on the map.'
          );
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const handleConfirmLocation = () => {
    if (!coords) return;
    const payload = {
      streetAddress: resolvedAddress?.streetAddress || '',
      city: resolvedAddress?.city || '',
      state: resolvedAddress?.state || '',
      pincode: resolvedAddress?.pincode || '',
      landmark: resolvedAddress?.landmark || '',
      latitude: Number(coords.lat.toFixed(6)),
      longitude: Number(coords.lng.toFixed(6)),
    };
    setConfirmFeedback(true);
    setStatusMessage('Address fields updated from pinned map location.');
    onConfirmLocation?.(payload);
  };

  return (
    <div className="bg-white border border-gray-200 rounded-xs p-3 sm:p-3.5 space-y-3">
      {/* Header & GPS Action */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="w-7 h-7 rounded-full bg-blue-50 text-sk-navy flex items-center justify-center shrink-0">
            <Navigation className="w-3.5 h-3.5" />
          </span>
          <div>
            <h5 className="text-xs font-bold text-gray-900">Pin Your Delivery Doorstep</h5>
            <p className="text-[10px] text-sk-muted">
              Click map, drag pin, or use live GPS ({provider === 'google' ? 'Google Maps' : 'OpenStreetMap'})
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleUseCurrentLocation}
          disabled={isDetectingGps}
          className="inline-flex items-center gap-1.5 bg-sk-navy hover:bg-sk-navy-dark text-white text-[11px] font-bold px-3 py-2 rounded-xs transition shadow-xs cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {isDetectingGps ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Detecting location...</span>
            </>
          ) : (
            <>
              <Crosshair className="w-3.5 h-3.5" />
              <span>Use My Current Location</span>
            </>
          )}
        </button>
      </div>

      {/* Landmark / Area Search */}
      <div className="relative">
        <label htmlFor="checkout-map-search" className="sr-only">
          Search landmark, street, or area
        </label>
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-sk-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            id="checkout-map-search"
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search area, sector, or landmark (e.g. Connaught Place, Knowledge Park)"
            className="w-full pl-8 pr-8 py-2 border border-gray-300 rounded-xs text-xs bg-white text-gray-900 focus:outline-none focus:ring-1 focus:ring-sk-navy focus:border-sk-navy"
          />
          {isSearching && (
            <Loader2 className="w-3.5 h-3.5 text-sk-navy animate-spin absolute right-2.5 top-1/2 -translate-y-1/2" />
          )}
        </div>

        {searchResults.length > 0 && (
          <ul
            role="listbox"
            aria-label="Location search suggestions"
            className="absolute z-20 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xs shadow-lg max-h-44 overflow-y-auto divide-y divide-gray-100"
          >
            {searchResults.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => handleSelectSearchResult(item)}
                  className="w-full text-left px-3 py-2 text-[11px] text-gray-800 hover:bg-blue-50 flex items-start gap-2 cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5 text-sk-navy shrink-0 mt-0.5" />
                  <span className="line-clamp-2">{item.label}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Inline Error / Status Banners */}
      {errorMessage && (
        <div
          role="alert"
          className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-medium rounded-xs flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      {statusMessage && !errorMessage && (
        <div
          role="status"
          className="p-2 bg-blue-50 border border-blue-200 text-sk-navy text-[11px] font-medium rounded-xs flex items-start gap-2"
        >
          <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Map Canvas */}
      <div className="relative w-full h-56 sm:h-64 rounded-xs overflow-hidden border border-gray-300 bg-gray-100 z-0">
        <div
          ref={mapContainerRef}
          aria-label="Interactive delivery location map"
          className="w-full h-full"
        />
      </div>

      {/* Live Resolved Address Preview & Confirm CTA */}
      <div className="bg-gray-50 border border-gray-200 rounded-xs p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="text-[11px] min-w-0 space-y-0.5">
          {isReverseGeocoding ? (
            <span className="inline-flex items-center gap-1.5 text-sk-navy font-semibold">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Resolving address from pinned location...
            </span>
          ) : coords ? (
            <>
              <div className="font-bold text-gray-900 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-sk-green shrink-0" />
                <span className="truncate">
                  {resolvedAddress?.formatted ||
                    `Selected Pin (${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)})`}
                </span>
              </div>
              <p className="text-[10px] text-sk-muted font-mono">
                Coordinates: {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}
                {resolvedAddress?.pincode ? ` • PIN ${resolvedAddress.pincode}` : ''}
              </p>
            </>
          ) : (
            <span className="text-sk-muted">
              Click on the map, search an area, or click &ldquo;Use My Current Location&rdquo; to drop your pin.
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={handleConfirmLocation}
          disabled={!coords || isReverseGeocoding}
          className={`shrink-0 inline-flex items-center justify-center gap-1.5 text-[11px] font-bold px-3.5 py-2 rounded-xs transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
            confirmFeedback
              ? 'bg-sk-green text-white'
              : 'bg-sk-orange hover:bg-sk-orange-hover text-white shadow-xs'
          }`}
        >
          <Check className="w-3.5 h-3.5" />
          <span>{confirmFeedback ? 'Location Applied' : 'Confirm Location & Auto-Fill'}</span>
        </button>
      </div>
    </div>
  );
}
