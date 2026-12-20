export const TRUCK_SPEED_KMH = 25;
export const travelMinutes = (km: number) => (km * 60) / TRUCK_SPEED_KMH;
export const roadFactorFor = (source: string) => (source === "osm_overpass" ? 1.25 : 1);
