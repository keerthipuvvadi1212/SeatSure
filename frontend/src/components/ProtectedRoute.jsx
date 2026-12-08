import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import LoadingSpinner from "./LoadingSpinner";

export default function ProtectedRoute({ children, requiredRole }) {
  const { isAuthenticated, canonicalRole, roles, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <LoadingSpinner label="Verifying your session..." />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (requiredRole) {
    const allowed = Array.isArray(requiredRole) ? requiredRole : [requiredRole];
    const normalizedAllowed = allowed.map((r) =>
      r === "organizer" ? "provider" : r === "user" ? "consumer" : r
    );
    const hasMatch =
      normalizedAllowed.includes(canonicalRole) ||
      normalizedAllowed.some((r) => roles.includes(r));

    if (!hasMatch) {
      return <Navigate to="/dashboard" replace />;
    }
  }

  return children;
}
