import api from "./api";

export const authService = {
  async register(payload) {
    const res = await api.post("/auth/register", payload);
    return { ...res.data.data, message: res.data.message };
  },
  async verifyEmail(payload) {
    const res = await api.post("/auth/verify-email", payload);
    return res.data.data;
  },
  async resendOtp(payload) {
    const res = await api.post("/auth/resend-otp", payload);
    return { ...res.data.data, message: res.data.message };
  },
  async forgotPassword(payload) {
    const res = await api.post("/auth/forgot-password", payload);
    return { ...res.data.data, message: res.data.message };
  },
  async resetPassword(payload) {
    const res = await api.post("/auth/reset-password", payload);
    return { ...res.data.data, message: res.data.message };
  },
  async login(payload) {
    const res = await api.post("/auth/login", payload);
    return res.data.data;
  },
  async me() {
    const res = await api.get("/auth/me");
    return res.data.data;
  },
  async enableSecondaryRole(payload) {
    const res = await api.post("/auth/roles/enable", payload);
    return { ...res.data.data, message: res.data.message };
  },
  async switchActiveMode(activeMode) {
    const res = await api.put("/auth/active-mode", { active_mode: activeMode });
    return { ...res.data.data, message: res.data.message };
  },
};
