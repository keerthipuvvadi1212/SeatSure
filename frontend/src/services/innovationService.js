import api from "./api";

export const innovationService = {
  async getRecommendations(params = {}) {
    const res = await api.get("/recommendations", { params });
    return res.data.data;
  },
  async joinWaitlist(resourceId, payload = {}) {
    const res = await api.post(`/resources/${resourceId}/waitlist`, payload);
    return res.data.data.waitlist;
  },
  async listMyWaitlist() {
    const res = await api.get("/waitlist/my");
    return res.data.data.waitlist;
  },
  async claimWaitlist(entryId, payload = {}) {
    const res = await api.post(`/waitlist/${entryId}/claim`, payload);
    return res.data.data;
  },
  async cancelWaitlist(entryId) {
    const res = await api.post(`/waitlist/${entryId}/cancel`);
    return res.data.data.waitlist;
  },
  async createGroup(payload) {
    const res = await api.post("/groups", payload);
    return res.data.data;
  },
  async listMyGroups() {
    const res = await api.get("/groups/my");
    return res.data.data.groups;
  },
  async respondGroup(groupId, decision) {
    const res = await api.post(`/groups/${groupId}/respond`, { decision });
    return res.data.data.group;
  },
  async confirmGroup(groupId, idempotencyKey) {
    const res = await api.post(
      `/groups/${groupId}/confirm`,
      { idempotency_key: idempotencyKey },
      { headers: { "Idempotency-Key": idempotencyKey } }
    );
    return res.data.data;
  },
  async cancelGroup(groupId) {
    const res = await api.post(`/groups/${groupId}/cancel`);
    return res.data.data.group;
  },
  async rescheduleReservation(reservationId, payload) {
    const res = await api.post(`/reservations/${reservationId}/reschedule`, payload);
    return res.data.data.reservation;
  },
  async listNotifications(unreadOnly = false) {
    const res = await api.get("/notifications", { params: { unread_only: unreadOnly } });
    return res.data.data;
  },
  async markNotificationRead(notificationId) {
    const res = await api.patch(`/notifications/${notificationId}/read`);
    return res.data.data.notification;
  },
  async markAllNotificationsRead() {
    const res = await api.post("/notifications/read-all");
    return res.data.data;
  },
  async getDemandAnalytics() {
    const res = await api.get("/analytics/demand");
    return res.data.data;
  },
  async getGreenAnalytics() {
    const res = await api.get("/analytics/green");
    return res.data.data;
  },
  async toggleMaintenance(resourceId, enabled, reason) {
    const res = await api.post(`/provider/resources/${resourceId}/maintenance`, { enabled, reason });
    return res.data.data;
  },
  async decideApproval(reservationId, decision, reason = "") {
    const res = await api.post(`/provider/reservations/${reservationId}/decision`, { decision, reason });
    return res.data.data.reservation;
  },
  async verifyCheckin(token) {
    const res = await api.post("/checkin/verify", { token });
    return res.data.data;
  },
};
