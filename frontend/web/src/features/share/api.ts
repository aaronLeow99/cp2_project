import { useQuery } from "@tanstack/react-query";
import { api, type Schemas } from "../../lib/api";
import { AppError } from "../../lib/errors";

export type SharePreview = Schemas["SharePreview"];

export function useSharePreview(slug: string) {
  return useQuery({
    queryKey: ["share", "activity", slug],
    queryFn: async () => {
      const { data, response } = await api.GET("/api/v1/share/activity/{slug}", {
        params: { path: { slug } },
        credentials: "omit",
      });
      if (response.status === 404) return null;
      if (!data) throw new AppError("activity:share.failed");
      return data;
    },
  });
}
