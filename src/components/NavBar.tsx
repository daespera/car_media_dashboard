import React from 'react';
import { Map, Music, Play, Settings, Tv } from 'lucide-react';
import { useAppState } from '../context/AppStateContext';

export const NavBar: React.FC = () => {
  const { maximize, openSettings } = useAppState();

  return (
    <nav className="h-[70px] w-full bg-[#131923] flex items-center justify-evenly shrink-0">
      <NavItem
        icon={<Map className="w-[22px] h-[22px]" />}
        label="Maps"
        onClick={() => maximize('map')}
      />
      <NavItem
        icon={<Music className="w-[22px] h-[22px]" />}
        label="Spotify"
        onClick={() => maximize('spotify')}
      />
      <NavItem
        icon={<Tv className="w-[22px] h-[22px]" />}
        label="YouTube"
        onClick={() => maximize('youtube')}
      />
      <NavItem
        icon={<Play className="w-[22px] h-[22px]" />}
        label="VLC"
        onClick={() => maximize('vlc')}
      />
      <NavItem
        icon={<Settings className="w-[22px] h-[22px]" />}
        label="Settings"
        onClick={openSettings}
      />
    </nav>
  );
};

const NavItem: React.FC<{
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}> = ({ icon, label, onClick }) => (
  <button
    type="button"
    title={label}
    onClick={onClick}
    className="flex flex-col items-center justify-center px-2 py-1.5 rounded-[10px] hover:bg-white/5 transition-colors cursor-pointer"
  >
    <span className="w-8 h-8 flex items-center justify-center text-[#F8FAFC]">
      {icon}
    </span>
    <span className="mt-0.5 text-[10.5px] font-medium text-[#CBD5E1] leading-none">
      {label}
    </span>
  </button>
);
