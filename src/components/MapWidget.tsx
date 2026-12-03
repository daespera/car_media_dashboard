import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  APILoadingStatus,
  AdvancedMarker,
  ColorScheme,
  Map as GoogleMap,
  Pin,
  Polyline,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  CornerUpRight,
  LocateFixed,
  Map as MapIcon,
  Navigation,
  Speech,
  TrafficCone,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useAppState } from '../context/AppStateContext';
import { NavVoiceService } from '../services/navVoiceService';

interface LatLng {
  lat: number;
  lng: number;
}

const SF_START: LatLng = { lat: 37.7749, lng: -122.4194 };

const SAMPLE_DRIVE_PATH: LatLng[] = [
  { lat: 37.7749, lng: -122.4194 },
  { lat: 37.7775, lng: -122.417 },
  { lat: 37.7812, lng: -122.4135 },
  { lat: 37.7854, lng: -122.4092 },
  { lat: 37.7897, lng: -122.4048 },
  { lat: 37.7938, lng: -122.4009 },
];

const SAMPLE_DRIVE_INSTRUCTIONS = [
  'Head northeast on Market Street toward 7th Street',
  'Continue straight on Market Street for 0.4 miles',
  'Stay right on Market Street past Powell Street',
  'Continue on Market Street toward Montgomery Street',
  'In 0.2 miles, arrive at Embarcadero',
  'You have arrived at your destination on Embarcadero',
];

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

const MapStatusWatcher: React.FC<{
  onStatusChange: (status: APILoadingStatus) => void;
}> = ({ onStatusChange }) => {
  const status = useApiLoadingStatus();
  useEffect(() => {
    onStatusChange(status);
  }, [status, onStatusChange]);
  return null;
};

