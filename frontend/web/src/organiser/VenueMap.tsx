import { useEffect, useState } from "react";
import { CircleMarker, MapContainer, TileLayer, useMap, useMapEvents } from "react-leaflet";
import "leaflet/dist/leaflet.css";

export type Point = { latitude: number; longitude: number };

// Start at the project's region without choosing a venue on the organiser's behalf.
const startingPoint: Point = { latitude: 3.139, longitude: 101.6869 };

function Selection({ point, onPick }: { point: Point | null; onPick?: (point: Point) => void }) {
  const map = useMap();
  useMapEvents({
    click: ({ latlng }) => {
      const { lat, lng } = latlng.wrap();
      onPick?.({ latitude: Number(lat.toFixed(6)), longitude: Number(lng.toFixed(6)) });
    },
  });
  const latitude = point?.latitude;
  const longitude = point?.longitude;
  useEffect(() => {
    if (latitude !== undefined && longitude !== undefined) {
      map.panInside([latitude, longitude], { padding: [26, 26] });
    }
  }, [map, latitude, longitude]);
  return (
    point && (
      <CircleMarker
        center={[point.latitude, point.longitude]}
        radius={8}
        interactive={false}
        pathOptions={{ color: "#fff", fillColor: "#20503b", fillOpacity: 1, weight: 2 }}
      />
    )
  );
}

export function VenueMap({
  point,
  onPick,
}: {
  point: Point | null;
  onPick?: (point: Point) => void;
}) {
  const [tileError, setTileError] = useState(false);
  const initial = point ?? startingPoint;
  return (
    <div className="venue-map-area">
      <MapContainer
        center={[initial.latitude, initial.longitude]}
        zoom={point ? 15 : 12}
        minZoom={2}
        maxZoom={19}
        maxBounds={[
          [-85, -180],
          [85, 180],
        ]}
        maxBoundsViscosity={1}
        scrollWheelZoom={false}
        className="venue-map"
      >
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
          eventHandlers={{ tileerror: () => setTileError(true) }}
        />
        <Selection point={point} onPick={onPick} />
      </MapContainer>
      {tileError && (
        <p className="organiser-hint">
          Map imagery unavailable.{onPick && " You can use the coordinate fields."}
        </p>
      )}
    </div>
  );
}
