import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import LoadingSpinner from "./LoadingSpinner";

export default function ProtectedRoute({ children, requiredRole, requiredMode }) {
  const { isAuthenticated, canonicalRole, roles, assignedRoles, activeMode, isAdmin, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <LoadingSpinner label="Verifying your session..." />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  const defaultHome =
    activeMode === "ADMIN" || isAdmin
      ? "/admin"
      : activeMode === "PROVIDER"
      ? "/provider"
      : "/dashboard";

  if (requiredRole) {
    const allowed = Array.isArray(requiredRole) ? requiredRole : [requiredRole];
    const normalizedAllowed = allowed.map((r) =>
      r === "organizer" ? "provider" : r === "user" ? "consumer" : r
    );
    const upperAssigned = assignedRoles || [];
    const hasMatch =
      normalizedAllowed.includes(canonicalRole) ||
      normalizedAllowed.some((r) => roles.includes(r) || upperAssigned.includes(r.toUpperCase()));

    if (!hasMatch) {
      return <Navigate to={defaultHome} replace />;
    }
  }

  if (requiredMode && !isAdmin && activeMode && activeMode !== requiredMode) {
    return <Navigate to={defaultHome} replace />;
  }

  return children;
}
