import {
  GeolocateControl, Map as MapLibre, NavigationControl, setWorkerUrl,
  type GeoJSONSource, type StyleSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { BAURU, BOUNDS, type Pothole } from './model';

setWorkerUrl(workerUrl);

const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const PLAIN_STYLE: StyleSpecification = {
  version: 8, sources: {},
  layers: [{ id: 'fundo', type: 'background', paint: { 'background-color': '#e9e7e0' } }],
};

const MARKS: Record<string, { fill: string; ink: string; text: string }> = {
  leve: { fill: '#fab219', ink: '#20242b', text: '!' },
  medio: { fill: '#ec835a', ink: '#20242b', text: '!!' },
  perigoso: { fill: '#d03b3b', ink: '#ffffff', text: '!!!' },
  fixed: { fill: '#ffffff', ink: '#006300', text: '✓' },
};

/** Desenha os ícones aqui para o mapa não depender de fontes ou imagens de fora. */
function drawIcon(id: string) {
  const [kind, value] = id.split(':');
  const cluster = kind === 'grupo';
  const mark = cluster ? { fill: '#20242b', ink: '#ffffff', text: value } : MARKS[value];
  if (!mark) return null;
  const size = cluster ? 84 : 68;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 5, 0, Math.PI * 2);
  ctx.fillStyle = mark.fill;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = value === 'fixed' ? mark.ink : '#ffffff';
  ctx.stroke();
  ctx.fillStyle = mark.ink;
  ctx.font = `800 ${cluster && value.length > 3 ? 26 : 34}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(mark.text, size / 2, size / 2 + 2);
  return ctx.getImageData(0, 0, size, size);
}

export function createMap(container: HTMLElement, onSelect: (id: string) => void, onPlainMap: () => void) {
  const map = new MapLibre({
    container, style: STYLE_URL, center: BAURU, zoom: 12.5, minZoom: 10,
    maxBounds: [[BOUNDS.west, BOUNDS.south], [BOUNDS.east, BOUNDS.north]],
    dragRotate: false, pitchWithRotate: false, attributionControl: { compact: false },
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new GeolocateControl({
    positionOptions: { enableHighAccuracy: true }, trackUserLocation: true,
  }), 'top-right');
  map.setMissingStyleImageResolver((id) => {
    const image = drawIcon(id);
    if (image && !map.hasImage(id)) map.addImage(id, image, { pixelRatio: 2 });
  });

  let holes: Pothole[] = [];
  let ready = false;

  const toGeoJson = () => ({
    type: 'FeatureCollection' as const,
    features: holes.map((p) => ({
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: [p.lng, p.lat] },
      properties: { id: p.id, icon: `buraco:${p.fixed_on ? 'fixed' : p.severity}` },
    })),
  });

  map.on('style.load', () => {
    ready = true;
    map.addSource('buracos', {
      type: 'geojson', data: toGeoJson(), cluster: true, clusterRadius: 36, clusterMaxZoom: 14,
    });
    map.addLayer({
      id: 'buracos', type: 'symbol', source: 'buracos',
      layout: {
        'icon-image': ['case', ['has', 'point_count'],
          ['concat', 'grupo:', ['to-string', ['get', 'point_count_abbreviated']]], ['get', 'icon']],
        'icon-allow-overlap': true,
      },
    });
  });

  // O mapa de base é gratuito e sem garantia. Se ele cair, os buracos continuam aparecendo.
  const usePlainStyle = () => {
    if (ready) return;
    ready = true;
    map.setStyle(PLAIN_STYLE);
    onPlainMap();
  };
  const timer = setTimeout(usePlainStyle, 15_000);
  map.once('style.load', () => clearTimeout(timer));
  map.on('error', (event) => {
    console.warn(event.error);
    usePlainStyle();
  });

  map.on('click', 'buracos', async (event) => {
    const feature = event.features?.[0];
    if (!feature || container.classList.contains('picking')) return;
    if (feature.properties.cluster) {
      const source = map.getSource('buracos') as GeoJSONSource;
      const zoom = await source.getClusterExpansionZoom(feature.properties.cluster_id);
      const [lng, lat] = (feature.geometry as GeoJSON.Point).coordinates;
      map.easeTo({ center: [lng, lat], zoom });
    } else {
      onSelect(feature.properties.id);
    }
  });
  map.on('mouseenter', 'buracos', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'buracos', () => { map.getCanvas().style.cursor = ''; });

  return {
    show(list: Pothole[]) {
      holes = list;
      (map.getSource('buracos') as GeoJSONSource | undefined)?.setData(toGeoJson());
    },
    center: () => map.getCenter(),
    focus(lng: number, lat: number) {
      map.easeTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 16) });
    },
    setPicking(on: boolean) {
      container.classList.toggle('picking', on);
      if (on && map.getZoom() < 16) map.easeTo({ zoom: 16 });
    },
  };
}
