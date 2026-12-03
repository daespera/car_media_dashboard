import React from 'react';
import { Map, Minimize2, Music, Play, Tv } from 'lucide-react';
import { useAppState } from '../context/AppStateContext';

export const SideDock: React.FC<{ isHorizontal?: boolean }> = ({
  isHorizontal = false,
}) => {
  const { activeApp, maximize, minimize } = useAppState();

  const items = (
    <>
      <DockButton
        icon={<Map className="w-7 h-7" />}
        tooltip="Maps"
        isActive={activeApp === 'map'}
        onClick={() => maximize('map')}
      />
      <DockButton
        icon={<Music className="w-7 h-7" />}
        tooltip="Spotify"
        isActive={activeApp === 'spotify'}
        onClick={() => maximize('spotify')}
      />
      <DockButton
        icon={<Tv className="w-7 h-7" />}
        tooltip="YouTube"
        isActive={activeApp === 'youtube'}
        onClick={() => maximize('youtube')}
      />
      <DockButton
        icon={<Play className="w-7 h-7" />}
        tooltip="VLC"
        isActive={activeApp === 'vlc'}
        onClick={() => maximize('vlc')}
      />
    </>
  );

  const minimizeButton = (
    <button
      type="button"
      title="Minimize"
      onClick={minimize}
      className="w-11 h-11 flex items-center justify-center text-white hover:bg-white/10 rounded-xl transition-colors cursor-pointer"
    >
      <Minimize2 className="w-7 h-7" />
    </button>
  );

  if (isHorizontal) {
    return (
      <div className="h-16 w-full bg-black/90 px-2.5 flex items-center justify-evenly shrink-0">
        {items}
        <div className="w-px h-9 bg-[#334155]" />
        {minimizeButton}
      </div>
    );
  }

  return (
    <div className="w-16 h-full bg-black/90 flex items-center justify-center shrink-0 overflow-y-auto">
      <div className="py-3 flex flex-col items-center gap-3">
        {items}
        <div className="w-9 h-px bg-[#334155] my-1.5" />
        {minimizeButton}
      </div>
    </div>
  );
};

const DockButton: React.FC<{
  icon: React.ReactNode;
  tooltip: string;
  isActive: boolean;
  onClick: () => void;
}> = ({ icon, tooltip, isActive, onClick }) => (
  <button
    type="button"
    title={tooltip}
    onClick={onClick}
    className={`w-11 h-11 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
      isActive
        ? 'bg-white/15 text-white'
        : 'text-[#9CA3AF] hover:text-white hover:bg-white/5'
    }`}
  >
    {icon}
  </button>
);
