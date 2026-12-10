import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { UserPlus, AlertCircle, Eye, EyeOff, Sparkles } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { extractErrorMessage } from "../utils/formatters";
import { PageTransition } from "../components/MotionPrimitives";

export default function RegisterPage() {
  const { register } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    full_name: "",
    email: "",
    password: "",
    confirmPassword: "",
    role: "consumer",
    organization_name: "",
    provider_type: "general",
  });
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    if (error) setError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError("");

    if (!form.full_name.trim()) {
      setError("Full name is required.");
      return;
    }
    if (!form.email.trim()) {
      setError("Email address is required.");
      return;
    }
    if (form.password.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }
    if (form.password !== form.confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        full_name: form.full_name.trim(),
        email: form.email.trim(),
        password: form.password,
        role: form.role,
      };
      if (form.role === "provider") {
        payload.organization_name = form.organization_name.trim() || form.full_name.trim();
        payload.provider_type = form.provider_type;
      }
      const res = await register(payload);
      if (res.email_sent) {
        toast.success(res.message || "Verification code sent to your email!");
      } else if (res.resumed_unverified && res.cooldown_active) {
        toast.info(res.message || "Continuing verification for your unverified account.");
      } else {
        toast.error(res.message || "We couldn't send your verification code. Please try again.");
      }
      navigate("/verify-email", {
        replace: true,
        state: {
          email: form.email.trim(),
          emailSent: res.email_sent,
          resumedUnverified: res.resumed_unverified,
          cooldownActive: res.cooldown_active,
          deliveryError: res.delivery_error || (!res.email_sent && !res.cooldown_active ? res.message : ""),
          cooldownSeconds: res.cooldown_seconds ?? (res.email_sent ? 60 : 0),
        },
      });
    } catch (err) {
      setError(extractErrorMessage(err, "Registration failed. Please check your details."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageTransition className="mx-auto max-w-4xl px-3 py-8 sm:px-4 sm:py-14">
      <div className="glow-border-card grid overflow-hidden rounded-3xl border border-indigo-100 bg-white/95 shadow-glass md:grid-cols-12">
        <div className="bg-hero-navy flex flex-col justify-between p-6 text-white sm:p-8 md:col-span-5">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-500/20 px-3 py-1 text-xs font-semibold text-indigo-200">
              <Sparkles className="h-3.5 w-3.5" />
              6-Digit OTP Verification
            </span>
            <h2 className="mt-5 text-2xl font-extrabold leading-tight">
              Start reserving across six domains
            </h2>
            <p className="mt-2 text-sm text-indigo-200/90 leading-relaxed">
              Join as a Consumer to book seats, GPUs, chargers, labs, parking, or docks—or register as a Provider to publish live resources.
            </p>
          </div>
          <ul className="mt-8 space-y-2 text-xs text-indigo-100">
            <li>• 120s atomic holds with live countdown</li>
            <li>• Interactive seat maps, parking grids & GPU pools</li>
            <li>• QR check-in passes & instant waitlist alerts</li>
          </ul>
        </div>

        <div className="p-6 sm:p-8 md:col-span-7">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
              <UserPlus className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-navy-900">Create your account</h1>
              <p className="text-xs text-slate-500">Email OTP verification activates your account</p>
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
              <label htmlFor="full_name" className="block text-sm font-medium text-navy-900">
                Full Name
              </label>
              <input
                id="full_name"
                name="full_name"
                type="text"
                required
                value={form.full_name}
                onChange={handleChange}
                placeholder="Aarav Sharma"
                className="mt-1.5 w-full rounded-xl border border-indigo-200 bg-white px-3.5 py-2.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
              />
            </div>

            <div>
              <label htmlFor="email" className="block text-sm font-medium text-navy-900">
                Email Address
              </label>
              <input
                id="email"
                name="email"
                type="email"
                required
                value={form.email}
                onChange={handleChange}
                placeholder="you@company.com"
                className="mt-1.5 w-full rounded-xl border border-indigo-200 bg-white px-3.5 py-2.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
              />
            </div>

            <div>
              <label htmlFor="role" className="block text-sm font-medium text-navy-900">
                Account Role
              </label>
              <select
                id="role"
                name="role"
                value={form.role}
                onChange={handleChange}
                className="mt-1.5 w-full rounded-xl border border-indigo-200 bg-white px-3.5 py-2.5 text-sm focus:border-brand-600 focus:outline-none"
              >
                <option value="consumer">Consumer (Attendee, Researcher, EV Owner, Driver)</option>
                <option value="provider">Provider (Organizer, AI Lab, EV Hub, Parking, Warehouse)</option>
              </select>
            </div>

            {form.role === "provider" && (
              <div className="space-y-3 rounded-xl border border-indigo-100 bg-indigo-50/50 p-3.5">
                <div>
                  <label htmlFor="organization_name" className="block text-xs font-semibold text-navy-900">
                    Organization / Facility Name
                  </label>
                  <input
                    id="organization_name"
                    name="organization_name"
                    type="text"
                    value={form.organization_name}
                    onChange={handleChange}
                    placeholder="e.g., Horizon Compute Labs"
                    className="mt-1 w-full rounded-xl border border-indigo-200 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="provider_type" className="block text-xs font-semibold text-navy-900">
                    Primary Domain Focus
                  </label>
                  <select
                    id="provider_type"
                    name="provider_type"
                    value={form.provider_type}
                    onChange={handleChange}
                    className="mt-1 w-full rounded-xl border border-indigo-200 bg-white px-3 py-2 text-sm"
                  >
                    <option value="event_organizer">Event Organizer</option>
                    <option value="ai_lab">AI Lab Administrator</option>
                    <option value="ev_station">EV Charging Station Owner</option>
                    <option value="research_lab">Research Lab Manager</option>
                    <option value="parking_facility">Parking Facility Manager</option>
                    <option value="warehouse_operator">Warehouse Manager</option>
                    <option value="general">Multi-Domain Provider</option>
                  </select>
                </div>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="password" className="block text-sm font-medium text-navy-900">
                  Password
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="password"
                    name="password"
                    type={showPw ? "text" : "password"}
                    required
                    minLength={8}
                    value={form.password}
                    onChange={handleChange}
                    placeholder="Min 8 chars"
                    className="w-full rounded-xl border border-indigo-200 bg-white px-3.5 py-2.5 pr-9 text-sm focus:border-brand-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((s) => !s)}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-navy-900"
                    aria-label="Toggle password visibility"
                  >
                    {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="confirmPassword" className="block text-sm font-medium text-navy-900">
                  Confirm Password
                </label>
                <input
                  id="confirmPassword"
                  name="confirmPassword"
                  type={showPw ? "text" : "password"}
                  required
                  value={form.confirmPassword}
                  onChange={handleChange}
                  placeholder="Re-enter password"
                  className="mt-1.5 w-full rounded-xl border border-indigo-200 bg-white px-3.5 py-2.5 text-sm focus:border-brand-600 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-gradient-to-r from-brand-600 to-violet-600 py-2.5 text-sm font-semibold text-white shadow-sm hover:from-brand-700 hover:to-violet-700 disabled:opacity-60 transition"
            >
              {submitting ? "Creating account..." : "Create Account & Send OTP"}
            </button>
          </form>

          <p className="mt-5 text-center text-sm text-slate-600">
            Already have an account?{" "}
            <Link to="/login" className="font-semibold text-brand-700 hover:underline">
              Log in
            </Link>
          </p>
        </div>
      </div>
    </PageTransition>
  );
}
