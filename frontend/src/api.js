
import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "http://localhost:5000/api",
  withCredentials: true,
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem("careflow_token");
      localStorage.removeItem("careflow_user");

      window.dispatchEvent(new Event("careflow:unauthorized"));
    }

    return Promise.reject(error);
  }
);

export default api;
