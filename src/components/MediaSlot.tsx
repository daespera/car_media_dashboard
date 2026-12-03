import React from 'react';
import { MediaApp } from '../context/AppStateContext';
import { SpotifyWidget } from './SpotifyWidget';
import { VlcWidget } from './VlcWidget';
import { YoutubeWidget } from './YoutubeWidget';

export const MediaSlot: React.FC<{ mediaApp: MediaApp }> = ({ mediaApp }) => {
  switch (mediaApp) {
    case 'vlc':
      return <VlcWidget mini={true} />;
    case 'spotify':
      return <SpotifyWidget mini={true} />;
    case 'youtube':
      return <YoutubeWidget mini={true} />;
  }
};
