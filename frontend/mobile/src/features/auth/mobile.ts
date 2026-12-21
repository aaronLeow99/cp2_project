import { apiUrl } from "./session";
import { createAuthApi } from "./api";

export const authApi = createAuthApi(apiUrl);
