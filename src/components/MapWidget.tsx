import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  APILoadingStatus,
  AdvancedMarker,
  ColorScheme,
  Map as GoogleMap,
  Pin,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  List,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Navigation,
  Play,
  RotateCcw,
  Search,
  Speech,
  Square,
  TrafficCone,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAppState } from '../context/AppStateContext';
import { NavVoiceService } from '../services/navVoiceService';

interface LatLng {
  lat: number;
  lng: number;
}

interface LocationSelection {
  label: string;
  address?: string;
  location?: LatLng;
  place?: google.maps.places.Place;
  isGps?: boolean;
}

interface RouteStepItem {
  instruction: string;
  distanceLabel: string;
  durationLabel: string;
  maneuver: string;
  endLocation?: LatLng;
}

interface ComputedRouteState {
  route: google.maps.routes.Route;
  originLabel: string;
  destinationLabel: string;
  originPosition?: LatLng;
  destinationPosition?: LatLng;
  distanceLabel: string;
  durationLabel: string;
  durationMillis: number;
  summary: string;
  steps: RouteStepItem[];
  path: LatLng[];
}

type ActiveInputField = 'origin' | 'destination';

const DEFAULT_START: LatLng = { lat: 37.7749, lng: -122.4194 };

function computeBearing(from: LatLng, to: LatLng): number {
  const lat1 = (from.lat * Math.PI) / 180;
  const lat2 = (to.lat * Math.PI) / 180;
  const dLng = ((to.lng - from.lng) * Math.PI) / 180;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function haversineMeters(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function formatDistanceFallback(meters?: number): string {
  if (typeof meters !== 'number' || meters <= 0) return '';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function formatDurationFallback(millis?: number | null): string {
  if (typeof millis !== 'number' || millis <= 0) return '';
  const totalMins = Math.max(1, Math.round(millis / 60000));
  if (totalMins < 60) return `${totalMins} min`;
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return mins > 0 ? `${hrs} hr ${mins} min` : `${hrs} hr`;
}

function formatEtaClock(durationMillis: number): string {
  if (!durationMillis || durationMillis <= 0) return '';
  const arrival = new Date(Date.now() + durationMillis);
  return arrival.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function isQuotaError(err: unknown): boolean {
  const msg = String(err ?? '');
  return (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('429')
  );
}

function formatMapsApiError(err: unknown, context: 'places' | 'routes'): string {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const upper = msg.toUpperCase();
  if (
    upper.includes('REQUEST_DENIED') ||
    upper.includes('NOT_ACTIVATED') ||
    upper.includes('PERMISSION_DENIED') ||
    upper.includes('FORBIDDEN') ||
    upper.includes('403')
  ) {
    return context === 'places'
      ? 'Enable "Places API (New)" on your Google Cloud API key to search places.'
      : 'Enable "Routes API" on your Google Cloud API key to calculate directions.';
  }
  if (isQuotaError(err)) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    return 'Google Maps Platform daily quota reached for this key.';
  }
  return msg || 'Unable to complete request. Check connection or API key.';
}

function renderManeuverIcon(maneuver: string, className = 'w-5 h-5') {
  const m = maneuver.toUpperCase();
  if (m.includes('UTURN')) return <RotateCcw className={className} />;
  if (m.includes('LEFT')) return <CornerUpLeft className={className} />;
  if (m.includes('RIGHT')) return <CornerUpRight className={className} />;
  if (m.includes('DESTINATION') || m.includes('ARRIVE')) {
    return <Flag className={className} />;
  }
  return <ArrowUp className={className} />;
}

const MapStatusWatcher: React.FC<{
  onStatusChange: (status: APILoadingStatus) => void;
}> = ({ onStatusChange }) => {
  const status = useApiLoadingStatus();
  useEffect(() => {
    onStatusChange(status);
  }, [status, onStatusChange]);
  return null;
};

const MapSdkBridge: React.FC<{
  trafficEnabled: boolean;
  vehiclePosition: LatLng;
  vehicleBearing: number;
  recenterSignal: number;
  isNavigating: boolean;
  activeRoute: ComputedRouteState | null;
  onLibrariesReady: (libs: {
    map: google.maps.Map | null;
    placesLib: google.maps.PlacesLibrary | null;
    routesLib: google.maps.RoutesLibrary | null;
  }) => void;
}> = ({
  trafficEnabled,
  vehiclePosition,
  vehicleBearing,
  recenterSignal,
  isNavigating,
  activeRoute,
  onLibrariesReady,
}) => {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');
  const placesLib = useMapsLibrary('places');
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);

  useEffect(() => {
    onLibrariesReady({ map, placesLib, routesLib });
  }, [map, placesLib, routesLib, onLibrariesReady]);

  useEffect(() => {
    if (!map || !mapsLib) return;
    const trafficLayer = new mapsLib.TrafficLayer();
    trafficLayer.setMap(trafficEnabled ? map : null);
    return () => {
      trafficLayer.setMap(null);
    };
  }, [map, mapsLib, trafficEnabled]);

  // Render active route polyline using native Route.createPolylines()
  useEffect(() => {
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];

    if (!map || !activeRoute?.route) return;

    const newPolylines = activeRoute.route.createPolylines();
    newPolylines.forEach((p) => {
      p.setOptions({
        strokeColor: '#38BDF8',
        strokeOpacity: 0.95,
        strokeWeight: 6,
      });
      p.setMap(map);
    });
    polylinesRef.current = newPolylines;

    if (!isNavigating && activeRoute.route.viewport) {
      map.fitBounds(activeRoute.route.viewport, 48);
    }

    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, [map, activeRoute, isNavigating]);

  // Follow vehicle during active navigation
  useEffect(() => {
    if (!map || !isNavigating) return;
    try {
      map.panTo(vehiclePosition);
      map.setHeading(vehicleBearing);
    } catch {
      // Ignore transient camera errors
    }
  }, [map, isNavigating, vehiclePosition, vehicleBearing]);

  // Explicit recenter button
  useEffect(() => {
    if (!map || recenterSignal === 0) return;
    try {
      map.panTo(vehiclePosition);
      map.setZoom(16.5);
      map.setTilt(45);
      map.setHeading(vehicleBearing);
    } catch {
      // Ignore transient camera errors
    }
  }, [map, recenterSignal, vehiclePosition, vehicleBearing]);

  return null;
};

export const MapWidget: React.FC<{ isFullscreen?: boolean }> = ({
  isFullscreen = false,
}) => {
  const {
    settingsLoaded,
    hasMapsApiKey,
    mapsApiKey,
    openSettings,
    setNavigationSpeaking,
    showToast,
  } = useAppState();

  const [trafficEnabled, setTrafficEnabled] = useState(true);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [isNavigating, setIsNavigating] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);
  const [driveStep, setDriveStep] = useState(0);
  const [showStepsDrawer, setShowStepsDrawer] = useState(false);

  const [gpsPosition, setGpsPosition] = useState<LatLng | null>(null);
  const [vehiclePosition, setVehiclePosition] = useState<LatLng>(DEFAULT_START);
  const [vehicleBearing, setVehicleBearing] = useState(0);
  const [recenterSignal, setRecenterSignal] = useState(0);
  const [loadingStatus, setLoadingStatus] = useState<APILoadingStatus>(
    APILoadingStatus.NOT_LOADED,
  );
  const [quotaOrAuthFallback, setQuotaOrAuthFallback] = useState(false);

  // Android Auto Search & Route Planner state
  const [showPlanner, setShowPlanner] = useState(false);
  const [activeField, setActiveField] =
    useState<ActiveInputField>('destination');
  const [originText, setOriginText] = useState('Your location');
  const [destinationText, setDestinationText] = useState('');
  const [originSelection, setOriginSelection] =
    useState<LocationSelection | null>(null);
  const [destinationSelection, setDestinationSelection] =
    useState<LocationSelection | null>(null);

  const [suggestions, setSuggestions] = useState<
    google.maps.places.AutocompleteSuggestion[]
  >([]);
  const [isFetchingSuggestions, setIsFetchingSuggestions] = useState(false);
  const [isComputingRoute, setIsComputingRoute] = useState(false);
  const [plannerError, setPlannerError] = useState<string | null>(null);
  const [plannedRoute, setPlannedRoute] = useState<ComputedRouteState | null>(
    null,
  );

  const mapRef = useRef<google.maps.Map | null>(null);
  const placesLibRef = useRef<google.maps.PlacesLibrary | null>(null);
  const routesLibRef = useRef<google.maps.RoutesLibrary | null>(null);
  const sessionTokenRef =
    useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const destInputRef = useRef<HTMLInputElement | null>(null);
  const simTimerRef = useRef<number | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const voiceServiceRef = useRef<NavVoiceService | null>(null);
  const hasCenteredInitialGpsRef = useRef(false);

  const handleLibrariesReady = useCallback(
    (libs: {
      map: google.maps.Map | null;
      placesLib: google.maps.PlacesLibrary | null;
      routesLib: google.maps.RoutesLibrary | null;
    }) => {
      mapRef.current = libs.map;
      placesLibRef.current = libs.placesLib;
      routesLibRef.current = libs.routesLib;
    },
    [],
  );

  // Initialize TTS voice guidance
  useEffect(() => {
    const service = new NavVoiceService((speaking) => {
      setNavigationSpeaking(speaking);
    });
    voiceServiceRef.current = service;
    return () => {
      if (simTimerRef.current !== null) {
        window.clearInterval(simTimerRef.current);
      }
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
      service.dispose();
    };
  }, [setNavigationSpeaking]);

  useEffect(() => {
    const handleQuotaExceeded = () => setQuotaOrAuthFallback(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    };
  }, []);

  useEffect(() => {
    setQuotaOrAuthFallback(false);
  }, [mapsApiKey]);

  // Initial GPS lookup so "Your location" centers on the user's real position
  const requestCurrentGps = useCallback((recenterCamera = true) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords: LatLng = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        setGpsPosition(coords);
        setVehiclePosition(coords);
        if (typeof pos.coords.heading === 'number' && !Number.isNaN(pos.coords.heading)) {
          setVehicleBearing(pos.coords.heading);
        }
        setOriginSelection((prev) =>
          prev && !prev.isGps
            ? prev
            : { label: 'Your location', location: coords, isGps: true },
        );
        if (recenterCamera && mapRef.current) {
          mapRef.current.panTo(coords);
          mapRef.current.setZoom(15.5);
        }
      },
      () => {
        // Silent fallback if location permission is denied or unavailable
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 },
    );
  }, []);

  useEffect(() => {
    if (!hasMapsApiKey || loadingStatus !== APILoadingStatus.LOADED) return;
    if (hasCenteredInitialGpsRef.current) return;
    hasCenteredInitialGpsRef.current = true;
    requestCurrentGps(true);
  }, [hasMapsApiKey, loadingStatus, requestCurrentGps]);

  const speakInstruction = useCallback(
    (text: string) => {
      if (!voiceEnabled || !text) return;
      voiceServiceRef.current?.speak(text);
    },
    [voiceEnabled],
  );

  // Live Autocomplete via Places API (New) AutocompleteSuggestion + SessionToken
  const activeQuery =
    activeField === 'origin' ? originText : destinationText;

  useEffect(() => {
    if (!showPlanner || isNavigating) return;
    const placesLib = placesLibRef.current;
    const trimmed = activeQuery.trim();

    if (
      !placesLib ||
      !trimmed ||
      (activeField === 'origin' &&
        originSelection?.isGps &&
        trimmed === 'Your location')
    ) {
      setSuggestions([]);
      setIsFetchingSuggestions(false);
      return;
    }

    const timer = window.setTimeout(() => {
      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      const request: google.maps.places.AutocompleteRequest = {
        input: trimmed,
        sessionToken: sessionTokenRef.current,
      };

      const bounds = mapRef.current?.getBounds();
      if (bounds) {
        request.locationBias = bounds.toJSON();
      }

      setIsFetchingSuggestions(true);
      AutocompleteSuggestion.fetchAutocompleteSuggestions(request)
        .then((res) => {
          setSuggestions((res.suggestions ?? []).slice(0, 5));
          setPlannerError(null);
        })
        .catch((err: unknown) => {
          setSuggestions([]);
          setPlannerError(formatMapsApiError(err, 'places'));
        })
        .finally(() => {
          setIsFetchingSuggestions(false);
        });
    }, 220);

    return () => window.clearTimeout(timer);
  }, [
    showPlanner,
    isNavigating,
    activeQuery,
    activeField,
    originSelection?.isGps,
  ]);

  const computeDirections = useCallback(
    async (origin: LocationSelection, destination: LocationSelection) => {
      const routesLib = routesLibRef.current;
      if (!routesLib) {
        setPlannerError('Routes library is still loading. Try again in a moment.');
        return;
      }

      const originTarget =
        origin.place ?? origin.location ?? origin.label.trim();
      const destTarget =
        destination.place ?? destination.location ?? destination.label.trim();

      if (!originTarget || !destTarget) {
        setPlannerError('Enter both a start location and a destination.');
        return;
      }

      setIsComputingRoute(true);
      setPlannerError(null);

      try {
        const request: google.maps.routes.ComputeRoutesRequest = {
          origin: originTarget,
          destination: destTarget,
          travelMode: 'DRIVING',
          routingPreference: 'TRAFFIC_AWARE',
          fields: [
            'path',
            'distanceMeters',
            'durationMillis',
            'viewport',
            'legs',
            'localizedValues',
            'description',
          ],
        };

        const { routes } = await routesLib.Route.computeRoutes(request);
        if (!routes || routes.length === 0) {
          setPlannedRoute(null);
          setPlannerError('No driving route found between these locations.');
          return;
        }

        const primary = routes[0];
        const leg = primary.legs?.[0];
        const steps: RouteStepItem[] = (leg?.steps ?? []).map((step) => ({
          instruction:
            step.instructions?.trim() || 'Continue along the route',
          distanceLabel:
            step.localizedValues?.distance ||
            formatDistanceFallback(step.distanceMeters),
          durationLabel:
            step.localizedValues?.staticDuration ||
            formatDurationFallback(step.staticDurationMillis),
          maneuver: step.maneuver || 'STRAIGHT',
          endLocation: step.endLocation
            ? { lat: step.endLocation.lat, lng: step.endLocation.lng }
            : undefined,
        }));

        if (steps.length === 0) {
          steps.push({
            instruction: `Drive to ${destination.label}`,
            distanceLabel:
              primary.localizedValues?.distance ||
              formatDistanceFallback(primary.distanceMeters),
            durationLabel:
              primary.localizedValues?.duration ||
              formatDurationFallback(primary.durationMillis),
            maneuver: 'DESTINATION',
            endLocation: destination.location,
          });
        }

        const path: LatLng[] = (primary.path ?? []).map((pt) => ({
          lat: pt.lat,
          lng: pt.lng,
        }));

        const originPos =
          origin.location ??
          (leg?.startLocation
            ? { lat: leg.startLocation.lat, lng: leg.startLocation.lng }
            : path[0]);
        const destPos =
          destination.location ??
          (leg?.endLocation
            ? { lat: leg.endLocation.lat, lng: leg.endLocation.lng }
            : path[path.length - 1]);

        setPlannedRoute({
          route: primary,
          originLabel: origin.label,
          destinationLabel: destination.label,
          originPosition: originPos,
          destinationPosition: destPos,
          distanceLabel:
            primary.localizedValues?.distance ||
            formatDistanceFallback(primary.distanceMeters),
          durationLabel:
            primary.localizedValues?.duration ||
            formatDurationFallback(primary.durationMillis),
          durationMillis: primary.durationMillis ?? 0,
          summary: primary.description || '',
          steps,
          path,
        });
      } catch (err: unknown) {
        setPlannedRoute(null);
        setPlannerError(formatMapsApiError(err, 'routes'));
      } finally {
        setIsComputingRoute(false);
      }
    },
    [],
  );

  const resolveDefaultOrigin = useCallback((): LocationSelection => {
    if (originSelection && (originSelection.location || originSelection.place)) {
      return originSelection;
    }
    const trimmedOrigin = originText.trim();
    if (
      (!trimmedOrigin || trimmedOrigin.toLowerCase() === 'your location') &&
      gpsPosition
    ) {
      return { label: 'Your location', location: gpsPosition, isGps: true };
    }
    if (trimmedOrigin && trimmedOrigin.toLowerCase() !== 'your location') {
      return { label: trimmedOrigin };
    }
    return {
      label: gpsPosition ? 'Your location' : 'Current map center',
      location: gpsPosition ?? vehiclePosition,
      isGps: Boolean(gpsPosition),
    };
  }, [originSelection, originText, gpsPosition, vehiclePosition]);

  const handleSelectSuggestion = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      const pred = suggestion.placePrediction;
      if (!pred) return;

      const label =
        pred.mainText?.text || pred.text?.text || 'Selected location';
      const place = pred.toPlace();

      try {
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location', 'viewport'],
        });
      } catch (err: unknown) {
        setPlannerError(formatMapsApiError(err, 'places'));
        return;
      } finally {
        sessionTokenRef.current = null;
        setSuggestions([]);
      }

      const loc = place.location
        ? { lat: place.location.lat(), lng: place.location.lng() }
        : undefined;
      const selection: LocationSelection = {
        label: place.displayName || label,
        address: place.formattedAddress || undefined,
        location: loc,
        place,
        isGps: false,
      };

      if (activeField === 'origin') {
        setOriginSelection(selection);
        setOriginText(selection.label);
        if (destinationSelection || destinationText.trim()) {
          const dest = destinationSelection ?? { label: destinationText.trim() };
          void computeDirections(selection, dest);
        } else {
          setActiveField('destination');
          destInputRef.current?.focus();
        }
      } else {
        setDestinationSelection(selection);
        setDestinationText(selection.label);
        const orig = resolveDefaultOrigin();
        if (!originSelection) {
          setOriginSelection(orig);
          setOriginText(orig.label);
        }
        if (loc && mapRef.current) {
          mapRef.current.panTo(loc);
        }
        void computeDirections(orig, selection);
      }
    },
    [
      activeField,
      destinationSelection,
      destinationText,
      originSelection,
      resolveDefaultOrigin,
      computeDirections,
    ],
  );

  const handlePlannerSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (suggestions.length > 0) {
      await handleSelectSuggestion(suggestions[0]);
      return;
    }

    const orig = resolveDefaultOrigin();
    const destText = destinationText.trim();
    if (!destText && !destinationSelection) {
      setPlannerError('Enter a destination to get directions.');
      return;
    }

    const dest: LocationSelection = destinationSelection ?? { label: destText };
    if (
      orig.label === 'Your location' &&
      !gpsPosition &&
      originText.trim().toLowerCase() === 'your location'
    ) {
      setPlannerError(
        'Location permission unavailable — type a Start address or allow GPS.',
      );
      return;
    }
    void computeDirections(orig, dest);
  };

  const swapOriginAndDestination = () => {
    const nextOriginText = destinationText;
    const nextOriginSel = destinationSelection;
    const nextDestText = originText;
    const nextDestSel = originSelection;

    setOriginText(nextOriginText);
    setOriginSelection(nextOriginSel);
    setDestinationText(nextDestText);
    setDestinationSelection(nextDestSel);
    setSuggestions([]);

    if (nextOriginSel && nextDestSel) {
      void computeDirections(nextOriginSel, nextDestSel);
    }
  };

  const stopNavigation = useCallback(() => {
    if (simTimerRef.current !== null) {
      window.clearInterval(simTimerRef.current);
      simTimerRef.current = null;
    }
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    voiceServiceRef.current?.stop();
    setIsNavigating(false);
    setIsSimulating(false);
    setShowStepsDrawer(false);
    setDriveStep(0);
    if (gpsPosition) {
      setVehiclePosition(gpsPosition);
    }
  }, [gpsPosition]);

  const startNavigation = useCallback(
    (simulateDrive: boolean) => {
      if (!plannedRoute) {
        setShowPlanner(true);
        return;
      }

      if (simTimerRef.current !== null) {
        window.clearInterval(simTimerRef.current);
        simTimerRef.current = null;
      }
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }

      const startPos =
        plannedRoute.originPosition ?? plannedRoute.path[0] ?? vehiclePosition;
      const nextPos = plannedRoute.path[1] ?? plannedRoute.destinationPosition;
      const initialBearing = nextPos
        ? computeBearing(startPos, nextPos)
        : vehicleBearing;

      setShowPlanner(false);
      setSuggestions([]);
      setIsNavigating(true);
      setIsSimulating(simulateDrive);
      setDriveStep(0);
      setVehiclePosition(startPos);
      setVehicleBearing(initialBearing);

      if (mapRef.current) {
        mapRef.current.panTo(startPos);
        mapRef.current.setZoom(17);
        mapRef.current.setTilt(45);
        mapRef.current.setHeading(initialBearing);
      }

      if (plannedRoute.steps[0]) {
        speakInstruction(plannedRoute.steps[0].instruction);
      }

      if (simulateDrive && plannedRoute.path.length > 1) {
        const pathPts = plannedRoute.path;
        const stepCount = Math.max(1, plannedRoute.steps.length);
        let idx = 0;
        let lastSpokenStep = 0;

        simTimerRef.current = window.setInterval(() => {
          const next = idx + 1;
          if (next >= pathPts.length) {
            if (simTimerRef.current !== null) {
              window.clearInterval(simTimerRef.current);
              simTimerRef.current = null;
            }
            setIsSimulating(false);
            const finalStepIdx = stepCount - 1;
            setDriveStep(finalStepIdx);
            speakInstruction(`Arrived at ${plannedRoute.destinationLabel}`);
            return;
          }
          const from = pathPts[idx];
          const to = pathPts[next];
          idx = next;
          setVehiclePosition(to);
          setVehicleBearing(computeBearing(from, to));

          const progressRatio = next / (pathPts.length - 1);
          const mappedStep = Math.min(
            stepCount - 1,
            Math.floor(progressRatio * stepCount),
          );
          if (mappedStep !== lastSpokenStep) {
            lastSpokenStep = mappedStep;
            setDriveStep(mappedStep);
            speakInstruction(plannedRoute.steps[mappedStep]?.instruction ?? '');
          }
        }, 1200);
        return;
      }

      // Live GPS watch during real-world driving
      if (typeof navigator !== 'undefined' && navigator.geolocation) {
        watchIdRef.current = navigator.geolocation.watchPosition(
          (pos) => {
            const nextPosGps: LatLng = {
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
            };
            setGpsPosition(nextPosGps);
            setVehiclePosition((prev) => {
              const heading =
                typeof pos.coords.heading === 'number' &&
                !Number.isNaN(pos.coords.heading)
                  ? pos.coords.heading
                  : haversineMeters(prev, nextPosGps) > 3
                    ? computeBearing(prev, nextPosGps)
                    : vehicleBearing;
              setVehicleBearing(heading);
              return nextPosGps;
            });

            setDriveStep((currentIdx) => {
              const step = plannedRoute.steps[currentIdx];
              if (
                step?.endLocation &&
                currentIdx + 1 < plannedRoute.steps.length &&
                haversineMeters(nextPosGps, step.endLocation) < 45
              ) {
                const nextIdx = currentIdx + 1;
                speakInstruction(plannedRoute.steps[nextIdx]?.instruction ?? '');
                return nextIdx;
              }
              return currentIdx;
            });
          },
          () => {
            // Keep manual/HUD controls working if GPS temporarily drops
          },
          { enableHighAccuracy: true, maximumAge: 3000 },
        );
      }
    },
    [plannedRoute, vehiclePosition, vehicleBearing, speakInstruction],
  );

  const recenterDriveCamera = useCallback(() => {
    if (!isNavigating) {
      requestCurrentGps(true);
    }
    setRecenterSignal((prev) => prev + 1);
  }, [isNavigating, requestCurrentGps]);

  const currentStep = plannedRoute?.steps[driveStep];
  const nextStep = plannedRoute?.steps[driveStep + 1];
  const etaClock = useMemo(
    () => (plannedRoute ? formatEtaClock(plannedRoute.durationMillis) : ''),
    [plannedRoute],
  );

  if (!settingsLoaded) {
    return (
      <div className="w-full h-full bg-[#0F172A] flex items-center justify-center">
        <div className="w-6 h-6 border-2 border-[#38BDF8] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!hasMapsApiKey) {
    return (
      <div className="w-full h-full bg-[#0F172A] p-4 flex items-center justify-center">
        <div className="flex flex-col items-center text-center max-w-xs">
          <MapIcon className="w-9 h-9 text-[#94A3B8]" />
          <p className="mt-3 text-[13px] font-medium text-[#E2E8F0]">
            Add Google Maps API key in Settings
          </p>
          <button
            type="button"
            onClick={openSettings}
            className="mt-3 px-4 py-1.5 rounded-lg border border-[#334155] text-[#38BDF8] text-xs font-medium hover:bg-[#1E293B]/60 transition-colors cursor-pointer"
          >
            Open Settings
          </button>
        </div>
      </div>
    );
  }

  const mapsFailed =
    quotaOrAuthFallback ||
    loadingStatus === APILoadingStatus.FAILED ||
    loadingStatus === APILoadingStatus.AUTH_FAILURE;
  const mapsReady = !mapsFailed && loadingStatus === APILoadingStatus.LOADED;

  return (
    <div className="relative w-full h-full bg-[#121824] overflow-hidden select-none">
      {/* Live Google Map via @vis.gl/react-google-maps */}
      {!mapsFailed && (
        <APIProvider
          apiKey={mapsApiKey}
          libraries={['maps', 'marker', 'places', 'routes']}
          language="en"
          onError={() => setQuotaOrAuthFallback(true)}
        >
          <MapStatusWatcher onStatusChange={setLoadingStatus} />
          <div className="w-full h-full">
            <GoogleMap
              className="w-full h-full"
              mapId="DEMO_MAP_ID"
              colorScheme={ColorScheme.DARK}
              defaultCenter={gpsPosition ?? DEFAULT_START}
              defaultZoom={15.5}
              defaultTilt={45}
              defaultHeading={0}
              gestureHandling="greedy"
              disableDefaultUI
              rotateControl={isFullscreen}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            >
              <MapSdkBridge
                trafficEnabled={trafficEnabled}
                vehiclePosition={vehiclePosition}
                vehicleBearing={vehicleBearing}
                recenterSignal={recenterSignal}
                isNavigating={isNavigating}
                activeRoute={plannedRoute}
                onLibrariesReady={handleLibrariesReady}
              />

              {/* Vehicle puck */}
              <AdvancedMarker
                position={vehiclePosition}
                anchorLeft="-50%"
                anchorTop="-50%"
                title="Vehicle position"
              >
                <div
                  className="relative flex items-center justify-center w-8 h-8 pointer-events-none"
                  style={{ transform: `rotate(${vehicleBearing}deg)` }}
                >
                  <div className="absolute inset-0 rounded-full bg-[#38BDF8]/25" />
                  <svg
                    width="22"
                    height="22"
                    viewBox="0 0 24 24"
                    className="relative drop-shadow"
                  >
                    <polygon
                      points="12,2 20,20 12,15 4,20"
                      fill="#38BDF8"
                      stroke="#0B0F17"
                      strokeWidth="2"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
              </AdvancedMarker>

              {/* Origin Pin (when custom start differs from live puck) */}
              {plannedRoute?.originPosition && !originSelection?.isGps && (
                <AdvancedMarker
                  position={plannedRoute.originPosition}
                  title={`Start: ${plannedRoute.originLabel}`}
                >
                  <Pin
                    background="#38BDF8"
                    borderColor="#0B0F17"
                    glyphColor="#0B0F17"
                  />
                </AdvancedMarker>
              )}

              {/* Destination Pin */}
              {plannedRoute?.destinationPosition && (
                <AdvancedMarker
                  position={plannedRoute.destinationPosition}
                  title={`Destination: ${plannedRoute.destinationLabel}`}
                >
                  <Pin
                    background="#10B981"
                    borderColor="#0B0F17"
                    glyphColor="#0B0F17"
                  />
                </AdvancedMarker>
              )}
            </GoogleMap>
          </div>
        </APIProvider>
      )}

      {/* Automotive dark map fallback while SDK loads or if quota/auth fails */}
      {!mapsReady && (
        <div className="absolute inset-0">
          <DarkAutomotiveMapFallback
            driveStep={driveStep}
            isNavigating={isNavigating}
            trafficEnabled={trafficEnabled}
            vehicleBearing={vehicleBearing}
          />
          {mapsFailed && (
            <div className="absolute bottom-3 left-3 right-14 z-10 px-3 py-2 rounded-lg bg-[#131923]/95 border border-[#F59E0B]/40 text-[11px] text-[#FDE68A]">
              Google Maps could not authenticate — check your API key or
              Websites referrer (`https://localhost/*`) in Settings.
            </div>
          )}
        </div>
      )}

      {/* TOP HUD: Android Auto Turn Banner OR Destination/Start Search Planner */}
      <div className="absolute top-2.5 left-2.5 right-2.5 z-20 pointer-events-none">
        {isNavigating && currentStep ? (
          <div className="pointer-events-auto space-y-1.5">
            <div className="flex items-center gap-2.5 bg-[#0F5132] rounded-xl px-3 py-2.5 shadow-xl border border-[#10B981]/30">
              <div className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center text-white shrink-0">
                {renderManeuverIcon(currentStep.maneuver, 'w-5 h-5')}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 text-[11px] font-semibold text-[#A7F3D0]">
                  <span>{currentStep.distanceLabel || 'Next turn'}</span>
                  {isSimulating && (
                    <span className="px-1.5 py-0.5 rounded bg-black/25 text-[10px]">
                      Demo
                    </span>
                  )}
                </div>
                <div className="text-[13px] font-semibold text-white leading-snug line-clamp-2">
                  {currentStep.instruction}
                </div>
                {nextStep && (
                  <div className="text-[10px] text-[#A7F3D0]/90 truncate mt-0.5">
                    Then: {nextStep.instruction}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {plannedRoute && plannedRoute.steps.length > 1 && (
                  <>
                    <button
                      type="button"
                      title="Previous step"
                      disabled={driveStep === 0}
                      onClick={() => {
                        const prev = Math.max(0, driveStep - 1);
                        setDriveStep(prev);
                        speakInstruction(
                          plannedRoute.steps[prev]?.instruction ?? '',
                        );
                      }}
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-white/85 hover:bg-white/10 disabled:opacity-30 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      title="Next step"
                      disabled={driveStep >= plannedRoute.steps.length - 1}
                      onClick={() => {
                        const next = Math.min(
                          plannedRoute.steps.length - 1,
                          driveStep + 1,
                        );
                        setDriveStep(next);
                        speakInstruction(
                          plannedRoute.steps[next]?.instruction ?? '',
                        );
                      }}
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-white/85 hover:bg-white/10 disabled:opacity-30 cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  title="All turn steps"
                  onClick={() => setShowStepsDrawer((prev) => !prev)}
                  className={`w-8 h-8 rounded-lg flex items-center justify-center text-white hover:bg-white/10 transition-colors cursor-pointer ${
                    showStepsDrawer ? 'bg-white/15' : ''
                  }`}
                >
                  <List className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  title="Speak current direction"
                  onClick={() => speakInstruction(currentStep.instruction)}
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <Speech className="w-4 h-4" />
                </button>
              </div>
            </div>

            {showStepsDrawer && plannedRoute && (
              <div className="bg-[#131923]/96 border border-[#232C3B] rounded-xl p-2 max-h-44 overflow-y-auto shadow-xl space-y-1">
                {plannedRoute.steps.map((step, index) => (
                  <button
                    key={`${index}-${step.instruction}`}
                    type="button"
                    onClick={() => {
                      setDriveStep(index);
                      setShowStepsDrawer(false);
                      speakInstruction(step.instruction);
                    }}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left cursor-pointer ${
                      index === driveStep
                        ? 'bg-[#10B981]/20 text-[#A7F3D0]'
                        : 'hover:bg-[#1E293B] text-[#E2E8F0]'
                    }`}
                  >
                    <span className="shrink-0 text-[#38BDF8]">
                      {renderManeuverIcon(step.maneuver, 'w-3.5 h-3.5')}
                    </span>
                    <span className="flex-1 text-[11px] truncate">
                      {step.instruction}
                    </span>
                    {step.distanceLabel && (
                      <span className="text-[10px] text-[#94A3B8] shrink-0">
                        {step.distanceLabel}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : showPlanner ? (
          /* Expanded Android Auto Route Planner (Where to start + Destination) */
          <form
            onSubmit={(e) => void handlePlannerSubmit(e)}
            className="pointer-events-auto bg-[#131923]/96 border border-[#232C3B] rounded-2xl p-3 shadow-2xl max-w-md space-y-2"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F8FAFC]">
                <Navigation className="w-3.5 h-3.5 text-[#38BDF8]" />
                <span>Plan Route</span>
              </div>
              <button
                type="button"
                title="Close search"
                onClick={() => {
                  setShowPlanner(false);
                  setSuggestions([]);
                }}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-white/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-stretch gap-1.5">
              <div className="flex-1 min-w-0 space-y-1.5">
                {/* Start / From */}
                <div
                  className={`flex items-center gap-2 px-2.5 h-9 rounded-xl bg-[#0B0F17] border ${
                    activeField === 'origin'
                      ? 'border-[#38BDF8]'
                      : 'border-[#232C3B]'
                  }`}
                >
                  <span className="w-2.5 h-2.5 rounded-full bg-[#38BDF8] shrink-0" />
                  <input
                    type="text"
                    value={originText}
                    onFocus={() => setActiveField('origin')}
                    onChange={(e) => {
                      setActiveField('origin');
                      setOriginText(e.target.value);
                      setOriginSelection(null);
                    }}
                    placeholder="Start location..."
                    className="flex-1 min-w-0 bg-transparent text-xs text-[#F8FAFC] placeholder-[#64748B] focus:outline-none"
                  />
                  <button
                    type="button"
                    title="Use current GPS location"
                    onClick={() => {
                      setOriginText('Your location');
                      if (gpsPosition) {
                        setOriginSelection({
                          label: 'Your location',
                          location: gpsPosition,
                          isGps: true,
                        });
                      } else {
                        setOriginSelection(null);
                        requestCurrentGps(true);
                        showToast('Requesting current GPS location...');
                      }
                      setSuggestions([]);
                    }}
                    className="text-[#38BDF8] hover:text-white p-1 cursor-pointer shrink-0"
                  >
                    <LocateFixed className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Destination / To */}
                <div
                  className={`flex items-center gap-2 px-2.5 h-9 rounded-xl bg-[#0B0F17] border ${
                    activeField === 'destination'
                      ? 'border-[#10B981]'
                      : 'border-[#232C3B]'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                  <input
                    ref={destInputRef}
                    type="text"
                    value={destinationText}
                    onFocus={() => setActiveField('destination')}
                    onChange={(e) => {
                      setActiveField('destination');
                      setDestinationText(e.target.value);
                      setDestinationSelection(null);
                    }}
                    placeholder="Search destination..."
                    className="flex-1 min-w-0 bg-transparent text-xs text-[#F8FAFC] placeholder-[#64748B] focus:outline-none"
                  />
                  {destinationText && (
                    <button
                      type="button"
                      title="Clear destination"
                      onClick={() => {
                        setDestinationText('');
                        setDestinationSelection(null);
                        setPlannedRoute(null);
                        setSuggestions([]);
                        destInputRef.current?.focus();
                      }}
                      className="text-[#94A3B8] hover:text-white p-1 cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="submit"
                    title="Get directions"
                    disabled={isComputingRoute}
                    className="px-2 py-1 rounded-lg bg-[#38BDF8] text-[#0B0F17] text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {isComputingRoute ? (
                      <span className="w-3 h-3 border-2 border-[#0B0F17] border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <ArrowRight className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="button"
                title="Swap start and destination"
                onClick={swapOriginAndDestination}
                className="w-8 rounded-xl bg-[#0B0F17] border border-[#232C3B] hover:border-[#38BDF8] text-[#94A3B8] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
              >
                <ArrowUpDown className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Live Autocomplete Predictions */}
            {(isFetchingSuggestions || suggestions.length > 0) && (
              <div className="bg-[#0B0F17] border border-[#232C3B] rounded-xl max-h-40 overflow-y-auto divide-y divide-[#1E293B]">
                {isFetchingSuggestions && suggestions.length === 0 ? (
                  <div className="px-3 py-2 text-[11px] text-[#94A3B8]">
                    Searching places...
                  </div>
                ) : (
                  suggestions.map((sug, idx) => {
                    const main =
                      sug.placePrediction?.mainText?.text ||
                      sug.placePrediction?.text?.text ||
                      'Place';
                    const secondary =
                      sug.placePrediction?.secondaryText?.text || '';
                    return (
                      <button
                        key={`${idx}-${main}`}
                        type="button"
                        onClick={() => void handleSelectSuggestion(sug)}
                        className="w-full px-3 py-2 text-left hover:bg-[#1E293B] flex items-center gap-2 cursor-pointer"
                      >
                        <MapPin className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium text-[#F8FAFC] truncate">
                            {main}
                          </div>
                          {secondary && (
                            <div className="text-[10px] text-[#94A3B8] truncate">
                              {secondary}
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            )}

            {/* API / Route Error */}
            {plannerError && (
              <div className="px-2.5 py-2 rounded-lg bg-[#F59E0B]/15 border border-[#F59E0B]/40 text-[11px] text-[#FDE68A] leading-snug">
                {plannerError}
              </div>
            )}

            {/* Route Preview Summary + Start Button */}
            {plannedRoute && (
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#1E293B]">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#10B981]">
                    <span>{plannedRoute.durationLabel || 'Route ready'}</span>
                    {plannedRoute.distanceLabel && (
                      <span className="text-[#94A3B8] font-normal">
                        · {plannedRoute.distanceLabel}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[#94A3B8] truncate">
                    {plannedRoute.summary
                      ? `via ${plannedRoute.summary}`
                      : `To ${plannedRoute.destinationLabel}`}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    title="Simulate drive preview"
                    onClick={() => startNavigation(true)}
                    className="h-8 px-2.5 rounded-full bg-[#1E293B] hover:bg-[#334155] text-[#CBD5E1] text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    <span>Demo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => startNavigation(false)}
                    className="h-8 px-3.5 rounded-full bg-[#10B981] hover:bg-[#059669] text-[#052E16] text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>Start</span>
                  </button>
                </div>
              </div>
            )}
          </form>
        ) : (
          /* Compact Android Auto Search Bar */
          <div className="pointer-events-auto flex items-center gap-1.5 max-w-sm">
            <button
              type="button"
              onClick={() => {
                setActiveField('destination');
                setShowPlanner(true);
                window.setTimeout(() => destInputRef.current?.focus(), 50);
              }}
              className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-[#131923]/95 hover:bg-[#1A2230] border border-[#232C3B] shadow-lg flex items-center gap-2 text-left transition-colors cursor-pointer"
            >
              <Search className="w-4 h-4 text-[#38BDF8] shrink-0" />
              <span className="text-xs font-medium text-[#CBD5E1] truncate">
                {plannedRoute
                  ? `To: ${plannedRoute.destinationLabel}`
                  : 'Search destination...'}
              </span>
            </button>

            <button
              type="button"
              title="Directions (Start & Destination)"
              onClick={() => {
                setActiveField('origin');
                setShowPlanner(true);
              }}
              className="h-10 px-3 rounded-xl bg-[#38BDF8] hover:bg-[#0EA5E9] text-[#0B0F17] shadow-lg flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer shrink-0"
            >
              <Navigation className="w-4 h-4" />
              <span>Go</span>
            </button>
          </div>
        )}
      </div>

      {/* Right HUD Icon Stack */}
      <div
        className={`absolute right-2.5 z-10 flex flex-col gap-2 ${
          isNavigating ? 'bottom-[58px]' : 'bottom-3'
        }`}
      >
        <MapHudIconButton
          active={voiceEnabled}
          tooltip={
            voiceEnabled ? 'Mute voice directions' : 'Unmute voice directions'
          }
          onClick={() => {
            const next = !voiceEnabled;
            setVoiceEnabled(next);
            if (!next) voiceServiceRef.current?.stop();
          }}
        >
          {voiceEnabled ? (
            <Volume2 className="w-4 h-4" />
          ) : (
            <VolumeX className="w-4 h-4" />
          )}
        </MapHudIconButton>

        <MapHudIconButton
          active={trafficEnabled}
          tooltip="Toggle Traffic"
          onClick={() => setTrafficEnabled((prev) => !prev)}
        >
          <TrafficCone className="w-4 h-4" />
        </MapHudIconButton>

        <MapHudIconButton
          active={false}
          tooltip="Recenter on my location"
          onClick={recenterDriveCamera}
        >
          <LocateFixed className="w-4 h-4" />
        </MapHudIconButton>
      </div>

      {/* Bottom Active Navigation Bar */}
      {isNavigating && plannedRoute && (
        <div className="absolute left-2.5 right-2.5 bottom-2.5 z-10 bg-[#131923]/95 border border-[#232C3B] rounded-xl px-3 py-2 flex items-center justify-between gap-2 shadow-lg">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#10B981] truncate">
              <span>{plannedRoute.durationLabel || 'Active'}</span>
              {plannedRoute.distanceLabel && (
                <span className="text-[#CBD5E1] font-normal">
                  · {plannedRoute.distanceLabel}
                </span>
              )}
              {etaClock && (
                <span className="text-[#94A3B8] font-normal">
                  · ETA {etaClock}
                </span>
              )}
            </div>
            <div className="text-[10px] text-[#94A3B8] truncate">
              {plannedRoute.originLabel} → {plannedRoute.destinationLabel}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isSimulating && plannedRoute.path.length > 1 && (
              <button
                type="button"
                title="Simulate route progress"
                onClick={() => startNavigation(true)}
                className="px-2 py-1 rounded-lg bg-[#1E293B] hover:bg-[#334155] text-[11px] font-medium text-[#CBD5E1] flex items-center gap-1 cursor-pointer"
              >
                <Play className="w-3 h-3" />
                <span>Demo</span>
              </button>
            )}
            <button
              type="button"
              onClick={stopNavigation}
              className="px-2.5 py-1 text-xs font-semibold text-[#FDA4AF] hover:bg-white/5 rounded-lg flex items-center gap-1 transition-colors cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>End</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

const MapHudIconButton: React.FC<{
  active: boolean;
  tooltip: string;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ active, tooltip, onClick, children }) => (
  <button
    type="button"
    title={tooltip}
    onClick={onClick}
    className={`w-[38px] h-[38px] rounded-[10px] bg-[#131923]/92 hover:bg-[#1E293B] flex items-center justify-center shadow-md transition-colors cursor-pointer ${
      active ? 'text-[#38BDF8]' : 'text-[#CBD5E1]'
    }`}
  >
    {children}
  </button>
);

const DarkAutomotiveMapFallback: React.FC<{
  vehicleBearing: number;
  isNavigating: boolean;
  trafficEnabled: boolean;
  driveStep: number;
}> = ({ vehicleBearing, isNavigating, trafficEnabled, driveStep }) => {
  return (
    <div className="w-full h-full bg-[#121824] relative overflow-hidden">
      <svg
        viewBox="0 0 400 300"
        preserveAspectRatio="xMidYMid slice"
        className="w-full h-full"
      >
        <path d="M 300 0 L 400 0 L 400 300 L 340 300 Z" fill="#09111E" />
        <rect x="24" y="190" width="52" height="36" rx="4" fill="#10231C" />
        <rect x="210" y="34" width="44" height="32" rx="4" fill="#10231C" />
        <g stroke="#1E293B" strokeWidth="2.5">
          <line x1="0" y1="60" x2="360" y2="60" />
          <line x1="0" y1="120" x2="360" y2="120" />
          <line x1="0" y1="180" x2="360" y2="180" />
          <line x1="0" y1="240" x2="360" y2="240" />
          <line x1="70" y1="0" x2="70" y2="300" />
          <line x1="145" y1="0" x2="145" y2="300" />
          <line x1="220" y1="0" x2="220" y2="300" />
          <line x1="295" y1="0" x2="295" y2="300" />
        </g>
        <line
          x1="20"
          y1="288"
          x2="360"
          y2="16"
          stroke="#334155"
          strokeWidth="8"
          strokeLinecap="round"
        />
        {trafficEnabled && (
          <line
            x1="90"
            y1="232"
            x2="290"
            y2="72"
            stroke="#10B981"
            strokeWidth="3"
            strokeDasharray="10 6"
            opacity="0.7"
          />
        )}
        {isNavigating && (
          <line
            x1="90"
            y1="232"
            x2="310"
            y2="56"
            stroke="#38BDF8"
            strokeWidth="6"
            strokeLinecap="round"
          />
        )}
        <g transform={`translate(185, 155) rotate(${vehicleBearing})`}>
          <circle r="14" fill="#38BDF8" opacity="0.2" />
          <polygon
            points="0,-10 7,8 0,4 -7,8"
            fill="#38BDF8"
            stroke="#0B0F17"
            strokeWidth="1.5"
          />
        </g>
      </svg>
      <div className="sr-only">Step {driveStep + 1}</div>
    </div>
  );
};
