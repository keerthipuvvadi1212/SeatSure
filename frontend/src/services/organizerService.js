import api from "./api";

export const organizerService = {
  async getDashboard() {
    const res = await api.get("/organizer/dashboard");
    return res.data.data;
  },
  async getEvents() {
    const res = await api.get("/organizer/events");
    return res.data.data.events;
  },
};
