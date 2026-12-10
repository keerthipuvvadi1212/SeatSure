import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { MailCheck, AlertCircle, RefreshCw, ShieldCheck } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { authService } from "../services/authService";
import { extractErrorMessage } from "../utils/formatters";
import { PageTransition } from "../components/MotionPrimitives";

export default function VerifyEmailPage() {
  const { verifyEmail } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState(location.state?.email || "");
  const [digits, setDigits] = useState(["", "", "", "", "", ""]);
  const [cooldown, setCooldown] = useState(location.state?.cooldownSeconds ?? 0);
  const [resumedBanner] = useState(
    location.state?.resumedUnverified && location.state?.cooldownActive
      ? "An unverified account for this email already exists. Enter the verification code sent earlier or wait for the resend timer."
      : ""
  );
  const [smtpNotice, setSmtpNotice] = useState(
    location.state?.emailSent === false && !location.state?.cooldownActive
      ? location.state?.deliveryError ||
          "We couldn't send your verification code. Please check your SMTP settings in backend/.env and click Resend OTP."
      : ""
  );
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);

  const inputsRef = useRef([]);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setCooldown((c) => Math.max(0, c - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleDigitChange = (idx, value) => {
    const cleaned = value.replace(/\D/g, "");
    if (!cleaned) {
      setDigits((prev) => {
        const copy = [...prev];
        copy[idx] = "";
        return copy;
      });
      return;
    }

    if (cleaned.length > 1) {
      const sliced = cleaned.slice(0, 6).split("");
      setDigits((prev) => {
        const copy = [...prev];
        for (let i = 0; i < 6; i++) {
          copy[i] = sliced[i] || "";
        }
        return copy;
      });
      const focusIdx = Math.min(5, sliced.length - 1);
      inputsRef.current[focusIdx]?.focus();
      return;
    }

    setDigits((prev) => {
      const copy = [...prev];
      copy[idx] = cleaned;
      return copy;
    });
    if (idx < 5) {
      inputsRef.current[idx + 1]?.focus();
    }
    if (error) setError("");
  };

  const handleKeyDown = (idx, e) => {
    if (e.key === "Backspace" && !digits[idx] && idx > 0) {
      inputsRef.current[idx - 1]?.focus();
    }
  };

  const handleVerify = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError("");
    setSuccessMsg("");
    const code = digits.join("");
    if (!email.trim()) {
      setError("Please enter your registered email address.");
      return;
    }
    if (code.length !== 6) {
      setError("Please enter all 6 digits of your verification code.");
      return;
    }

    setSubmitting(true);
    try {
      const user = await verifyEmail({ email: email.trim(), otp: code });
      setSuccessMsg("Email verified successfully! Signing you in...");
      toast.success("Email verified successfully! Welcome to SeatSure.");
      const role = user?.canonical_role || user?.role;
      navigate(role === "provider" || role === "organizer" ? "/provider" : "/dashboard", {
        replace: true,
      });
    } catch (err) {
      setError(extractErrorMessage(err, "Verification failed. Please check your 6-digit OTP."));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (resending || cooldown > 0) return;
    if (!email.trim()) {
      setError("Enter your email address before resending.");
      return;
    }
    setResending(true);
    setError("");
    setSuccessMsg("");
    setSmtpNotice("");
    try {
      const res = await authService.resendOtp({ email: email.trim() });
      setCooldown(res.cooldown_seconds || 60);
      setSuccessMsg(res.message || "A new 6-digit verification code has been sent to your email.");
      toast.success(res.message || "Verification code sent.");
    } catch (err) {
      const retry = err?.response?.data?.details?.retry_after_seconds;
      if (retry) setCooldown(retry);
      const detailMsg = err?.response?.data?.details?.delivery_error;
      setError(
        detailMsg
          ? `${extractErrorMessage(err, "We couldn't send your verification code. Please try again.")} (${detailMsg})`
          : extractErrorMessage(err, "We couldn't send your verification code. Please try again.")
      );
    } finally {
      setResending(false);
    }
  };

  return (
    <PageTransition className="mx-auto max-w-md px-3 py-10 sm:px-4 sm:py-16">
      <div className="glow-border-card glass-card p-5 sm:p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-brand-600 to-violet-600 text-white shadow-sm">
            <MailCheck className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-navy-900">Verify Your Email</h1>
            <p className="text-xs text-slate-500">Enter the 6-digit OTP (expires in 5 minutes)</p>
          </div>
        </div>

        {resumedBanner && (
          <div className="mt-5 rounded-xl border border-indigo-200 bg-indigo-50 p-3.5 text-xs leading-relaxed text-indigo-900">
            <p className="font-bold">Unverified Account Found</p>
            <p className="mt-1">{resumedBanner}</p>
          </div>
        )}

        {smtpNotice && (
          <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50/90 p-3.5 text-xs leading-relaxed text-amber-900">
            <p className="font-bold text-amber-950">We couldn&apos;t send your verification code</p>
            <p className="mt-1">{smtpNotice}</p>
          </div>
        )}

        {successMsg && (
          <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-medium text-emerald-800">
            {successMsg}
          </div>
        )}

        {error && (
          <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleVerify} className="mt-6 space-y-5">
          <div>
            <label htmlFor="verify-email" className="block text-sm font-medium text-navy-900">
              Email Address
            </label>
            <input
              id="verify-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.com"
              className="mt-1.5 w-full rounded-xl border border-indigo-200 bg-white px-3.5 py-2.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-navy-900">6-Digit OTP Code</label>
            <div className="mt-2 grid grid-cols-6 gap-1.5 sm:gap-2">
              {digits.map((digit, idx) => (
                <input
                  key={idx}
                  ref={(el) => {
                    inputsRef.current[idx] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={digit}
                  onChange={(e) => handleDigitChange(idx, e.target.value)}
                  onKeyDown={(e) => handleKeyDown(idx, e)}
                  aria-label={`OTP digit ${idx + 1}`}
                  className="h-11 w-full min-w-0 rounded-xl border border-indigo-200 bg-white text-center font-mono text-base font-extrabold text-navy-900 transition-all focus:scale-105 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-200 sm:h-12 sm:text-lg"
                />
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-brand-600 to-violet-600 py-3 text-sm font-semibold text-white shadow-sm hover:from-brand-700 hover:to-violet-700 disabled:opacity-60 transition"
          >
            <ShieldCheck className="h-4 w-4" />
            {submitting ? "Verifying OTP..." : "Verify & Activate Account"}
          </button>
        </form>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 text-xs">
          <button
            type="button"
            disabled={cooldown > 0 || resending}
            onClick={handleResend}
            className="inline-flex items-center gap-1.5 font-semibold text-brand-700 hover:text-brand-800 disabled:text-slate-400"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${resending ? "animate-spin" : ""}`} />
            {cooldown > 0 ? `Resend available in ${cooldown}s` : resending ? "Sending..." : "Resend OTP"}
          </button>
          <Link to="/login" className="font-semibold text-slate-600 hover:text-navy-900">
            Back to Login
          </Link>
        </div>
      </div>
    </PageTransition>
  );
}
