import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Bell, CheckCheck } from "lucide-react";
import { innovationService } from "../services/innovationService";
import { formatEventDate } from "../utils/formatters";

export default function NotificationBell() {
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const loadNotifications = useCallback(async () => {
    try {
      const data = await innovationService.listNotifications();
      setNotifications(data.notifications || []);
      setUnreadCount(data.unread_count || 0);
    } catch {
      // ignore transient poll failures
    }
  }, []);

  useEffect(() => {
    loadNotifications();
    const timer = setInterval(loadNotifications, 15000);
    return () => clearInterval(timer);
  }, [loadNotifications]);

  const handleMarkRead = async (id) => {
    try {
      await innovationService.markNotificationRead(id);
      await loadNotifications();
    } catch {
      // noop
    }
  };

  const handleMarkAll = async () => {
    try {
      await innovationService.markAllNotificationsRead();
      await loadNotifications();
    } catch {
      // noop
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-100 bg-white/85 text-navy-800 transition hover:border-indigo-300 hover:bg-indigo-50"
        aria-label="Notifications"
        aria-expanded={open}
      >
        <Bell className="h-4 w-4 text-brand-700" />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-violet-600 px-1 text-[10px] font-bold text-white shadow">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={reduced ? false : { opacity: 0, y: 6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? undefined : { opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            className="fixed left-3 right-3 top-16 z-50 mt-2 rounded-2xl border border-indigo-100 bg-white/95 shadow-glass backdrop-blur-xl sm:absolute sm:left-auto sm:right-0 sm:top-full sm:w-96"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <div>
                <p className="text-sm font-bold text-navy-900">Notifications</p>
                <p className="text-[11px] text-slate-500">{unreadCount} unread updates</p>
              </div>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAll}
                  className="inline-flex items-center gap-1 rounded-lg bg-brand-50 px-2.5 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-100"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Mark all read
                </button>
              )}
            </div>

            <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
              {notifications.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-slate-500">
                  No notifications yet. Activity from holds, bookings, waitlists, and approvals appears here.
                </div>
              ) : (
                notifications.slice(0, 12).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleMarkRead(item.id)}
                    className={`block w-full px-4 py-3 text-left transition hover:bg-indigo-50/50 ${
                      item.is_read ? "opacity-70" : "bg-indigo-50/30"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-bold text-navy-900">{item.title}</p>
                      {!item.is_read && <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-brand-600" />}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600 line-clamp-2">{item.message}</p>
                    <p className="mt-1 text-[10px] text-slate-400">{formatEventDate(item.created_at)}</p>
                  </button>
                ))
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
