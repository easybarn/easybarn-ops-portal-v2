"use client";

import { useEffect } from "react";
import { X } from "lucide-react";

// Simple dialog in the same style as the Process popup
export default function Modal({ title, icon: Icon, onClose, children, footer, width = 560 }) {
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex items-start md:items-center justify-center p-3 overflow-y-auto" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="bg-panel border border-line rounded-md w-full shadow-2xl" style={{ maxWidth: width }}>
        <div className="flex items-center gap-2 px-4 h-11 border-b border-line">
          {Icon ? <Icon size={15} className="text-accent" /> : null}
          <b>{title}</b>
          <button className="ml-auto p-1 text-muted hover:text-ink" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="p-4">{children}</div>
        {footer ? <div className="flex justify-end gap-2 px-4 py-3 border-t border-line">{footer}</div> : null}
      </div>
    </div>
  );
}
