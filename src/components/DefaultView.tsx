import React, { useEffect, useState } from 'react';
import { useAppState } from '../context/AppStateContext';
import { MapWidget } from './MapWidget';
import { MediaSlot } from './MediaSlot';
import { NavBar } from './NavBar';

function detectPortraitOrientation(): boolean {
  if (typeof window === 'undefined') return false;
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia('(orientation: portrait)').matches;
  }
  return window.innerHeight >= window.innerWidth;
}

export function useIsPortrait(): boolean {
  const [isPortrait, setIsPortrait] = useState<boolean>(
    detectPortraitOrientation,
  );

  useEffect(() => {
    const update = () => {
      // Ignore viewport height shrink caused by on-screen keyboard on mobile
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') {
        return;
      }
      setIsPortrait(detectPortraitOrientation());
    };

    const mql =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(orientation: portrait)')
        : null;

    mql?.addEventListener?.('change', update);
    window.addEventListener('orientationchange', update);
    window.addEventListener('resize', update);
    return () => {
      mql?.removeEventListener?.('change', update);
      window.removeEventListener('orientationchange', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  return isPortrait;
}

export const DefaultView: React.FC = () => {
  const { currentMediaApp } = useAppState();
  const isPortrait = useIsPortrait();

  return (
    <div className="w-full h-full bg-[#0B0F17] flex flex-col overflow-hidden">
      {/* AppBar */}
      <header className="h-14 px-4 bg-[#131923] flex items-center shrink-0">
        <h1 className="text-lg font-semibold tracking-tight text-[#F8FAFC]">
          Nav+Media
        </h1>
      </header>

      {/* Adaptive Split Body */}
      <main className="flex-1 min-h-0 flex overflow-hidden">
        {isPortrait ? (
          <div className="w-full h-full flex flex-col">
            <div className="flex-[42] min-h-0">
              <MapWidget isFullscreen={false} />
            </div>
            <div className="h-[2px] bg-[#232C3B] shrink-0" />
            <div className="flex-[58] min-h-0">
              <MediaSlot mediaApp={currentMediaApp} />
            </div>
            <div className="h-[2px] bg-[#232C3B] shrink-0" />
            <NavBar />
          </div>
        ) : (
          <div className="w-full h-full flex flex-row">
            <div className="flex-[35] min-w-0 h-full">
              <MapWidget isFullscreen={false} />
            </div>
            <div className="w-[2px] bg-[#232C3B] shrink-0" />
            <div className="flex-[65] min-w-0 h-full flex flex-col">
              <div className="flex-1 min-h-0">
                <MediaSlot mediaApp={currentMediaApp} />
              </div>
              <div className="h-[2px] bg-[#232C3B] shrink-0" />
              <NavBar />
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
