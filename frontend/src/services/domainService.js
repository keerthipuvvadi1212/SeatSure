import api from "./api";

export const domainService = {
  async list() {
    const res = await api.get("/domains");
    return res.data.data.domains;
  },
  async getBySlug(slug) {
    const res = await api.get(`/domains/${slug}`);
    return res.data.data.domain;
  },
};
