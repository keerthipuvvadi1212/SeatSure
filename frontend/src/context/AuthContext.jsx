import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { authService } from "../services/authService";

export const AuthContext = createContext(null);

function resolveCanonicalRole(user) {
  if (!user) return null;
  if (user.canonical_role) return user.canonical_role;
  if (user.role === "organizer" || user.role === "provider") return "provider";
  if (user.role === "admin") return "admin";
  return "consumer";
}

function normalizeAssignedRoles(user) {
  if (!user) return [];
  if (Array.isArray(user.assigned_roles) && user.assigned_roles.length > 0) {
    return Array.from(new Set(user.assigned_roles.map((r) => String(r).trim().toUpperCase())));
  }
  if (Array.isArray(user.roles) && user.roles.length > 0) {
    return Array.from(
      new Set(
        user.roles.map((r) => {
          const low = String(r).trim().toLowerCase();
          if (low === "organizer" || low === "provider") return "PROVIDER";
          if (low === "admin") return "ADMIN";
          return "CONSUMER";
        })
      )
    );
  }
  const canonical = resolveCanonicalRole(user);
  return canonical ? [canonical.toUpperCase()] : [];
}

function resolveActiveMode(user, assignedRoles) {
  if (!user) return null;
  const raw = (user.active_mode || "").trim().toUpperCase();
  if (raw && assignedRoles.includes(raw)) return raw;
  const canonical = resolveCanonicalRole(user)?.toUpperCase();
  if (canonical && assignedRoles.includes(canonical)) return canonical;
  return assignedRoles[0] || "CONSUMER";
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadSession = useCallback(async () => {
    const token = localStorage.getItem("seatsure_token");
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const data = await authService.me();
      setUser(data.user);
    } catch {
      localStorage.removeItem("seatsure_token");
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  useEffect(() => {
    const handleUnauthorized = () => {
      setUser(null);
    };
    window.addEventListener("seatsure:unauthorized", handleUnauthorized);
    return () => window.removeEventListener("seatsure:unauthorized", handleUnauthorized);
  }, []);

  const login = useCallback(async (credentials) => {
    const data = await authService.login(credentials);
    localStorage.setItem("seatsure_token", data.access_token);
    setUser(data.user);
    return data.user;
  }, []);

  const register = useCallback(async (payload) => {
    const data = await authService.register(payload);
    if (data.access_token) {
      localStorage.setItem("seatsure_token", data.access_token);
      setUser(data.user);
    }
    return data;
  }, []);

  const verifyEmail = useCallback(async (payload) => {
    const data = await authService.verifyEmail(payload);
    if (data.access_token) {
      localStorage.setItem("seatsure_token", data.access_token);
      setUser(data.user);
    }
    return data.user;
  }, []);

  const enableSecondaryRole = useCallback(async (payload) => {
    const data = await authService.enableSecondaryRole(payload);
    if (data.access_token) {
      localStorage.setItem("seatsure_token", data.access_token);
    }
    setUser(data.user);
    return data;
  }, []);

  const switchActiveMode = useCallback(async (mode) => {
    const data = await authService.switchActiveMode(mode);
    if (data.access_token) {
      localStorage.setItem("seatsure_token", data.access_token);
    }
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem("seatsure_token");
    setUser(null);
  }, []);

  const value = useMemo(() => {
    const canonicalRole = resolveCanonicalRole(user);
    const assignedRoles = normalizeAssignedRoles(user);
    const activeMode = resolveActiveMode(user, assignedRoles);
    const roles = user?.roles || assignedRoles.map((r) => r.toLowerCase());
    const hasConsumerRole = assignedRoles.includes("CONSUMER");
    const hasProviderRole = assignedRoles.includes("PROVIDER");
    const hasAdminRole = assignedRoles.includes("ADMIN") || canonicalRole === "admin";
    const isDualRole = hasConsumerRole && hasProviderRole;

    return {
      user,
      loading,
      canonicalRole,
      roles,
      assignedRoles,
      activeMode,
      isDualRole,
      hasConsumerRole,
      hasProviderRole,
      isAuthenticated: Boolean(user),
      isAdmin: hasAdminRole,
      isConsumer: hasConsumerRole,
      isProvider: hasProviderRole,
      isOrganizer: hasProviderRole,
      login,
      register,
      verifyEmail,
      enableSecondaryRole,
      switchActiveMode,
      logout,
      refreshUser: loadSession,
    };
  }, [user, loading, login, register, verifyEmail, enableSecondaryRole, switchActiveMode, logout, loadSession]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
