import api from "./api";

export const eventService = {
  async list(params = {}) {
    const res = await api.get("/events", { params });
    return res.data.data.events;
  },
  async getById(eventId) {
    const res = await api.get(`/events/${eventId}`);
    return res.data.data.event;
  },
  async getAvailability(eventId) {
    const res = await api.get(`/events/${eventId}/availability`);
    return res.data.data.availability;
  },
  async getSeatMap(eventId) {
    const res = await api.get(`/events/${eventId}/seat-map`);
    return res.data.data.seat_map;
  },
  async create(payload) {
    const res = await api.post("/events", payload);
    return res.data.data.event;
  },
  async update(eventId, payload) {
    const res = await api.put(`/events/${eventId}`, payload);
    return res.data.data.event;
  },
  async remove(eventId) {
    const res = await api.delete(`/events/${eventId}`);
    return res.data;
  },
};
