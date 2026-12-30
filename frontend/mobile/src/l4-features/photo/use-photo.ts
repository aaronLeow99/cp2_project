import { useQuery, useQueryClient } from "@tanstack/react-query";

import { SessionRequired } from "../../lib/errors";
import { readImage } from "../profile/api";
import { retryPicture } from "../profile/images";
import { shownPhoto, turns } from "./photo";

/**
 * Android sends five requests to one server at a time and keeps the rest waiting. Photos take three, so a page full
 * of them never holds up a press, or the check whether the server can be reached.
 */
const inTurn = turns(3);

/**
 * An activity's photo by its address, read with the login and only kept in memory, so it goes at sign-out with
 * everything else that was read. A new photo has a new address, so what was read stays right.
 */
export function usePhoto(url: string | null | undefined) {
  const client = useQueryClient();
  const queryKey = ["activity-photo", url];
  const { data, failureCount, errorUpdateCount } = useQuery({
    queryKey,
    enabled: Boolean(url),
    queryFn: ({ signal }) => inTurn(() => readImage(url as string, signal)),
    staleTime: Infinity,
    retry: (failures, cause) => !(cause instanceof SessionRequired) && retryPicture(failures),
  });
  return {
    photo: shownPhoto(url, data, failureCount + errorUpdateCount),
    /** It was read but cannot be drawn: the star pattern then, wherever this photo is. */
    onBroken: () => client.setQueryData(queryKey, null),
  };
}
