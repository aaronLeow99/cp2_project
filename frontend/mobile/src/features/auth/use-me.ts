// The signed-in user, or null when signed out: one cached query shared by the gate and screens.
import { useQuery } from "@tanstack/react-query";

import { meKey } from "../../lib/query";
import { mobileSession } from "./session";

export function useMe() {
  return useQuery({ queryKey: meKey, queryFn: () => mobileSession.restore() });
}
