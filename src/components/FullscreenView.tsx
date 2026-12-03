import React from 'react';
import { useAppState } from '../context/AppStateContext';
import { useIsPortrait } from './DefaultView';
import { MapWidget } from './MapWidget';
import { SideDock } from './SideDock';
import { SpotifyWidget } from './SpotifyWidget';
import { VlcWidget } from './VlcWidget';
import { YoutubeWidget } from './YoutubeWidget';

export const FullscreenView: React.FC = () => {
  const { activeApp } = useAppState();
  const isPortrait = useIsPortrait();

  let activeWidget: React.ReactNode = null;
  switch (activeApp) {
    case 'map':
      activeWidget = <MapWidget isFullscreen={true} />;
      break;
    case 'spotify':
      activeWidget = <SpotifyWidget mini={false} />;
      break;
    case 'youtube':
      activeWidget = <YoutubeWidget mini={false} />;
      break;
    case 'vlc':
      activeWidget = <VlcWidget mini={false} />;
      break;
    case 'defaultView':
      activeWidget = null;
      break;
  }

  return (
    <div className="w-full h-full bg-[#0B0F17] overflow-hidden flex">
      {isPortrait ? (
        <div className="w-full h-full flex flex-col">
          <div className="flex-1 min-h-0">{activeWidget}</div>
          <SideDock isHorizontal={true} />
        </div>
      ) : (
        <div className="w-full h-full flex flex-row">
          <div className="flex-1 min-w-0 h-full">{activeWidget}</div>
          <SideDock isHorizontal={false} />
        </div>
      )}
    </div>
  );
};
