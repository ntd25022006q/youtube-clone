import React, { useContext } from "react";
import { Home, Tv, History, ThumbsUp, Flame } from "lucide-react";
import { YoutubeContext } from "../context/YoutubeContext";
import "./components.css";

const MobileBottomNav = () => {
  const { activePage, navigateTo, isMiniplayerActive, setIsMiniplayerActive, activeVideo } = useContext(YoutubeContext);

  const go = (page) => {
    if (activePage === "watch" && activeVideo && !isMiniplayerActive) {
      setIsMiniplayerActive(true);
    }
    navigateTo(page);
  };

  const navItems = [
    { id: "home", label: "Trang chủ", icon: Home },
    { id: "shorts", label: "Shorts", icon: Flame },
    { id: "subscriptions", label: "Kênh đăng ký", icon: Tv },
    { id: "history", label: "Đã xem", icon: History },
    { id: "liked", label: "Đã thích", icon: ThumbsUp },
  ];

  return (
    <nav className="mobile-bottom-nav" aria-label="Điều hướng di động">
      {navItems.map(({ id, label, icon }) => {
        const IconComp = icon;
        const isActive = activePage === id;
        return (
          <button
            key={id}
            type="button"
            className={`mobile-bottom-nav-item ${isActive ? "active" : ""}`}
            onClick={() => go(id)}
            aria-label={label}
            aria-current={isActive ? "page" : undefined}
          >
            <IconComp size={20} strokeWidth={isActive ? 2.4 : 1.9} />
            <span>{label}</span>
          </button>
        );
      })}
    </nav>
  );
};

export default MobileBottomNav;
