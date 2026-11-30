import React from 'react';
import {
  Smartphone,
  Shirt,
  Laptop,
  Home,
  Flame,
  ShieldCheck,
  Award,
} from 'lucide-react';

export function StoryHighlights({ onSelectCategory, onOpenStreak }) {
  const stories = [
    {
      id: 'deals',
      title: 'Mega Deals',
      categorySlug: 'mega-deals',
      icon: Flame,
      badge: 'LIVE',
    },
    {
      id: 'mobiles',
      title: 'Mobiles',
      categorySlug: 'mobiles',
      icon: Smartphone,
      badge: 'NEW',
    },
    {
      id: 'fashion',
      title: 'Fashion',
      categorySlug: 'fashion',
      icon: Shirt,
    },
    {
      id: 'electronics',
      title: 'Laptops',
      categorySlug: 'laptops',
      icon: Laptop,
    },
    {
      id: 'home',
      title: 'Home Living',
      categorySlug: 'home-kitchen',
      icon: Home,
    },
    {
      id: 'assured',
      title: 'Assured Zone',
      categorySlug: 'assured',
      icon: ShieldCheck,
      badge: 'ASSURED',
    },
    {
      id: 'streak',
      title: 'Streak Coins',
      categorySlug: 'streak',
      icon: Award,
      badge: '+50',
      isStreak: true,
    },
  ];

  const renderBadge = (badge) => {
    if (!badge) return null;

    let badgeContent = null;
    let badgeBgClass = '';

    switch (badge) {
      case 'LIVE':
        badgeBgClass = 'bg-[#EF4444] text-white shadow-xs';
        badgeContent = (
          <span className="inline-flex items-center gap-1 leading-none">
            <span className="relative flex h-1.5 w-1.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75" />
              <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-white" />
            </span>
            <span>LIVE</span>
          </span>
        );
        break;

      case 'NEW':
        badgeBgClass = 'bg-[#2563EB] text-white shadow-xs';
        badgeContent = <span className="leading-none">NEW</span>;
        break;

      case 'ASSURED':
        badgeBgClass = 'bg-[#059669] text-white shadow-xs';
        badgeContent = (
          <span className="inline-flex items-center gap-0.5 leading-none">
            <ShieldCheck className="w-2.5 h-2.5 shrink-0" />
            <span>ASSURED</span>
          </span>
        );
        break;

      case '+50':
        badgeBgClass = 'bg-[#D97706] text-white shadow-xs';
        badgeContent = <span className="leading-none">+50</span>;
        break;

      default:
        badgeBgClass = 'bg-gray-800 text-white shadow-xs';
        badgeContent = <span className="leading-none">{badge}</span>;
        break;
    }

    return (
      <span
        style={{
          position: 'absolute',
          top: '-6px',
          right: '-8px',
          zIndex: 10,
        }}
        className={`font-black tracking-wider uppercase text-[9px] px-1.5 py-0.5 rounded-full border border-white whitespace-nowrap select-none pointer-events-none shadow-xs ${badgeBgClass}`}
      >
        {badgeContent}
      </span>
    );
  };

  const handleStoryClick = (story) => {
    if (story.isStreak && onOpenStreak) {
      onOpenStreak();
      return;
    }
    if (onSelectCategory) {
      onSelectCategory(story.categorySlug, '');
    }
  };

  return (
    <div className="w-full max-w-[1280px] mx-auto px-3 md:px-6 pt-2">
      <div className="bg-white rounded-md shadow-xs border border-gray-200 overflow-visible">
        {/* =========================================================================
            DESKTOP PROMO CARDS (>= 768px)
            display: flex; justify-content: space-between; align-items: center; width: 100%;
            Zero layout shift, standardized absolute badge anchors top: -6px; right: -8px.
            ========================================================================= */}
        <div
          style={{
            justifyContent: 'space-between',
            alignItems: 'center',
            width: '100%',
          }}
          className="hidden md:flex items-center justify-between w-full px-4 py-3"
        >
          {stories.map((story) => {
            const Icon = story.icon;

            return (
              <button
                key={story.id}
                type="button"
                aria-label={story.title}
                onClick={() => handleStoryClick(story)}
                className="flex flex-col items-center justify-center flex-1 cursor-pointer group focus:outline-none select-none category-item-lift py-1"
              >
                {/* 48x48px Squircle Card Container */}
                <div className="relative w-12 h-12 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center shrink-0 shadow-xs group-hover:border-[#0A3B74]/30 group-hover:bg-blue-50/50 transition-colors duration-200 overflow-visible">
                  <Icon className="w-5 h-5 text-[#0A3B74] group-hover:text-[#FF7A00] transition-colors duration-200" />

                  {/* Standardized Absolute Floating Pill Badge */}
                  {renderBadge(story.badge)}
                </div>

                {/* Uniform Baseline Typography */}
                <span
                  style={{ fontSize: '0.8125rem' }}
                  className="font-medium text-slate-700 group-hover:text-[#0A3B74] text-center w-full truncate leading-5 h-5 flex items-center justify-center tracking-tight transition-colors duration-150 mt-2"
                >
                  {story.title}
                </span>
              </button>
            );
          })}
        </div>

        {/* =========================================================================
            MOBILE HORIZONTAL SWIPE PROMO STRIP (< 768px)
            overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none;
            Consistent 16px item padding to prevent clipping and layout jumps.
            ========================================================================= */}
        <div
          style={{
            overflowX: 'auto',
            scrollSnapType: 'x mandatory',
            scrollbarWidth: 'none',
            WebkitOverflowScrolling: 'touch',
            padding: '16px',
          }}
          className="md:hidden flex items-center gap-4 touch-scroll-track snap-x snap-mandatory w-full"
        >
          {stories.map((story) => {
            const Icon = story.icon;

            return (
              <button
                key={story.id}
                type="button"
                aria-label={story.title}
                style={{ scrollSnapAlign: 'start' }}
                onClick={() => handleStoryClick(story)}
                className="flex flex-col items-center justify-start gap-2 min-w-[72px] shrink-0 cursor-pointer group focus:outline-none select-none snap-start py-1"
              >
                {/* 48x48px Squircle Card Container */}
                <div className="relative w-12 h-12 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center shrink-0 shadow-xs group-hover:border-[#0A3B74]/30 group-hover:bg-blue-50/50 transition-colors duration-200 overflow-visible">
                  <Icon className="w-5 h-5 text-[#0A3B74] group-hover:text-[#FF7A00] transition-colors duration-200" />
                  {renderBadge(story.badge)}
                </div>

                <span
                  style={{ fontSize: '0.75rem' }}
                  className="font-medium text-slate-700 text-center truncate max-w-[80px] leading-4"
                >
                  {story.title}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
