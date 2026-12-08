import api from "./api";

export const adminService = {
  async getOverview() {
    const res = await api.get("/admin/overview");
    return res.data.data;
  },
  async listUsers(role) {
    const params = role ? { role } : {};
    const res = await api.get("/admin/users", { params });
    return res.data.data.users;
  },
  async updateUser(userId, payload) {
    const res = await api.patch(`/admin/users/${userId}`, payload);
    return res.data.data.user;
  },
  async listProviders(status) {
    const params = status ? { status } : {};
    const res = await api.get("/admin/providers", { params });
    return res.data.data.providers;
  },
  async updateProviderStatus(providerId, status) {
    const res = await api.patch(`/admin/providers/${providerId}/status`, { status });
    return res.data.data.provider;
  },
  async listDomains() {
    const res = await api.get("/admin/domains");
    return res.data.data.domains;
  },
  async updateDomain(domainId, payload) {
    const res = await api.patch(`/admin/domains/${domainId}`, payload);
    return res.data.data.domain;
  },
  async listResources(params = {}) {
    const res = await api.get("/admin/resources", { params });
    return res.data.data.resources;
  },
  async listReservations(status) {
    const params = status ? { status } : {};
    const res = await api.get("/admin/reservations", { params });
    return res.data.data.reservations;
  },
  async listAuditLogs(limit = 50) {
    const res = await api.get("/admin/audit-logs", { params: { limit } });
    return res.data.data.audit_logs;
  },
  async getReconciliation() {
    const res = await api.get("/admin/reconciliation");
    return res.data.data;
  },
};
