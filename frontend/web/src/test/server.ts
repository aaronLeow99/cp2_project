import { setupServer } from "msw/node";

/** MSW server for component tests; add handlers per test with `server.use(...)`. */
export const server = setupServer();
