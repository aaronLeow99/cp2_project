// The venue's directions links (A1.00); A1.03b decides whether the activity page keeps them.
type Point = { latitude: number; longitude: number };
export function venueDirections(point: Point) {
  const destination = encodeURIComponent(`${point.latitude},${point.longitude}`);
  return [
    { label: "Google Maps", url: `https://www.google.com/maps/dir/?api=1&destination=${destination}&dir_action=navigate` },
    { label: "Waze", url: `https://waze.com/ul?ll=${destination}&navigate=yes` },
  ];
}
