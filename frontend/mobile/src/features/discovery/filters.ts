import { AppError } from "@gatherx/i18n/keys";

export type FilterForm = {
  hours: number | null;
  radiusKm: number | null;
  latitude: string;
  longitude: string;
};

type Point = { latitude: number; longitude: number };
export type DiscoveryFilters = { from_at?: string; until_at?: string; radius_m?: number } & Partial<Point>;

function coordinate(text: string, bound: number): number {
  const value = Number(text);
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text.trim()) || Math.abs(value) > bound) {
    throw new AppError("explore:legacy.invalid");
  }
  return Number(value.toFixed(2));
}

export function discoveryFilters(form: FilterForm, now = new Date()): DiscoveryFilters {
  const time = form.hours === null ? {} : {
    from_at: now.toISOString(),
    until_at: new Date(now.getTime() + form.hours * 3_600_000).toISOString(),
  };
  return form.radiusKm === null ? time : {
    ...time,
    latitude: coordinate(form.latitude, 90),
    longitude: coordinate(form.longitude, 180),
    radius_m: form.radiusKm * 1000,
  };
}

export function venueDirections(point: Point) {
  const destination = encodeURIComponent(`${point.latitude},${point.longitude}`);
  return [
    { label: "Google Maps", url: `https://www.google.com/maps/dir/?api=1&destination=${destination}&dir_action=navigate` },
    { label: "Waze", url: `https://waze.com/ul?ll=${destination}&navigate=yes` },
  ];
}
