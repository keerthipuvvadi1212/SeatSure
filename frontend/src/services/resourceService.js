import api from "./api";

export const resourceService = {
  async list(params = {}) {
    const res = await api.get("/resources", { params });
    return res.data.data.resources;
  },
  async getById(resourceId, params = {}) {
    const res = await api.get(`/resources/${resourceId}`, { params });
    return res.data.data.resource;
  },
  async getAvailability(resourceId, params = {}) {
    const res = await api.get(`/resources/${resourceId}/availability`, { params });
    return res.data.data.availability;
  },
  async create(payload) {
    const res = await api.post("/resources", payload);
    return res.data.data.resource;
  },
  async update(resourceId, payload) {
    const res = await api.put(`/resources/${resourceId}`, payload);
    return res.data.data.resource;
  },
  async remove(resourceId) {
    const res = await api.delete(`/resources/${resourceId}`);
    return res.data;
  },
  async hold(resourceId, payload) {
    const res = await api.post(`/resources/${resourceId}/holds`, payload);
    return res.data.data.hold;
  },
};
