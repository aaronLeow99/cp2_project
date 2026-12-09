import { apiUrl, mobileSession } from "../auth/session";
import { createDiscoveryApi } from "./api";

export const discoveryApi = createDiscoveryApi(apiUrl, mobileSession.withAccessToken);
