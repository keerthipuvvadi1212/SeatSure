import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { LogIn, AlertCircle, Eye, EyeOff, ShieldCheck } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { extractErrorMessage } from "../utils/formatters";
import { PageTransition } from "../components/MotionPrimitives";

export default function LoginPage() {
  const { login } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const from = location.state?.from?.pathname;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError("");
    if (!email.trim() || !password) {
      setError("Please enter both email and password.");
      return;
    }

    setSubmitting(true);
    try {
      const user = await login({ email: email.trim(), password });
      toast.success(`Welcome back, ${user.full_name}`);
      if (from) {
        navigate(from, { replace: true });
      } else {
        const mode = (user.active_mode || "").toUpperCase();
        const canonical = user.canonical_role || user.role;
        if (mode === "ADMIN" || canonical === "admin") navigate("/admin", { replace: true });
        else if (mode === "PROVIDER" || (!mode && (canonical === "provider" || canonical === "organizer"))) {
          navigate("/provider", { replace: true });
        } else {
          navigate("/dashboard", { replace: true });
        }
      }
    } catch (err) {
      const errCode = err?.response?.data?.code;
      if (errCode === "EMAIL_NOT_VERIFIED") {
        toast.info("Please verify your email with your 6-digit OTP.");
        navigate("/verify-email", { state: { email: email.trim() } });
        return;
      }
      setError(extractErrorMessage(err, "Invalid email or password."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageTransition className="mx-auto max-w-4xl px-3 py-8 sm:px-4 sm:py-16">
      <div className="glow-border-card grid overflow-hidden rounded-3xl border border-indigo-100 bg-white/95 shadow-glass md:grid-cols-12">
        {/* Left Branding Panel */}
        <div className="bg-hero-navy flex flex-col justify-between p-6 text-white sm:p-8 md:col-span-5">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-500/20 px-3 py-1 text-xs font-semibold text-indigo-200">
              <ShieldCheck className="h-3.5 w-3.5" />
              JWT & RBAC Protected
            </span>
            <h2 className="mt-5 text-2xl font-extrabold leading-tight">
              Welcome back to SeatSure
            </h2>
            <p className="mt-2 text-sm text-indigo-200/90 leading-relaxed">
              Manage active holds, QR passes, waitlist offers, and multi-domain allocations across all six domains.
            </p>
          </div>
          <div className="mt-8 rounded-2xl border border-white/10 bg-white/5 p-4 text-xs text-indigo-100">
            Protected by PostgreSQL row locking, single-use reset tokens, and verified email authentication.
          </div>
        </div>

        {/* Form Panel */}
        <div className="p-6 sm:p-8 md:col-span-7">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
              <LogIn className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-navy-900">Sign in to your account</h1>
              <p className="text-xs text-slate-500">Consumer, Provider, or Administrator</p>
            </div>
          </div>

          {error && (
            <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="login-email" className="block text-sm font-medium text-navy-900">
                Email Address
              </label>
              <input
                id="login-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="mt-1.5 w-full rounded-xl border border-indigo-200 bg-white px-3.5 py-2.5 text-sm text-navy-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
              />
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="login-password" className="block text-sm font-medium text-navy-900">
                  Password
                </label>
                <Link
                  to="/forgot-password"
                  className="text-xs font-semibold text-brand-700 hover:text-brand-800 hover:underline"
                >
                  Forgot Password?
                </Link>
              </div>
              <div className="relative mt-1.5">
                <input
                  id="login-password"
                  type={showPw ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-indigo-200 bg-white px-3.5 py-2.5 pr-10 text-sm text-navy-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((s) => !s)}
                  className="absolute right-3 top-2.5 text-slate-400 hover:text-navy-900"
                  aria-label="Toggle password visibility"
                >
                  {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-gradient-to-r from-brand-600 to-violet-600 py-2.5 text-sm font-semibold text-white shadow-sm hover:from-brand-700 hover:to-violet-700 disabled:opacity-60 transition"
            >
              {submitting ? "Signing in..." : "Sign In"}
            </button>
          </form>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>
              New to SeatSure?{" "}
              <Link to="/register" className="font-semibold text-brand-700 hover:underline">
                Create an account
              </Link>
            </span>
            <Link to="/verify-email" className="font-semibold text-slate-500 hover:text-brand-700">
              Verify pending OTP
            </Link>
          </div>
        </div>
      </div>
    </PageTransition>
  );
}