const MapController: React.FC<{
  trafficEnabled: boolean;
  vehiclePosition: LatLng;
  vehicleBearing: number;
  recenterSignal: number;
}> = ({ trafficEnabled, vehiclePosition, vehicleBearing, recenterSignal }) => {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');

  useEffect(() => {
    if (!map || !mapsLib) return;
    const trafficLayer = new mapsLib.TrafficLayer();
    trafficLayer.setMap(trafficEnabled ? map : null);
    return () => {
      trafficLayer.setMap(null);
    };
  }, [map, mapsLib, trafficEnabled]);

  useEffect(() => {
    if (!map) return;
    try {
      map.panTo(vehiclePosition);
      map.setHeading(vehicleBearing);
    } catch {
      // Ignore transient camera errors during unmount
    }
  }, [map, vehiclePosition, vehicleBearing]);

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
  } = useAppState();

  const [trafficEnabled, setTrafficEnabled] = useState(true);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [isNavigating, setIsNavigating] = useState(false);
  const [driveStep, setDriveStep] = useState(0);
  const [vehiclePosition, setVehiclePosition] = useState<LatLng>(SF_START);
  const [vehicleBearing, setVehicleBearing] = useState(38);
  const [recenterSignal, setRecenterSignal] = useState(0);
  const [loadingStatus, setLoadingStatus] = useState<APILoadingStatus>(
    APILoadingStatus.NOT_LOADED,
  );
  const [quotaOrAuthFallback, setQuotaOrAuthFallback] = useState(false);

  const driveTimerRef = useRef<number | null>(null);
  const voiceServiceRef = useRef<NavVoiceService | null>(null);

  useEffect(() => {
    const service = new NavVoiceService((speaking) => {
      setNavigationSpeaking(speaking);
    });
    voiceServiceRef.current = service;
    return () => {
      if (driveTimerRef.current !== null) {
        window.clearInterval(driveTimerRef.current);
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

  const announceStep = useCallback(
    (stepIndex: number) => {
      if (!voiceEnabled) return;
      const safeIdx = Math.max(
        0,
        Math.min(stepIndex, SAMPLE_DRIVE_INSTRUCTIONS.length - 1),
      );
      voiceServiceRef.current?.speak(SAMPLE_DRIVE_INSTRUCTIONS[safeIdx]);
    },
    [voiceEnabled],
  );

  const recenterDriveCamera = useCallback(() => {
    setRecenterSignal((prev) => prev + 1);
  }, []);

  const toggleNavigation = useCallback(() => {
    if (isNavigating) {
      if (driveTimerRef.current !== null) {
        window.clearInterval(driveTimerRef.current);
        driveTimerRef.current = null;
      }
      voiceServiceRef.current?.stop();
      setIsNavigating(false);
      setDriveStep(0);
      setVehiclePosition(SF_START);
      setVehicleBearing(38);
      return;
    }

    setIsNavigating(true);
    setDriveStep(0);
    setVehiclePosition(SAMPLE_DRIVE_PATH[0]);
    setVehicleBearing(
      computeBearing(SAMPLE_DRIVE_PATH[0], SAMPLE_DRIVE_PATH[1]),
    );
    announceStep(0);

    if (driveTimerRef.current !== null) {
      window.clearInterval(driveTimerRef.current);
    }

    let step = 0;
    driveTimerRef.current = window.setInterval(() => {
      const next = step + 1;
      if (next >= SAMPLE_DRIVE_PATH.length) {
        if (driveTimerRef.current !== null) {
          window.clearInterval(driveTimerRef.current);
          driveTimerRef.current = null;
        }
        return;
      }
      const from = SAMPLE_DRIVE_PATH[step];
      const to = SAMPLE_DRIVE_PATH[next];
      step = next;
      setDriveStep(next);
      setVehiclePosition(to);
      setVehicleBearing(computeBearing(from, to));
      if (
        next === 1 ||
        next === 4 ||
        next === SAMPLE_DRIVE_PATH.length - 1
      ) {
        announceStep(next);
      }
    }, 4000);
  }, [isNavigating, announceStep]);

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
          libraries={['maps', 'marker']}
          language="en"
          region="US"
          onError={() => setQuotaOrAuthFallback(true)}
        >
          <MapStatusWatcher onStatusChange={setLoadingStatus} />
          <div className="w-full h-full">
            <GoogleMap
              className="w-full h-full"
              mapId="DEMO_MAP_ID"
              colorScheme={ColorScheme.DARK}
              defaultCenter={SF_START}
              defaultZoom={16.5}
              defaultTilt={45}
              defaultHeading={38}
              gestureHandling="greedy"
              disableDefaultUI
              rotateControl={isFullscreen}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            >
              <MapController
                trafficEnabled={trafficEnabled}
                vehiclePosition={vehiclePosition}
                vehicleBearing={vehicleBearing}
                recenterSignal={recenterSignal}
              />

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

              {isNavigating && (
                <>
                  <Polyline
                    path={SAMPLE_DRIVE_PATH}
                    geodesic
                    strokeColor="#38BDF8"
                    strokeOpacity={0.95}
                    strokeWeight={6}
                  />
                  <AdvancedMarker
                    position={SAMPLE_DRIVE_PATH[SAMPLE_DRIVE_PATH.length - 1]}
                    title="Destination: Embarcadero"
                  >
                    <Pin
                      background="#10B981"
                      borderColor="#0B0F17"
                      glyphColor="#0B0F17"
                    />
                  </AdvancedMarker>
                </>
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
            vehiclePosition={vehiclePosition}
          />
        </div>
      )}

      {/* Top Navigation Banner or Start Drive Button */}
      <div className="absolute top-2.5 left-2.5 right-2.5 z-10">
        {isNavigating ? (
          <div className="flex items-center gap-2 bg-[#0F5132] rounded-xl px-3 py-2 shadow-lg">
            <CornerUpRight className="w-5 h-5 text-white shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="text-[11px] font-semibold text-[#A7F3D0]">
                {((SAMPLE_DRIVE_PATH.length - 1 - driveStep) * 0.4).toFixed(1)}{' '}
                mi
              </div>
              <div className="text-xs font-semibold text-white truncate">
                {SAMPLE_DRIVE_INSTRUCTIONS[driveStep]}
              </div>
            </div>
            <button
              type="button"
              title="Speak current direction"
              onClick={() => announceStep(driveStep)}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            >
              <Speech className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="flex justify-start">
            <button
              type="button"
              onClick={toggleNavigation}
              className="flex items-center gap-1.5 bg-[#131923]/92 hover:bg-[#131923] rounded-xl px-3 py-2 shadow-md transition-colors cursor-pointer"
            >
              <Navigation className="w-4 h-4 text-[#38BDF8]" />
              <span className="text-xs font-semibold text-[#F8FAFC]">
                Start Drive
              </span>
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
          tooltip="Recenter"
          onClick={recenterDriveCamera}
        >
          <LocateFixed className="w-4 h-4" />
        </MapHudIconButton>
      </div>

      {/* Bottom Active Navigation Bar */}
      {isNavigating && (
        <div className="absolute left-2.5 right-2.5 bottom-2.5 z-10 bg-[#131923]/92 rounded-xl px-3 py-2 flex items-center justify-between shadow-lg">
          <span className="text-xs font-semibold text-[#10B981]">
            {(SAMPLE_DRIVE_PATH.length - driveStep) * 2} min · Market St
          </span>
          <button
            type="button"
            onClick={toggleNavigation}
            className="px-2.5 py-1 text-xs font-semibold text-[#FDA4AF] hover:bg-white/5 rounded-lg transition-colors cursor-pointer"
          >
            End
          </button>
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
  vehiclePosition: LatLng;
  vehicleBearing: number;
  isNavigating: boolean;
  trafficEnabled: boolean;
  driveStep: number;
}> = ({
  vehiclePosition,
  vehicleBearing,
  isNavigating,
  trafficEnabled,
  driveStep,
}) => {
  const project = (pt: LatLng) => {
    const minLat = 37.772;
    const maxLat = 37.797;
    const minLng = -122.423;
    const maxLng = -122.397;
    const x = ((pt.lng - minLng) / (maxLng - minLng)) * 400;
    const y = 300 - ((pt.lat - minLat) / (maxLat - minLat)) * 300;
    return { x, y };
  };

  const puck = project(vehiclePosition);
  const dest = project(SAMPLE_DRIVE_PATH[SAMPLE_DRIVE_PATH.length - 1]);
  const pathPoints = SAMPLE_DRIVE_PATH.map((p) => {
    const pt = project(p);
    return `${pt.x},${pt.y}`;
  }).join(' ');

  return (
    <div className="w-full h-full bg-[#121824] relative overflow-hidden">
      <svg
        viewBox="0 0 400 300"
        preserveAspectRatio="xMidYMid slice"
        className="w-full h-full"
      >
        {/* Bay water */}
        <path d="M 300 0 L 400 0 L 400 300 L 340 300 Z" fill="#09111E" />
        {/* Parks */}
        <rect x="24" y="190" width="52" height="36" rx="4" fill="#10231C" />
        <rect x="210" y="34" width="44" height="32" rx="4" fill="#10231C" />
        {/* Grid streets */}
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
        {/* Market Street Corridor */}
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
        {/* Active route polyline */}
        {isNavigating && (
          <polyline
            points={pathPoints}
            fill="none"
            stroke="#38BDF8"
            strokeWidth="6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {/* Road labels */}
        <text x="155" y="114" fill="#94A3B8" fontSize="9" fontWeight="500">
          Market St
        </text>
        <text x="305" y="48" fill="#94A3B8" fontSize="8">
          Embarcadero
        </text>
        {/* Destination pin */}
        {isNavigating && (
          <g transform={`translate(${dest.x}, ${dest.y})`}>
            <circle r="7" fill="#10B981" stroke="#0B0F17" strokeWidth="2" />
          </g>
        )}
        {/* Rotating vehicle puck */}
        <g
          transform={`translate(${puck.x}, ${puck.y}) rotate(${vehicleBearing})`}
        >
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
