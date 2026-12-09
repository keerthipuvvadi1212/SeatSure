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

  const logout = useCallback(() => {
    localStorage.removeItem("seatsure_token");
    setUser(null);
  }, []);

  const value = useMemo(() => {
    const canonicalRole = resolveCanonicalRole(user);
    const roles = user?.roles || (canonicalRole ? [canonicalRole] : []);
    return {
      user,
      loading,
      canonicalRole,
      roles,
      isAuthenticated: Boolean(user),
      isAdmin: canonicalRole === "admin" || roles.includes("admin"),
      isProvider: canonicalRole === "provider" || roles.includes("provider"),
      isOrganizer: canonicalRole === "provider" || roles.includes("provider"),
      login,
      register,
      verifyEmail,
      logout,
      refreshUser: loadSession,
    };
  }, [user, loading, login, register, verifyEmail, logout, loadSession]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
